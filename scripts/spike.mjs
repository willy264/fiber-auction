// M0 Fiber spike (research/C §8) on this project's own testnet nodes: agentN -> hub -> provX.
//
//   node scripts/spike.mjs e1 [agent] [prov]        hold invoice: lock, wrong-secret refusal, settle, receipt = K
//   node scripts/spike.mjs e2 [agent] [prov]        hold invoice: lock, cancel, balance restored to the shannon
//   node scripts/spike.mjs e3 [n] [agent] [prov]    n concurrent holds (default 20); settle evens, cancel odds
//   node scripts/spike.mjs e4 [n] [agent] [prov]    latency of n sequential holds (default 50), settled at once
//   node scripts/spike.mjs e5 [minutes] [agent] [prov]  a payment every 10 s plus a hold every 30 s
//
// Every run writes spike/results/<exp>-<timestamp>.json. Amounts are tiny (0.01-1 CKB).
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fiberNode, sleep, big, ckb, balances, tlcHeld } from "../src/fiber/rpc.mjs";
import { rpcUrl } from "../src/common/topology.mjs";

const sha256 = (buf) => "0x" + createHash("sha256").update(buf).digest("hex");
const secret = () => {
  const k = randomBytes(32);
  return { K: "0x" + k.toString("hex"), H: sha256(k) };
};
const t = () => performance.now();
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};
const stats = (arr) => ({ n: arr.length, p50: pct(arr, 50), p90: pct(arr, 90), p99: pct(arr, 99), max: arr.length ? Math.round(Math.max(...arr)) : null });

async function waitFor(fn, { timeoutMs = 60_000, everyMs = 200, label = "condition" } = {}) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(everyMs);
  }
}
const invoiceStatus = (prov, H) => prov.getInvoice(H).then((r) => r.status);
const paymentStatus = (agent, H) => agent.getPayment(H).then((r) => r).catch(() => null);

