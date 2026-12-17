// Load replay (build plan M9): the three demo agents send requests at a rate that follows the MEASURED congestion
// curve from the monitor (src/monitor), time-compressed so a demo can sweep calm hours into a peak.
//
//   node scripts/replay.mjs [--minutes 20] [--start "Tue 10:00"] [--speed 60] [--profile path]
//     --start   hour of week (UTC) the replay begins at, e.g. "Tue 10:00"   (default: now)
//     --speed   replay-time multiplier: 60 = one profile hour per real minute (default 60)
//
// Each agent's rate is lerp(calm, peak, congestion index) requests/minute (config/demo.json ratePerMin). The
// profile is labelled "measured" or "fallback" (official published peak windows) and the replay prints which one.
//
// Gate 2 check at the end: no request left open in the market, no TLC left held on any agent, and every Fiber
// balance moved by exactly what the agents were told: agent spent = settled amounts + routing fees, provider gained
// = settled amounts routed to it. Run nothing else against these nodes meanwhile. Summary: spike/results/replay-*.json
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadDemoConfig, DATA, ROOT } from "../src/common/config.mjs";
import { ckb, balances, big } from "../src/fiber/rpc.mjs";
import { makeAgent, makeAutobidder } from "../src/agent/sdk.mjs";
import { loadProfile, congestionAt } from "../src/monitor/profile.mjs";
import { nodeClient } from "../src/fiber/clients.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const minutes = Number(opt("minutes", "20"));
const speed = Number(opt("speed", "60"));
const cfg = loadDemoConfig();
const profile = loadProfile(opt("profile", undefined));
const market = process.env.MARKET_URL ?? `http://127.0.0.1:${cfg.market.port}`;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function startDate() {
  const s = opt("start", null);
  if (!s) return new Date();
  const [d, hm] = s.split(" ");
  const [h, m] = (hm ?? "00:00").split(":").map(Number);
  const now = new Date();
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  return new Date(monday.getTime() + (DAYS.indexOf(d) * 24 + h) * 3600_000 + (m || 0) * 60_000);
}
const t0Real = Date.now();
const t0Sim = startDate().getTime();
const simNow = () => new Date(t0Sim + (Date.now() - t0Real) * speed);

const PROMPTS = [
  "In one sentence, what is a payment channel?",
  "Give one tip for writing clear error messages.",
  "Name a prime number between 50 and 70.",
  "Summarise why caching helps web servers, in one line.",
  "What does HTTP status 429 mean?",
  "Suggest a short name for a coffee shop.",
  "Translate 'good morning' into French.",
  "What is 17 times 23?",
];

