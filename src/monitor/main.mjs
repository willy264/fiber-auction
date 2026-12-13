// Congestion monitor (build plan M1, research/E §6 Track A).
//   node src/monitor/main.mjs once     one poll of every source, then a summary
//   node src/monitor/main.mjs run      poll every 5 minutes forever (never faster: one GET per resource per poll)
//   node src/monitor/main.mjs report   write .data/monitor/profile.json and report.md
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { fetchJson, openRouterUrl, parseOpenRouterEndpoints, parseStatuspageSummary } from "./sources.mjs";
import { openDb, insertOpenRouter, insertStatuspage, logFetch, readOpenRouter, readStatuspage, fetchErrorCount, lastPollMs } from "./db.mjs";
import { buildProfile } from "./profile.mjs";
import { renderReport } from "./report.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DATA_DIR = join(ROOT, ".data", "monitor");
const DB_PATH = join(DATA_DIR, "monitor.db");
const POLL_MS = 5 * 60 * 1000;
const GAP_MS = 300; // spacing between the GETs inside one poll
const config = JSON.parse(readFileSync(new URL("./models.json", import.meta.url), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollOnce(db) {
  const ts = new Date().toISOString();
  const res = { ts, openrouter: 0, statuspage: 0, errors: [] };
  const sources = [
    ...config.models.map((m) => ({ name: `openrouter:${m.slug}`, url: openRouterUrl(m.slug),
      handle: (j) => insertAndCount(insertOpenRouter, parseOpenRouterEndpoints(j, m.slug, ts), "openrouter") })),
    ...config.statuspages.map((s) => ({ name: `statuspage:${s.provider}`, url: s.url,
      handle: (j) => insertAndCount(insertStatuspage, parseStatuspageSummary(j, s.provider, ts), "statuspage") })),
  ];
  function insertAndCount(insert, rows, kind) {
    insert(db, rows);
    res[kind] += rows.length;
    return rows.length;
  }
  for (const s of sources) {
    try {
      const rows = s.handle(await fetchJson(s.url));
      logFetch(db, { ts_utc: ts, source: s.name, ok: true, rows });
    } catch (e) {
      res.errors.push(`${s.name}: ${e.message}`);
      logFetch(db, { ts_utc: ts, source: s.name, ok: false, error: String(e.message).slice(0, 200) });
    }
    await sleep(GAP_MS);
  }
  return res;
}

// ms to wait so no resource is polled sooner than POLL_MS after the previous poll (also across restarts)
const waitMs = (db) => Math.max(0, POLL_MS - (Date.now() - (lastPollMs(db) ?? 0)));

const line = (r) =>
  `${r.ts} openrouter_rows=${r.openrouter} statuspage_rows=${r.statuspage} errors=${r.errors.length}` +
  (r.errors.length ? ` [${r.errors.join("; ")}]` : "");

function report(db) {
  const profile = buildProfile(readOpenRouter(db), readStatuspage(db));
  mkdirSync(DATA_DIR, { recursive: true });
  const generatedAt = new Date().toISOString();
  writeFileSync(join(DATA_DIR, "profile.json"), JSON.stringify({ generated_at: generatedAt, ...profile }, null, 1));
  const md = renderReport(profile, { models: config.models.map((m) => m.slug), fetchErrors: fetchErrorCount(db), generatedAt });
  writeFileSync(join(DATA_DIR, "report.md"), md);
  console.log(`profile source=${profile.meta.source} rows=${profile.meta.rows} days=${profile.meta.days_covered} ` +
    `bins_covered=${profile.meta.covered_bins} -> ${join(DATA_DIR, "profile.json")}, report.md`);
}

const cmd = process.argv[2];
const db = openDb(DB_PATH);
if (cmd === "once") {
  const wait = waitMs(db);
  if (wait > 0) {
    console.log(`last poll was under 5 minutes ago; try again in ${Math.ceil(wait / 1000)} s`);
    process.exitCode = 3;
  } else {
    const r = await pollOnce(db);
    console.log(line(r));
    if (r.errors.length) process.exitCode = 1;
  }
} else if (cmd === "run") {
  let busy = false;
  const tick = async () => {
    if (busy) return console.log(`${new Date().toISOString()} previous poll still running; skipped`);
    busy = true;
    try {
      console.log(line(await pollOnce(db)));
    } catch (e) {
      console.log(`${new Date().toISOString()} poll failed: ${e.message}`);
    } finally {
      busy = false;
    }
  };
  console.log(`monitor: polling ${config.models.length} OpenRouter models + ${config.statuspages.length} status page(s) every 5 min -> ${DB_PATH}`);
  const wait = waitMs(db);
  if (wait > 0) console.log(`last poll was under 5 minutes ago; first poll in ${Math.ceil(wait / 1000)} s`);
  setTimeout(() => {
    tick();
    setInterval(tick, POLL_MS);
  }, wait);
} else if (cmd === "report") {
  report(db);
} else {
  console.log("usage: node src/monitor/main.mjs once|run|report");
  process.exitCode = 2;
}
