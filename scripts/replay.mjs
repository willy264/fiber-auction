// Load replay (build plan M9): the three demo agents send requests at a rate that follows the MEASURED congestion
// curve from the monitor (src/monitor), time-compressed so a demo can sweep calm hours into a peak.
//
//   node scripts/replay.mjs [--minutes 20] [--start "Tue 10:00"] [--speed 60] [--profile path]
//     --start   hour of week (UTC) the replay begins at, e.g. "Tue 10:00"   (default: now)
//     --speed   replay-time multiplier: 60 = one profile hour per real minute (default 60)
//
// Each agent's rate is lerp(calm, peak, congestion index) requests/minute (config/demo.json ratePerMin). The
// profile is labelled "measured" or "fallback" (official published peak windows) and the replay prints which one.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadDemoConfig, DATA } from "../src/common/config.mjs";
import { rpcUrl } from "../src/common/topology.mjs";
import { fiberNode, ckb } from "../src/fiber/rpc.mjs";
import { makeAgent, makeAutobidder } from "../src/agent/sdk.mjs";
import { loadProfile, congestionAt } from "../src/monitor/profile.mjs";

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

async function runAgent(a) {
  const node = fiberNode(rpcUrl(a.node));
  const agent = makeAgent({ id: a.id, marketUrl: market, node, caps: { maxPerRequest: a.maxPerRequest, maxPerHour: a.budgetPerHour } });
  const bidder = a.autobid ? makeAutobidder({ value: a.value, budgetPerHour: a.budgetPerHour }) : null;
  const t = (totals[a.id] = { sent: 0, settled: 0, cancelled: 0, other: 0, spent: 0n, waitMs: [] });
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
        if (r.state === "Settled") {
          t.settled++;
          t.spent += BigInt(r.amount);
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