mkdirSync(join(DATA, "replay"), { recursive: true });
const outFile = join(DATA, "replay", `replay-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
console.log(`profile: ${profile.meta?.source ?? "?"} | start ${simNow().toISOString()} | speed x${speed} | ${minutes} min | log ${outFile}`);

const endAt = t0Real + minutes * 60_000;
const totals = {};
const providerGain = Object.fromEntries(cfg.providers.map((p) => [p.id, 0n]));
const nodeOf = Object.fromEntries([...cfg.agents, ...cfg.providers].map((x) => [x.id, nodeClient(x.node)]));
const before = {};
for (const [id, n] of Object.entries(nodeOf)) before[id] = await balances(n);

async function runAgent(a) {
  const node = nodeClient(a.node);
  const agent = makeAgent({ id: a.id, marketUrl: market, node, caps: { maxPerRequest: a.maxPerRequest, maxPerHour: a.budgetPerHour } });
  const bidder = a.autobid ? makeAutobidder({ value: a.value, budgetPerHour: a.budgetPerHour }) : null;
  const t = (totals[a.id] = { sent: 0, settled: 0, cancelled: 0, other: 0, spent: 0n, fees: 0n, waitMs: [], states: {} });
  let inflight = 0;
  while (Date.now() < endAt) {
    const c = congestionAt(simNow(), profile);
    const [calm, peak] = a.ratePerMin;
    const rate = calm + (peak - calm) * c; // requests per minute
    await new Promise((r) => setTimeout(r, Math.max(200, -Math.log(1 - Math.random()) * (60_000 / rate)))); // Poisson arrivals
    if (inflight >= a.concurrency) continue;
    inflight++;
    t.sent++;
    const bid = bidder ? bidder.bid() : BigInt(a.value);
    const prompt = PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
    agent
      .chat({ model: cfg.providers[0].model, messages: [{ role: "user", content: prompt }], max_tokens: 40, bid, deadline_ms: 120_000 })
      .then((r) => {
        t.states[r.state] = (t.states[r.state] ?? 0) + 1;
        if (r.state === "Settled") {
          t.settled++;
          t.spent += BigInt(r.amount);
          t.fees += r.fee ? big(r.fee) : 0n;
          providerGain[r.provider] += BigInt(r.amount);
          t.waitMs.push(r.wall_ms);
          bidder?.record(r.amount);
        } else if (r.state === "Cancelled") t.cancelled++;
        else t.other++;
        appendFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), sim: simNow().toISOString(), congestion: c, agent: a.id, bid: bid.toString(), ...r, answer: r.answer?.slice(0, 80) }) + "\n");
      })
      .catch((e) => {
        t.other++;
        appendFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), agent: a.id, error: e.message }) + "\n");
      })
      .finally(() => inflight--);
  }
  while (inflight > 0) await new Promise((r) => setTimeout(r, 500));
}

const ticker = setInterval(() => {
  const c = congestionAt(simNow(), profile);
  const line = Object.entries(totals).map(([id, t]) => `${id} ${t.settled}/${t.sent}`).join("  ");
  console.log(`${simNow().toISOString().slice(0, 16)}Z ${DAYS[(simNow().getUTCDay() + 6) % 7]}  congestion ${c.toFixed(2)}  ${line}`);
}, 15_000);

await Promise.all(cfg.agents.map(runAgent));
clearInterval(ticker);
const med = (xs) => (xs.length ? [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)] : null);
for (const [id, t] of Object.entries(totals)) {
  console.log(`${id}: sent ${t.sent}, settled ${t.settled}, cancelled ${t.cancelled}, other ${t.other}, spent ${ckb(t.spent)} CKB, median wait ${med(t.waitMs)} ms`);
}

// ---- Gate 2 reconciliation ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let open = [], after = {};
for (let i = 0; i < 40; i++) { // up to ~2 min for the last holds to resolve
  open = (await (await fetch(`${market}/v1/market`)).json()).open ?? [];
  for (const [id, n] of Object.entries(nodeOf)) after[id] = await balances(n);
  if (!open.length && cfg.agents.every((a) => after[a.id].pending === 0)) break;
  await sleep(3000);
}
const checks = [];
for (const a of cfg.agents) {
  const t = totals[a.id];
  const moved = before[a.id].local - after[a.id].local;
  checks.push({ who: a.id, expected: (t.spent + t.fees).toString(), moved: moved.toString(), ok: moved === t.spent + t.fees, pending_tlcs: after[a.id].pending });
}
for (const p of cfg.providers) {
  const moved = after[p.id].local - before[p.id].local;
  checks.push({ who: p.id, expected: providerGain[p.id].toString(), moved: moved.toString(), ok: moved === providerGain[p.id] });
}
const pass = !open.length && checks.every((c) => c.ok && !c.pending_tlcs);
const summary = {
  pass, minutes, speed, profile: profile.meta?.source ?? null, open_requests_left: open.length,
  totals: Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, { ...t, spent: t.spent.toString(), fees: t.fees.toString(), waitMs: undefined, median_wall_ms: med(t.waitMs) }])),
  balance_checks: checks, log: outFile,
};
const resFile = join(ROOT, "spike", "results", `replay-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
mkdirSync(join(ROOT, "spike", "results"), { recursive: true });
writeFileSync(resFile, JSON.stringify(summary, null, 2));
for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.who.padEnd(7)} expected ${ckb(BigInt(c.expected))} CKB, moved ${ckb(BigInt(c.moved))} CKB${c.pending_tlcs ? `, ${c.pending_tlcs} TLCs still held` : ""}`);
console.log(`open requests left: ${open.length}\nGATE 2: ${pass ? "PASS" : "FAIL"} -> ${resFile}`);
