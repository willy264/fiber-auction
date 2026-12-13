// Hour-of-week congestion profile: 168 bins in UTC, bin = weekday * 24 + hour, Monday = 0.
// The demo replays bins[] as load (docs/PRD.md §7).
//
// CONGESTION INDEX (measured), per bin b, from the OpenRouter endpoint rows that fall in b:
//   degraded(row) = 1 - u/100, where u = uptime_last_5m (or uptime_last_30m if 5m is null); rows with neither are skipped
//   excess(row)   = clamp(latency_last_30m / median latency of the same endpoint - 1, 0, 1)
//                   (endpoint = model_slug + provider_name + tag; 0 at or below its own median, 1 at 2x or more)
//   D[b] = mean degraded(row),  L[b] = mean excess(row) over rows that have a latency
//   nD, nL = min-max normalisation of D and L across the covered bins (all-equal -> 0)
//   index[b] = 0.5 * nD[b] + 0.5 * nL[b]; if no bin has latency data, index[b] = nD[b]
// So the index is RELATIVE: 0 = the calmest observed hour of the week, 1 = the worst observed hour.
// Bins with no samples are filled from covered bins with the same UTC hour and the same weekday/weekend class,
// else the same UTC hour on any day, else the median of all covered bins (meta.filled_bins counts them).
//
// FALLBACK (meta.source = "fallback"): used when fewer than MIN_DAYS of data exist. It is NOT measured.
// Each bin is 1 inside an officially published peak window (research/E §2) and 0 outside. No other numbers.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const BINS = 168;
export const MIN_DAYS = 3; // research/E §6: 3 days is the minimum to see three weekday peaks
export const DEFAULT_PROFILE_PATH = fileURLToPath(new URL("../../.data/monitor/profile.json", import.meta.url));
export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const hourOfWeek = (date) => {
  const d = new Date(date);
  return ((d.getUTCDay() + 6) % 7) * 24 + d.getUTCHours();
};

const WEEKDAYS = [0, 1, 2, 3, 4];
export const OFFICIAL_PEAKS = [
  {
    source: "Anthropic peak-hour session limits: weekdays 05:00-11:00 PT, published as 13:00-19:00 GMT (The Register, 26 Mar 2026)",
    days: WEEKDAYS, fromUtc: 13, toUtc: 19,
    note: "Uses the published 13:00-19:00 UTC, which equals 05:00-11:00 PST. During US daylight time 05:00-11:00 PT is 12:00-18:00 UTC. research/E could not confirm the policy still applies in Dec 2026.",
  },
  { source: "DeepSeek official peak pricing: Mon-Fri 01:00-04:00 UTC (api-docs.deepseek.com/quick_start/pricing)", days: WEEKDAYS, fromUtc: 1, toUtc: 4 },
  { source: "DeepSeek official peak pricing: Mon-Fri 06:00-10:00 UTC (api-docs.deepseek.com/quick_start/pricing)", days: WEEKDAYS, fromUtc: 6, toUtc: 10 },
];

export function fallbackProfile(reason = "not enough measured data") {
  const bins = new Array(BINS).fill(0);
  for (const w of OFFICIAL_PEAKS) for (const d of w.days) for (let h = w.fromUtc; h < w.toUtc; h++) bins[d * 24 + h] = 1;
  return {
    bins,
    meta: {
      source: "fallback",
      reason,
      formula: "1 inside any officially published peak window, 0 outside. Not measured data.",
      windows: OFFICIAL_PEAKS,
    },
  };
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function minMax(values) {
  const present = values.filter((v) => v !== null);
  const lo = Math.min(...present), hi = Math.max(...present);
  return values.map((v) => (v === null ? null : hi > lo ? (v - lo) / (hi - lo) : 0));
}

function fillEmpty(values) {
  const covered = values.filter((v) => v !== null);
  const med = median(covered) ?? 0;
  let filled = 0;
  const out = values.map((v, b) => {
    if (v !== null) return v;
    filled++;
    const hour = b % 24, weekend = Math.floor(b / 24) >= 5;
    const sameHour = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, v: values[d * 24 + hour] })).filter((x) => x.v !== null);
    const sameClass = sameHour.filter((x) => (x.d >= 5) === weekend);
    return mean((sameClass.length ? sameClass : sameHour).map((x) => x.v)) ?? med;
  });
  return { out, filled };
}

/**
 * Build the profile from DB rows. orRows: openrouter_endpoints rows; spRows: statuspage rows (optional, reported only,
 * not part of the index). Returns { bins, meta, stats }; meta.source is "measured" or "fallback".
 */
