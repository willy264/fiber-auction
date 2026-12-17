// Integration: the real HTTP server + engine + agent SDK, with the in-memory Fiber fake standing in for nodes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEngine } from "../src/market/engine.mjs";
import { makeLog } from "../src/market/log.mjs";
import { makeServer } from "../src/market/server.mjs";
import { makeAgent, makeAutobidder } from "../src/agent/sdk.mjs";
import { mockNetwork } from "../src/fiber/mock.mjs";

function agentNodeFor(net, wallet, { tamperAmount = false } = {}) {
  // The SDK's view of its own Fiber node, backed by the fake network.
  return {
    async parseInvoice(address) {
      const inv = net.invoices.get(address);
      return { invoice: { amount: "0x" + (inv.amount + (tamperAmount ? 1n : 0n)).toString(16), data: { payment_hash: inv.H } } };
    },
    async sendPayment({ invoice }) {
      await wallet.pay(invoice);
      return { status: "Inflight" };
    },
    async getPayment(H) {
      const inv = net.byHash.get(H);
      const status = inv.status === "Paid" ? "Success" : inv.status === "Cancelled" ? "Failed" : "Inflight";
      return { status, payment_preimage: inv.preimage ?? null, fee: "0x0", failed_error: status === "Failed" ? "InvoiceCancelled" : null };
    },
  };
}

async function setup(dispatch) {
  const net = mockNetwork();
  const db = new DatabaseSync(":memory:");
  const log = makeLog({ db, keyPath: join(mkdtempSync(join(tmpdir(), "faa-")), "k.pem") });
  const providers = [{ id: "p0", model: "m", slots: 1, pricePerRequest: 1000n, pricePer1kTokens: 0n, fiber: net.providerNode("p0") }];
  const engine = makeEngine({ db, log, providers, dispatch: dispatch ?? (async () => ({ content: "hello", usage: { completion_tokens: 1 }, ttft_ms: 5 })), config: { pollMs: 5, payWindowMs: 500, roundMs: 50 } });
  engine.start();
  const server = makeServer({ engine, log, adminToken: "t" });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { net, engine, server, url, close: () => (engine.stop(), server.close()) };
}

test("SDK: pays from its own node, gets the answer and a verified receipt", async () => {
  const s = await setup();
  try {
    const w = s.net.agentWallet("a1");
    const agent = makeAgent({ id: "a1", marketUrl: s.url, node: agentNodeFor(s.net, w), caps: { maxPerRequest: 5000n, maxPerHour: 100000n } });
    const r = await agent.chat({ model: "m", messages: [{ role: "user", content: "hi" }], bid: 10n });
    assert.equal(r.state, "Settled");
    assert.equal(r.answer, "hello");
    assert.equal(r.receipt.verified, true);
    assert.equal(agent.spentLastHour(), 1000n);
    // The public log is served and includes the outcome with the (now public) preimage.
    const logRes = await (await fetch(`${s.url}/v1/log`)).json();
    const outcome = logRes.entries.find((e) => e.record.type === "outcome");
    assert.equal(outcome.record.preimage, r.receipt.preimage);
  } finally {
    s.close();
  }
});

test("SDK: refuses an invoice whose amount differs from the announced one; agent pays nothing", async () => {
  const s = await setup();
  try {
    const w = s.net.agentWallet("a1");
    const before = w.balance();
    const agent = makeAgent({ id: "a1", marketUrl: s.url, node: agentNodeFor(s.net, w, { tamperAmount: true }), caps: { maxPerRequest: 5000n, maxPerHour: 100000n } });
    const r = await agent.chat({ model: "m", messages: [{ role: "user", content: "hi" }] });
    assert.equal(r.state, "Unpaid");
    assert.deepEqual(w.balance(), before);
  } finally {
    s.close();
  }
});

test("SDK: a provider failure is confirmed as a refund on the agent's own node", async () => {
  const s = await setup(async () => { throw new Error("boom"); });
  try {
    const w = s.net.agentWallet("a1");
    const agent = makeAgent({ id: "a1", marketUrl: s.url, node: agentNodeFor(s.net, w), caps: { maxPerRequest: 5000n, maxPerHour: 100000n } });
    const r = await agent.chat({ model: "m", messages: [{ role: "user", content: "hi" }] });
    assert.equal(r.state, "Cancelled");
    assert.equal(r.refund.payment_status, "Failed");
    assert.equal(r.refund.charged, false);
    assert.equal(w.balance().held, 0n);
  } finally {
    s.close();
  }
});

