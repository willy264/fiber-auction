// Congestion monitor tests: parsing, binning, the index formula, the fallback, and DB round-trip. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseOpenRouterEndpoints, parseStatuspageSummary } from "../src/monitor/sources.mjs";
import { openDb, insertOpenRouter, insertStatuspage, readOpenRouter, readStatuspage } from "../src/monitor/db.mjs";
import { hourOfWeek, buildProfile, fallbackProfile, loadProfile, congestionAt, BINS } from "../src/monitor/profile.mjs";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const TS = "2026-12-14T14:05:00.000Z"; // a Monday, 14:00 UTC

test("parses the OpenRouter endpoints response", () => {
  const rows = parseOpenRouterEndpoints(fixture("openrouter-endpoints.json"), "google/gemini-3.8-flash", TS);
  assert.equal(rows.length, 6);
  const flex = rows.find((r) => r.tag === "google-vertex/global/flex");
  assert.equal(flex.provider_name, "Google");
  assert.equal(flex.service_tier, "flex");
  assert.equal(flex.status, -2);
  assert.equal(flex.uptime_last_5m, 50);
  assert.equal(flex.latency_last_30m, null); // null in the real response; kept null
  assert.equal(flex.price_prompt, Number(fixture("openrouter-endpoints.json").data.endpoints[1].pricing.prompt));
  assert.equal(rows.find((r) => r.tag === "google-ai-studio").service_tier, null);
  for (const r of rows) assert.equal(r.ts_utc, TS);
});

test("maps latency percentile objects and bad numbers", () => {
  const json = { data: { endpoints: [{ provider_name: "X", tag: "x", status: 0, uptime_last_5m: "99.5",
    latency_last_30m: { p50: 812, p90: 2000 }, throughput_last_30m: 41.5, pricing: { prompt: "nope" } }] } };
  const [r] = parseOpenRouterEndpoints(json, "a/b", TS);
  assert.equal(r.uptime_last_5m, 99.5);
  assert.equal(r.latency_last_30m, 812);
  assert.equal(r.throughput_last_30m, 41.5);
  assert.equal(r.price_prompt, null);
  assert.equal(r.price_completion, null);
  assert.throws(() => parseOpenRouterEndpoints({ error: "x" }, "a/b", TS));
});

test("parses the Statuspage summary: leaf components, open incidents only", () => {
  const rows = parseStatuspageSummary(fixture("statuspage-summary.json"), "anthropic", TS);
  assert.equal(rows.length, 9); // 10 components minus the "Claude on Cloud Platforms" group
  const api = rows.find((r) => r.component === "Claude API (api.anthropic.com)");
  assert.equal(api.component_status, "partial_outage");
  assert.equal(api.open_incident_ids, "fixture00001");
  assert.equal(api.incident_impact, "major");
  const web = rows.find((r) => r.component === "claude.ai");
  assert.equal(web.open_incident_ids, null); // its incident is resolved
  assert.equal(web.incident_impact, null);
});

test("hour-of-week binning is UTC with Monday = 0", () => {
  assert.equal(hourOfWeek("2026-12-14T00:00:00Z"), 0); // Monday
  assert.equal(hourOfWeek(TS), 14);
  assert.equal(hourOfWeek("2026-12-13T23:59:59Z"), 167); // Sunday
  assert.equal(hourOfWeek("2026-12-14T01:30:00+02:00"), 167); // = Sunday 23:30 UTC
});

// Synthetic rows: one endpoint, sampled every hour for 7 days.
function weekOfRows({ uptime, latency }) {
  const rows = [];
  const start = Date.parse("2026-12-14T00:00:00Z");
  for (let h = 0; h < BINS; h++) {
    rows.push({ ts_utc: new Date(start + h * 3_600_000).toISOString(), model_slug: "a/b", provider_name: "P", tag: "p",
      uptime_last_5m: uptime(h), uptime_last_30m: null, latency_last_30m: latency(h) });
  }
  return rows;
}

test("index = min-max of mean degraded uptime when there is no latency", () => {
  const rows = weekOfRows({ uptime: (h) => (h === 14 ? 90 : h === 15 ? 95 : 100), latency: () => null });
  const p = buildProfile(rows);
  assert.equal(p.meta.source, "measured");
  assert.equal(p.meta.latency_available, false);
  assert.equal(p.bins[14], 1);
  assert.equal(p.bins[15], 0.5);
  assert.equal(p.bins[0], 0);
  assert.ok(Math.abs(p.stats.degraded_mean[14] - 0.1) < 1e-9);
});

