// Chaos tests against the LIVE demo (market + adapters + Fiber nodes running). Each scenario checks, on the agent's
// own node, that a failed request cost the agent nothing (balance restored to the shannon, no TLC left held).
//
//   node scripts/chaos.mjs [scenario...]     crash | hang | empty | unpaid | restart   (default: all)
//
// Provider B is paused during the run so every request lands on provider A, whose fault switch we flip.
// Results: spike/results/chaos-<timestamp>.json
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadDemoConfig, secrets, ROOT } from "../src/common/config.mjs";
import { rpcUrl } from "../src/common/topology.mjs";
import { fiberNode, balances, sleep, ckb } from "../src/fiber/rpc.mjs";
import { makeAgent } from "../src/agent/sdk.mjs";

const cfg = loadDemoConfig();
const MARKET = `http://127.0.0.1:${cfg.market.port}`;
const admin = secrets().adminToken;
const A = cfg.agents[0];
const agentNode = fiberNode(rpcUrl(A.node));
const model = cfg.providers[0].model;
const msg = [{ role: "user", content: "Name a colour." }];

async function adminCall(path, body) {
  const r = await fetch(MARKET + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${admin}` }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}
const fault = (mode) => adminCall("/v1/admin/fault", { provider: "provA", mode });
const pauseB = (paused) => adminCall("/v1/admin/pause", { provider: "provB", paused });
const get = (id, since = -1, wait = 0) => fetch(`${MARKET}/v1/requests/${id}?since=${since}&wait=${wait}`).then((r) => r.json());

async function settledBalance() {
  // Wait until nothing is held, then read the spendable balance.
  for (let i = 0; i < 60; i++) {
    const b = await balances(agentNode);
    if (b.held === 0n && b.pending === 0) return b.local;
    await sleep(500);
  }
  return (await balances(agentNode)).local;
}

const agent = makeAgent({ id: A.id, marketUrl: MARKET, node: agentNode, caps: { maxPerRequest: A.maxPerRequest, maxPerHour: A.budgetPerHour } });

async function failedRequest(name, mode, { deadline_ms = 120_000 } = {}) {
  await fault(mode);
  const before = await settledBalance();
  const r = await agent.chat({ model, messages: msg, max_tokens: 16, deadline_ms });
  await fault("none");
  const after = await settledBalance();
  return {
    scenario: name,
    pass: r.state === "Cancelled" && after === before && !r.refund?.charged,
    state: r.state,
    reason: r.reason,
    agent_payment: r.refund?.payment_status,
    failed_error: r.refund?.failed_error,
    balance_before: before.toString(),
    balance_after: after.toString(),
    restored_to_the_shannon: after === before,
  };
}

const scenarios = {
  crash: () => failedRequest("provider crashes after the money is locked", "crash"),
  empty: () => failedRequest("provider returns an empty answer", "empty"),
  // A hanging provider: the market's timeout (bounded by the request deadline) must cancel the hold.
  hang: () => failedRequest("provider hangs; market times out", "hang", { deadline_ms: 25_000 }),

  async unpaid() {
    const before = await settledBalance();
    const res = await fetch(`${MARKET}/v1/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: A.id, model, messages: msg, max_tokens: 16, bid: "0", max_total: A.maxPerRequest }) });
    let v = await res.json();
    const t0 = Date.now();
    while (!["Unpaid", "Settled", "Cancelled", "Expired"].includes(v.state) && Date.now() - t0 < 60_000) v = await get(v.id, v.version, 25_000);
    const inv = await fiberNode(rpcUrl(cfg.providers.find((p) => p.id === v.provider).node)).getInvoice(v.payment_hash);
    const after = await settledBalance();
    return { scenario: "winner never pays", pass: v.state === "Unpaid" && inv.status === "Cancelled" && after === before, state: v.state, reason: v.reason, provider_invoice: inv.status, slot_freed_after_ms: Date.now() - t0 };
  },

  async restart() {
    await fault("hang");
    const before = await settledBalance();
    const p = agent.chat({ model, messages: msg, max_tokens: 16, deadline_ms: 120_000 }).catch((e) => ({ state: "error", reason: e.message }));
    // Wait until the money is locked and the provider is "serving" (hanging), then restart the market.
    let locked = false;
    for (let i = 0; i < 60 && !locked; i++) {
      await sleep(500);
      const b = await balances(agentNode);
      locked = b.held > 0n;
    }
    await sleep(1500);
    execFileSync(process.execPath, [join(ROOT, "scripts", "demo.mjs"), "stop", "market"], { stdio: "ignore" });
    await sleep(1000);
    execFileSync(process.execPath, [join(ROOT, "scripts", "demo.mjs"), "start", "market"], { stdio: "ignore" });
    await fault("none");
    const r = await Promise.race([p, sleep(90_000).then(() => ({ state: "agent still waiting" }))]);
    const after = await settledBalance();
    return { scenario: "market restarts while the provider is serving", pass: locked && after === before, locked_before_restart: locked, agent_view: r.state, reason: r.reason, balance_before: before.toString(), balance_after: after.toString(), restored_to_the_shannon: after === before };
  },
};

const pick = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(scenarios);
const results = [];
await pauseB(true);
try {
  for (const s of pick) {
    process.stdout.write(`${s} ... `);
    try {
      const r = await scenarios[s]();
      results.push(r);
      console.log(r.pass ? "PASS" : "FAIL", JSON.stringify(r));
    } catch (e) {
      results.push({ scenario: s, pass: false, error: e.message });
      console.log("ERROR", e.message);
      await fault("none").catch(() => {});
    }
  }
} finally {
  await pauseB(false).catch(() => {});
  await fault("none").catch(() => {});
}
mkdirSync(join(ROOT, "spike", "results"), { recursive: true });
const file = join(ROOT, "spike", "results", `chaos-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), agent_spendable_ckb: ckb(await settledBalance()), results }, null, 2));
console.log(`${results.filter((r) => r.pass).length}/${results.length} passed -> ${file}`);