function save(name, data) {
  mkdirSync("spike/results", { recursive: true });
  const file = `spike/results/${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(data, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log("saved", file);
}

/** One hold payment: create (K,H), invoice on the provider, pay from the agent, wait until Received. */
async function lockOne(agent, prov, amount, label) {
  const { K, H } = secret();
  const t0 = t();
  const inv = await prov.newHoldInvoice({ amount, paymentHash: H, description: label, expirySec: 300 });
  const t0b = t();
  await agent.sendPayment({ invoice: inv.invoice_address });
  await waitFor(async () => {
    if ((await invoiceStatus(prov, H)) === "Received") return true;
    const p = await paymentStatus(agent, H);
    if (p?.status === "Failed") throw new Error(`payment ${label} failed: ${p.failed_error}`);
    return false;
  }, { label: `Received ${label}`, everyMs: 100 });
  const t1 = t();
  return { K, H, inv, times: { invoice_ms: t0b - t0, lock_ms: t1 - t0b } };
}

async function e1(agentName = "agent1", provName = "provA") {
  const agent = fiberNode(rpcUrl(agentName)), prov = fiberNode(rpcUrl(provName));
  const before = { agent: await balances(agent), prov: await balances(prov) };
  const amount = 100_000_000n; // 1 CKB
  const L = await lockOne(agent, prov, amount, "e1");
  const pay = await paymentStatus(agent, L.H);
  const held = await balances(agent);
  let wrongSecret = null;
  try {
    await prov.settleInvoice(L.H, "0x" + "00".repeat(31) + "01");
    wrongSecret = "ACCEPTED (bad)";
  } catch (e) {
    wrongSecret = e.message;
  }
  const t2 = t();
  await prov.settleInvoice(L.H, L.K);
  const fin = await waitFor(async () => {
    const p = await paymentStatus(agent, L.H);
    return p?.status === "Success" ? p : null;
  }, { label: "Success", everyMs: 100 });
  const t3 = t();
  const after = { agent: await balances(agent), prov: await balances(prov) };
  const result = {
    pass: fin.payment_preimage === L.K && /mismatch/i.test(wrongSecret) && pay?.status === "Inflight",
    payer_status_while_held: pay?.status,
    agent_pending_tlcs_while_held: held.pending,
    agent_held_ckb: ckb(held.held),
    wrong_secret_response: wrongSecret,
    receipt_equals_K: fin.payment_preimage === L.K,
    fee_ckb: ckb(fin.fee),
    lock_ms: Math.round(L.times.lock_ms),
    release_ms: Math.round(t3 - t2),
    agent_spent_ckb: ckb(before.agent.local - after.agent.local),
    provider_gained_ckb: ckb(after.prov.local - before.prov.local),
  };
  console.log(result);
  save("e1", result);
}

async function e2(agentName = "agent1", provName = "provA") {
  const agent = fiberNode(rpcUrl(agentName)), prov = fiberNode(rpcUrl(provName));
  const before = await balances(agent);
  const L = await lockOne(agent, prov, 100_000_000n, "e2");
  const held = await balances(agent);
  const t2 = t();
  const c = await prov.cancelInvoice(L.H);
  const fin = await waitFor(async () => {
    const p = await paymentStatus(agent, L.H);
    return p?.status === "Failed" ? p : null;
  }, { label: "Failed", everyMs: 100 });
  const t3 = t();
  await waitFor(async () => (await balances(agent)).pending === 0, { label: "no pending TLC", timeoutMs: 30_000 });
  const after = await balances(agent);
  let settleAfterCancel;
  try {
    await prov.settleInvoice(L.H, L.K);
    settleAfterCancel = "ACCEPTED (bad)";
  } catch (e) {
    settleAfterCancel = e.message;
  }
  const result = {
    pass: after.local === before.local && /cancel/i.test(settleAfterCancel),
    cancel_response_status: c.status,
    payer_final_status: fin.status,
    failed_error: fin.failed_error,
    held_while_locked_ckb: ckb(held.held),
    balance_before_shannons: before.local,
    balance_after_shannons: after.local,
    restored_to_the_shannon: after.local === before.local,
    refund_ms: Math.round(t3 - t2),
    settle_after_cancel: settleAfterCancel,
  };
  console.log(result);
  save("e2", result);
}

async function e3(n = 20, agentName = "agent1", provName = "provA") {
  n = Number(n);
  const agent = fiberNode(rpcUrl(agentName)), prov = fiberNode(rpcUrl(provName)), hub = fiberNode(rpcUrl("hub"));
  const before = await balances(agent);
  const amount = 10_000_000n; // 0.1 CKB
  const start = t();
  const locks = await Promise.allSettled(Array.from({ length: n }, (_, i) => lockOne(agent, prov, amount, `e3-${i}`)));
  const lockedAt = t() - start;
  const ok = locks.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const hubChans = await hub.channels();
  const hubPending = hubChans.reduce((s, c) => s + (c.pending_tlcs ?? []).filter(tlcHeld).length, 0);
  await Promise.all(ok.map((L, i) => (i % 2 === 0 ? prov.settleInvoice(L.H, L.K) : prov.cancelInvoice(L.H))));
  const finals = await Promise.all(ok.map((L) => waitFor(async () => {
    const p = await paymentStatus(agent, L.H);
    return p && (p.status === "Success" || p.status === "Failed") ? p.status : null;
  }, { label: "final", timeoutMs: 120_000 })));
  await waitFor(async () => (await balances(agent)).pending === 0, { label: "drain", timeoutMs: 60_000 });
  const after = await balances(agent);
  const settled = finals.filter((s) => s === "Success").length;
  const fees = (await Promise.all(ok.filter((_, i) => i % 2 === 0).map((L) => agent.getPayment(L.H)))).reduce((s, p) => s + big(p.fee), 0n);
  const expectedSpend = BigInt(settled) * amount + fees;
  const result = {
    pass: ok.length === n && settled === Math.ceil(n / 2) && before.local - after.local === expectedSpend,
    requested: n,
    reached_received: ok.length,
    lock_failures: locks.filter((r) => r.status === "rejected").map((r) => r.reason.message).slice(0, 5),
    all_locked_after_ms: Math.round(lockedAt),
    lock_ms: stats(ok.map((L) => L.times.lock_ms)),
    hub_pending_tlcs_at_peak: hubPending,
    settled,
    cancelled: finals.filter((s) => s === "Failed").length,
    balances_reconcile: before.local - after.local === expectedSpend,
  };
  console.log(result);
  save(`e3-n${n}`, result);
}

async function e4(n = 50, agentName = "agent1", provName = "provA") {
  n = Number(n);
  const agent = fiberNode(rpcUrl(agentName)), prov = fiberNode(rpcUrl(provName));
  const rows = [];
  for (let i = 0; i < n; i++) {
    try {
      const L = await lockOne(agent, prov, 1_000_000n, `e4-${i}`); // 0.01 CKB
      const t2 = t();
      await prov.settleInvoice(L.H, L.K);
      await waitFor(async () => (await paymentStatus(agent, L.H))?.status === "Success", { label: "Success", everyMs: 100 });
      rows.push({ i, lock_ms: L.times.lock_ms, release_ms: t() - t2, ok: true });
    } catch (e) {
      rows.push({ i, ok: false, error: e.message });
    }
    process.stdout.write(".");
  }
  const okRows = rows.filter((r) => r.ok);
  const result = {
    pass: okRows.length === n && pct(okRows.map((r) => r.lock_ms), 90) < 5000,
    n,
    failures: n - okRows.length,
    lock_ms: stats(okRows.map((r) => r.lock_ms)),
    release_ms: stats(okRows.map((r) => r.release_ms)),
    rows,
  };
  console.log("\n", { ...result, rows: undefined });
  save(`e4-n${n}`, result);
}

async function e5(minutes = 30, agentName = "agent1", provName = "provA") {
  const agent = fiberNode(rpcUrl(agentName)), prov = fiberNode(rpcUrl(provName));
  const endAt = Date.now() + Number(minutes) * 60_000;
  const micro = [], holds = [];
  let tick = 0;
  while (Date.now() < endAt) {
    const tickStart = Date.now();
    tick++;
    try {
      // Plain invoice: the provider holds the secret; the agent pays after the round (max loss: one round).
      const inv = await prov.newInvoice({ amount: 100_000n, description: `round ${tick}` }); // 0.001 CKB
      const t0 = t();
      const p = await agent.sendPayment({ invoice: inv.invoice_address });
      await waitFor(async () => (await paymentStatus(agent, p.payment_hash))?.status === "Success", { label: "micro", everyMs: 100, timeoutMs: 15_000 });
      micro.push({ tick, ms: t() - t0, at: Date.now() });
    } catch (e) {
      micro.push({ tick, error: e.message, at: Date.now() });
    }
    if (tick % 3 === 0) {
      lockOne(agent, prov, 1_000_000n, `e5-hold-${tick}`)
        .then(async (L) => {
          await prov.settleInvoice(L.H, L.K);
          holds.push({ tick, lock_ms: L.times.lock_ms });
        })
        .catch((e) => holds.push({ tick, error: e.message }));
    }
    process.stdout.write(micro.at(-1).error ? "x" : ".");
    await sleep(Math.max(0, 10_000 - (Date.now() - tickStart)));
  }
  await sleep(5000);
  const okMicro = micro.filter((m) => !m.error);
  const firstTen = okMicro.filter((m) => m.at < okMicro[0].at + 600_000).map((m) => m.ms);
  const lastTen = okMicro.filter((m) => m.at > okMicro.at(-1).at - 600_000).map((m) => m.ms);
  const result = {
    pass: okMicro.length === micro.length && okMicro.every((m) => m.ms < 3000),
    minutes: Number(minutes),
    rounds: micro.length,
    round_failures: micro.length - okMicro.length,
    round_payment_ms: stats(okMicro.map((m) => m.ms)),
    drift_p90_first_vs_last_10min: [pct(firstTen, 90), pct(lastTen, 90)],
    holds: holds.length,
    hold_failures: holds.filter((h) => h.error).length,
    hold_lock_ms: stats(holds.filter((h) => !h.error).map((h) => h.lock_ms)),
  };
  console.log("\n", result);
  save(`e5-${minutes}m`, result);
}

const [cmd, ...args] = process.argv.slice(2);
const exps = { e1, e2, e3, e4, e5 };
if (!exps[cmd]) {
  console.log("usage: node scripts/spike.mjs e1|e2|e3|e4|e5 [...]");
  process.exit(1);
}
try {
  await exps[cmd](...args);
} catch (e) {
  console.error("ERROR:", e.message);
  process.exit(1);
}
