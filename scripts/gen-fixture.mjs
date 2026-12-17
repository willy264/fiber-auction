// Generates dashboard/fixture.json (sample data for ?demo=1). Deterministic.
//   node scripts/gen-fixture.mjs dashboard/fixture.json
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const hex = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 256).toString(16).padStart(2, "0")).join("");
const sha = (h) => "0x" + createHash("sha256").update(Buffer.from(h.slice(2), "hex")).digest("hex");
const T0 = Date.parse("2026-12-17T14:00:00Z");
const provs = [{ id: "provA", slots: 1, ppr: 2000000n }, { id: "provB", slots: 2, ppr: 3000000n }];
const base = (p, mt = 128) => p.ppr + (1000000n * BigInt(mt)) / 1000n;
const agents = { agent1: [5000000n, 4000000n], agent2: [1500000n, 3000000n], agent3: [0n, 0n] };

// Rounds: calm (price 0, few bids) -> peak (contested) -> calm again.
const rounds = [];
let n = 388;
const reqIds = [];
for (let i = 0; i < 24; i++) {
  n++;
  const peak = i >= 9 && i <= 17;
  const nb = peak ? 4 + Math.floor(rnd() * 5) : 1 + Math.floor(rnd() * 2);
  const bids = [];
  for (let j = 0; j < nb; j++) {
    const ag = ["agent1", "agent2", "agent3"][Math.floor(rnd() * 3)];
    const [lo, hi] = agents[ag];
    const bid = lo + BigInt(Math.floor(rnd() * Number(hi - lo + 1n))) ;
    const id = "r_" + hex(8);
    reqIds.push(id);
    bids.push({ req: id, agent: ag, bid: (bid - (bid % 10000n)).toString() });
  }
  const k = peak ? 1 + Math.floor(rnd() * 2) : 3;
  const sorted = [...bids].sort((a, b) => (BigInt(b.bid) > BigInt(a.bid) ? 1 : -1));
  const eligible = sorted;
  const winners = eligible.slice(0, k);
  const contested = eligible.length > k;
  const price = contested ? eligible[k].bid : "0";
  const wl = winners.map((b, j) => ({ req: b.req, provider: provs[j % 2].id }));
  rounds.push({ round: n, model: "qwen2.5-0.5b", k, reserve: "0", contested, price: winners.length ? price : "0", bids, winners: wl, standby: [], over_cap: [], at: T0 + i * 10000, log_seq: 1700 + i * 6 });
}
rounds.reverse(); // newest first, as GET /v1/rounds returns them

// Requests: a mix of states. Two have proof frames (one settled, one cancelled by a crashed provider).
const mkView = (o) => {
  const p = provs.find((x) => x.id === o.provider) ?? provs[0];
  const b = base(p);
  const pp = BigInt(o.pp ?? 0);
  const at = o.at;
  const states = o.path;
  const dur = { Won: 6000, Invoiced: 300, Locked: 1400, Serving: 20, Delivered: 2600, Settled: 700, Cancelled: 900, Unpaid: 20000, Expired: 120000 };
  let t = at;
  const history = states.map((s, i) => ({ state: s, at: i ? (t += dur[s] ?? 500) : t }));
  const final = states.at(-1);
  const K = "0x" + hex(32);
  return {
    id: o.id ?? "r_" + hex(8), agent: o.agent, model: "qwen2.5-0.5b", state: final, version: states.length,
    bid: String(o.bid ?? 0), max_total: "20000000", max_tokens: 128,
    provider: final === "Queued" || final === "Expired" ? null : p.id, round: o.round ?? null, mode: final === "Queued" || final === "Expired" ? null : o.mode,
    priority_price: final === "Queued" || final === "Expired" ? null : pp.toString(), base_price: final === "Queued" || final === "Expired" ? null : b.toString(),
    amount: final === "Queued" || final === "Expired" ? null : (b + pp).toString(), payment_hash: final === "Queued" || final === "Expired" ? null : sha(K),
    preimage: final === "Settled" ? K : undefined, _K: K, pay_by: null,
    reason: o.reason ?? null, ttft_ms: final === "Settled" ? 900 + Math.floor(rnd() * 1500) : null, completion_tokens: final === "Settled" ? 40 : null,
    submitted_at: at, deadline_at: at + 120000, history,
  };
};
const HAPPY = ["Won", "Invoiced", "Locked", "Serving", "Delivered", "Settled"];
const reqs = [];
const ags = ["agent1", "agent2", "agent3"];
for (let i = 0; i < 26; i++) {
  const ag = ags[i % 3];
  const r = rounds[Math.floor(i / 2) % rounds.length];
  const peak = r.contested;
  let path = ["Queued", ...HAPPY], mode = peak ? "auction" : i % 4 ? "instant" : "standby", reason = null;
  if (mode === "instant") path = HAPPY;
  if (i === 3) { path = ["Queued", "Won", "Invoiced", "Unpaid"]; reason = "agent did not lock payment in time"; }
  if (i === 7) { path = ["Queued", "Expired"]; reason = "deadline passed while queued"; }
  if (i === 0) path = ["Queued"];
  if (i === 1) path = ["Queued", "Won", "Invoiced", "Locked", "Serving"];
  if (i === 2) path = ["Won", "Invoiced"];
  reqs.push(mkView({ agent: ag, bid: agents[ag][0], provider: provs[i % 2].id, pp: peak && mode === "auction" ? r.price : 0, round: mode === "instant" ? null : r.round, mode, path, reason, at: T0 + 240000 - i * 9000 }));
}
// The killer-moment pair.
const settled = mkView({ id: "r_5e771ed0c0ffee01", agent: "agent1", bid: 5000000n, provider: "provB", pp: 3000000, round: 401, mode: "auction", path: ["Queued", ...HAPPY], at: T0 + 250000 });
const cancelled = mkView({ id: "r_c4nce11ed0000002", agent: "agent2", bid: 3000000n, provider: "provA", pp: 3000000, round: 402, mode: "auction", path: ["Queued", "Won", "Invoiced", "Locked", "Serving", "Cancelled"], reason: "not delivered: provider crashed (fault switch)", at: T0 + 262000 });
cancelled.id = "r_c4ce11ed00000002";
settled.id = "r_5e771ed0c0ffee01";
reqs.unshift(cancelled, settled);