test("SDK: the hourly cap is a hard stop", async () => {
  const s = await setup();
  try {
    const w = s.net.agentWallet("a1");
    const agent = makeAgent({ id: "a1", marketUrl: s.url, node: agentNodeFor(s.net, w), caps: { maxPerRequest: 1500n, maxPerHour: 1500n } });
    assert.equal((await agent.chat({ model: "m", messages: [{ role: "user", content: "1" }] })).state, "Settled");
    // 500 shannons left this hour: below the 1000 base price, so the market can't place it.
    const r2 = await agent.chat({ model: "m", messages: [{ role: "user", content: "2" }], deadline_ms: 300 });
    assert.notEqual(r2.state, "Settled");
    assert.equal(agent.spentLastHour(), 1000n);
  } finally {
    s.close();
  }
});

test("server: validation errors come back as 4xx with a message; admin needs the token", async () => {
  const s = await setup();
  try {
    const bad = await fetch(`${s.url}/v1/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: "a", model: "m", messages: [] }) });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /messages/);
    const noAuth = await fetch(`${s.url}/v1/admin/pause`, { method: "POST", body: "{}" });
    assert.equal(noAuth.status, 401);
    const missing = await fetch(`${s.url}/v1/requests/r_0000000000000000`);
    assert.equal(missing.status, 404);
  } finally {
    s.close();
  }
});

test("autobidder: bids fall when spending runs ahead of budget", () => {
  const b = makeAutobidder({ value: 1000, budgetPerHour: 600, windowMs: 60_000 }); // target 10 per minute-window
  const first = b.bid();
  for (let i = 0; i < 5; i++) b.record(100);
  assert.ok(b.bid() < first, `bid ${b.bid()} should be below ${first}`);
});

test("server: the answer and invoice are the agent's alone; raise/withdraw need the request key", async () => {
  const s = await setup();
  try {
    const w = s.net.agentWallet("a1");
    const agent = makeAgent({ id: "a1", marketUrl: s.url, node: agentNodeFor(s.net, w), caps: { maxPerRequest: 5000n, maxPerHour: 100000n } });
    const r = await agent.chat({ model: "m", messages: [{ role: "user", content: "hi" }], bid: 10n });
    assert.equal(r.answer, "hello"); // the SDK (with its key) gets the answer
    const pub = await (await fetch(`${s.url}/v1/requests/${r.id}`)).json();
    assert.equal(pub.state, "Settled");
    assert.equal(pub.answer, undefined, "a stranger must not see the answer");
    assert.equal(pub.preimage, r.receipt.preimage, "the preimage is public after settle (it is in the log)");
    const adminView = await (await fetch(`${s.url}/v1/requests/${r.id}`, { headers: { authorization: "Bearer t" } })).json();
    assert.equal(adminView.answer, "hello");
    const list = await (await fetch(`${s.url}/v1/requests?recent=5`)).json();
    assert.equal(list.requests[0].id, r.id);
    assert.equal(list.requests[0].answer, undefined);
    assert.equal(list.requests[0].key, undefined);

    // A queued request: a stranger can neither withdraw it nor raise its bid; the owner can.
    // The first raw request takes the only slot (and never pays); the second has to queue.
    const post = async () => (await fetch(`${s.url}/v1/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: "a2", model: "m", messages: [{ role: "user", content: "x" }], max_tokens: 8, bid: "1", max_total: "5000" }) })).json();
    await post();
    const sub = await post();
    assert.equal(sub.state, "Queued");
    assert.match(sub.key, /^[0-9a-f]{32}$/);
    assert.equal((await fetch(`${s.url}/v1/requests/${sub.id}`, { method: "DELETE" })).status, 403);
    assert.equal((await fetch(`${s.url}/v1/requests/${sub.id}/bid`, { method: "POST", headers: { "content-type": "application/json", "x-request-key": "0".repeat(32) }, body: JSON.stringify({ bid: "99" }) })).status, 403);
    const raised = await fetch(`${s.url}/v1/requests/${sub.id}/bid`, { method: "POST", headers: { "content-type": "application/json", "x-request-key": sub.key }, body: JSON.stringify({ bid: "2" }) });
    assert.equal(raised.status, 200);
    const gone = await fetch(`${s.url}/v1/requests/${sub.id}`, { method: "DELETE", headers: { "x-request-key": sub.key } });
    assert.equal(gone.status, 200);
    assert.equal((await gone.json()).state, "Withdrawn");
  } finally {
    s.close();
  }
});