export function buildProfile(orRows, spRows = [], { minDays = MIN_DAYS } = {}) {
  const key = (r) => `${r.model_slug}|${r.provider_name}|${r.tag}`;
  const latByKey = new Map();
  for (const r of orRows) if (r.latency_last_30m !== null && r.latency_last_30m !== undefined) {
    if (!latByKey.has(key(r))) latByKey.set(key(r), []);
    latByKey.get(key(r)).push(r.latency_last_30m);
  }
  const medLat = new Map([...latByKey].map(([k, xs]) => [k, median(xs)]));

  const acc = Array.from({ length: BINS }, () => ({ n: 0, deg: [], lat: [], exc: [] }));
  for (const r of orRows) {
    const b = acc[hourOfWeek(r.ts_utc)];
    b.n++;
    const u = r.uptime_last_5m ?? r.uptime_last_30m;
    if (u !== null && u !== undefined) b.deg.push(clamp01(1 - u / 100));
    const m = medLat.get(key(r));
    if (r.latency_last_30m !== null && r.latency_last_30m !== undefined && m > 0) {
      b.lat.push(r.latency_last_30m);
      b.exc.push(clamp01(r.latency_last_30m / m - 1));
    }
  }

  // Statuspage: share of polls in the bin with at least one open incident.
  const polls = new Map();
  for (const r of spRows) polls.set(r.ts_utc, (polls.get(r.ts_utc) ?? false) || !!r.open_incident_ids);
  const inc = Array.from({ length: BINS }, () => []);
  for (const [ts, open] of polls) inc[hourOfWeek(ts)].push(open ? 1 : 0);

  const D = acc.map((b) => mean(b.deg));
  const L = acc.map((b) => mean(b.exc));
  const stats = {
    samples: acc.map((b) => b.n),
    degraded_mean: D,
    latency_mean: acc.map((b) => mean(b.lat)),
    latency_excess_mean: L,
    incident_share: inc.map(mean),
  };

  const times = orRows.map((r) => Date.parse(r.ts_utc)).filter(Number.isFinite);
  const first = times.length ? Math.min(...times) : null, last = times.length ? Math.max(...times) : null;
  const daysCovered = times.length ? (last - first) / 86_400_000 : 0;
  const coveredBins = D.filter((v) => v !== null).length;
  const hasLatency = L.some((v) => v !== null);
  const common = {
    rows: orRows.length,
    statuspage_rows: spRows.length,
    first_ts: first ? new Date(first).toISOString() : null,
    last_ts: last ? new Date(last).toISOString() : null,
    days_covered: Number(daysCovered.toFixed(3)),
    distinct_utc_dates: new Set(orRows.map((r) => String(r.ts_utc).slice(0, 10))).size,
    covered_bins: coveredBins,
    latency_available: hasLatency,
    min_days: minDays,
  };

  if (coveredBins === 0 || daysCovered < minDays) {
    const fb = fallbackProfile(`only ${common.days_covered} days of data (need ${minDays})`);
    return { bins: fb.bins, meta: { ...fb.meta, ...common }, stats };
  }

  const nD = minMax(D);
  const nL = hasLatency ? minMax(L) : L;
  const raw = nD.map((d, b) => (d === null ? null : nL[b] === null ? d : 0.5 * d + 0.5 * nL[b]));
  const { out, filled } = fillEmpty(raw);
  return {
    bins: out.map((v) => Number(v.toFixed(4))),
    meta: {
      source: "measured",
      formula: hasLatency
        ? "0.5*minmax(mean(1-uptime_last_5m/100)) + 0.5*minmax(mean(clamp(latency/endpoint_median-1,0,1))) per hour-of-week bin"
        : "minmax(mean(1-uptime_last_5m/100)) per hour-of-week bin (no latency data was available)",
      filled_bins: filled,
      ...common,
    },
    stats,
  };
}

/** Load .data/monitor/profile.json; returns a flagged fallback if it is missing, malformed or too thin. */
export function loadProfile(path = DEFAULT_PROFILE_PATH) {
  if (!existsSync(path)) return fallbackProfile(`no profile at ${path}; run: node src/monitor/main.mjs report`);
  let p;
  try {
    p = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return fallbackProfile(`unreadable profile: ${e.message}`);
  }
  const ok = Array.isArray(p?.bins) && p.bins.length === BINS && p.bins.every((v) => typeof v === "number" && v >= 0 && v <= 1);
  if (!ok) return fallbackProfile("profile.json has no valid 168-bin array");
  if (p.meta?.source === "measured" && !(p.meta.days_covered >= (p.meta.min_days ?? MIN_DAYS))) {
    return fallbackProfile(`profile.json covers only ${p.meta.days_covered} days`);
  }
  return { bins: p.bins, meta: p.meta };
}

/** Congestion index in [0,1] for the UTC hour-of-week containing `date`. */
export const congestionAt = (date, profile) => profile.bins[hourOfWeek(date)];