const CH = "0x" + hex(32);
const bal = (local, held, pending) => ({ local: local.toString(), remote: "149997000000", held: held.toString(), pending, channels: 1 });
const frames = (v, seq) => seq.map(([state, inv, pay, tlc, local, held]) => {
  const hist = v.history.filter((h, i) => i <= v.history.findIndex((x) => x.state === state));
  const view = { ...v, state, history: hist, version: hist.length, preimage: state === "Settled" ? v._K : undefined };
  delete view._K;
  return {
    view,
    proof: {
      id: v.id, state, payment_hash: v.payment_hash, amount: v.amount,
      provider_invoice: inv,
      agent_payment: pay ? { status: pay, fee: "0x0", preimage: pay === "Success" ? v._K : null, failed_error: pay === "Failed" ? "IncorrectOrUnknownPaymentDetails" : null } : null,
      agent_pending_tlcs: tlc ? [{ channel: CH, amount: "0x" + BigInt(v.amount).toString(16), status: tlc, held: !JSON.stringify(tlc).includes("Remove"), expiry: 1797523200000 }] : [],
      agent_balance: bal(local, held, tlc && !JSON.stringify(tlc).includes("Remove") ? 1 : 0),
    },
  };
});
const A1 = 149812340000n, A2 = 149955000000n;
const sAmt = BigInt(settled.amount), cAmt = BigInt(cancelled.amount);
const proofs = {
  [settled.id]: frames(settled, [
    ["Invoiced", "Open", null, null, A1, 0n],
    ["Locked", "Received", "Inflight", { Outbound: "Committed" }, A1 - sAmt, sAmt],
    ["Serving", "Received", "Inflight", { Outbound: "Committed" }, A1 - sAmt, sAmt],
    ["Delivered", "Received", "Inflight", { Outbound: "Committed" }, A1 - sAmt, sAmt],
    ["Settled", "Paid", "Success", { Outbound: { RemoveWaitAck: "Fulfill" } }, A1 - sAmt, 0n],
    ["Settled", "Paid", "Success", null, A1 - sAmt, 0n],
  ]),
  [cancelled.id]: frames(cancelled, [
    ["Invoiced", "Open", null, null, A2, 0n],
    ["Locked", "Received", "Inflight", { Outbound: "Committed" }, A2 - cAmt, cAmt],
    ["Serving", "Received", "Inflight", { Outbound: "Committed" }, A2 - cAmt, cAmt],
    ["Serving", "Received", "Inflight", { Outbound: "Committed" }, A2 - cAmt, cAmt],
    ["Cancelled", "Cancelled", "Inflight", { Outbound: { RemoveWaitAck: "Fail" } }, A2 - cAmt, 0n],
    ["Cancelled", "Cancelled", "Failed", null, A2, 0n],
  ]),
};
for (const r of reqs) delete r._K;

const market = {
  config: { roundMs: 10000, reserve: "0", payWindowMs: 20000, serveTimeoutMs: 90000 },
  models: [{ model: "qwen2.5-0.5b", queued: 5, free_slots: 0 }],
  providers: [
    { id: "provA", model: "qwen2.5-0.5b", slots: 1, busy: 1, paused: false, price_per_request: "2000000", price_per_1k_tokens: "1000000", delivered: 41, cancelled: 3, unpaid: 1, median_ttft_ms: 1840 },
    { id: "provB", model: "qwen2.5-0.5b", slots: 2, busy: 2, paused: false, price_per_request: "3000000", price_per_1k_tokens: "1000000", delivered: 77, cancelled: 1, unpaid: 0, median_ttft_ms: 1620 },
  ],
  open: [],
  round: rounds[0].round,
  log_tip: { seq: 1846, hash: "0x" + hex(32) },
  log_public_key: "0x" + hex(32),
};
const anchors = {
  anchors: [3, 2, 1].map((s) => {
    const tx = "0x" + hex(32);
    return { seq: s, txHash: tx, index: 0, fromRecord: (s - 1) * 600 + 1, toRecord: s * 600, root: "0x" + hex(32), explorer: "https://testnet.explorer.nervos.org/transaction/" + tx, providers: [{ id: "provA", delivered: 12 * s, cancelled: s, unpaid: 0, medianTtftMs: 1800 }, { id: "provB", delivered: 25 * s, cancelled: 0, unpaid: 0, medianTtftMs: 1600 }] };
  }),
  address: "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq_sample_address",
  balance_ckb: "9999.9987",
  every_ms: 600000,
  last_error: null,
};
const out = { _comment: "Sample data for the dashboard's ?demo=1 mode only. Not real: generated, shown with a DEMO DATA banner.", market, rounds, requests: reqs, proofs, anchors };
writeFileSync(process.argv[2], JSON.stringify(out));
console.log("ok", reqs.length, "requests", rounds.length, "rounds");