test("index blends uptime and latency relative to the endpoint median 50/50", () => {
  // degradation only in bin 10; latency doubles (excess = 1) only in bin 20; median latency = 100
  const rows = weekOfRows({ uptime: (h) => (h === 10 ? 80 : 100), latency: (h) => (h === 20 ? 200 : 100) });
  const p = buildProfile(rows);
  assert.equal(p.meta.latency_available, true);
  assert.equal(p.bins[10], 0.5);
  assert.equal(p.bins[20], 0.5);
  assert.equal(p.bins[0], 0);
  assert.equal(p.stats.latency_excess_mean[20], 1);
  for (const v of p.bins) assert.ok(v >= 0 && v <= 1);
});

test("empty bins are filled from the same hour on same-class days", () => {
  // only Monday..Wednesday data, except a bad 14:00 hour each day; Thursday 14:00 should borrow it
  const rows = weekOfRows({ uptime: (h) => (h % 24 === 14 ? 90 : 100), latency: () => null }).filter((_, h) => h < 72);
  const p = buildProfile(rows, [], { minDays: 2 });
  assert.equal(p.meta.source, "measured");
  assert.equal(p.meta.filled_bins, 96);
  assert.equal(p.bins[3 * 24 + 14], 1);
  assert.equal(p.bins[3 * 24 + 2], 0);
});

test("too little data gives the flagged fallback built from official peak windows only", () => {
  const rows = weekOfRows({ uptime: () => 100, latency: () => null }).slice(0, 5);
  const p = buildProfile(rows);
  assert.equal(p.meta.source, "fallback");
  assert.match(p.meta.reason, /need 3/);
  assert.equal(p.meta.rows, 5);
  assert.deepEqual(p.bins, fallbackProfile().bins);
});

test("fallback bins: 1 in Anthropic and DeepSeek weekday peaks, 0 elsewhere", () => {
  const { bins, meta } = fallbackProfile();
  assert.equal(meta.source, "fallback");
  assert.equal(bins.length, BINS);
  const on = (d, h) => bins[d * 24 + h];
  for (let d = 0; d < 5; d++) {
    for (const h of [1, 2, 3, 6, 7, 8, 9, 13, 14, 15, 16, 17, 18]) assert.equal(on(d, h), 1, `day ${d} hour ${h}`);
    for (const h of [0, 4, 5, 10, 11, 12, 19, 23]) assert.equal(on(d, h), 0, `day ${d} hour ${h}`);
  }
  for (let h = 0; h < 24; h++) assert.equal(on(5, h) + on(6, h), 0); // weekends calm
  assert.equal(bins.filter((v) => v === 1).length, 5 * (3 + 4 + 6));
});

test("loadProfile: missing file and thin data fall back; valid file loads; congestionAt reads the bin", () => {
  const dir = mkdtempSync(join(tmpdir(), "monitor-test-"));
  assert.equal(loadProfile(join(dir, "nope.json")).meta.source, "fallback");

  const thin = join(dir, "thin.json");
  writeFileSync(thin, JSON.stringify({ bins: new Array(BINS).fill(0.2), meta: { source: "measured", days_covered: 1 } }));
  assert.equal(loadProfile(thin).meta.source, "fallback");

  const good = join(dir, "good.json");
  const p = buildProfile(weekOfRows({ uptime: (h) => (h === 14 ? 90 : 100), latency: () => null }));
  writeFileSync(good, JSON.stringify(p));
  const loaded = loadProfile(good);
  assert.equal(loaded.meta.source, "measured");
  assert.equal(congestionAt(new Date(TS), loaded), 1);
  assert.equal(congestionAt(new Date("2026-12-15T14:00:00Z"), loaded), 0);
  assert.equal(congestionAt(new Date("2026-12-14T14:00:00Z"), fallbackProfile()), 1);
});

test("DB round-trip keeps nulls", () => {
  const db = openDb(":memory:");
  insertOpenRouter(db, parseOpenRouterEndpoints(fixture("openrouter-endpoints.json"), "google/gemini-3.8-flash", TS));
  insertStatuspage(db, parseStatuspageSummary(fixture("statuspage-summary.json"), "anthropic", TS));
  const or = readOpenRouter(db);
  assert.equal(or.length, 6);
  assert.equal(or[0].latency_last_30m, null);
  assert.equal(readStatuspage(db).filter((r) => r.open_incident_ids).length, 1);
});
