import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEngine } from "../src/market/engine.mjs";
import { makeLog, verifyLog } from "../src/market/log.mjs";
import { mockNetwork } from "../src/fiber/mock.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (hex) => "0x" + createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex");
const keyPath = join(mkdtempSync(join(tmpdir(), "faa-")), "log.pem");

function setup({ slots = [1], dispatch, config = {}, db = new DatabaseSync(":memory:") } = {}) {
  const net = mockNetwork();
  const providers = slots.map((s, i) => ({
    id: `p${i}`, model: "tiny", slots: s, pricePerRequest: 1000n + BigInt(i) * 500n, pricePer1kTokens: 0n, fiber: net.providerNode(`p${i}`),
  }));
  const log = makeLog({ db, keyPath });
  const engine = makeEngine({
    db, log, providers,
    dispatch: dispatch ?? (async (p, r) => ({ content: `answer to ${r.id} from ${p.id}`, usage: { completion_tokens: 5 }, ttft_ms: 12 })),
    config: { pollMs: 5, payWindowMs: 300, roundMs: 1e9, ...config },
  });
  return { net, engine, log, db, providers };
}

/** An agent that pays whatever the market invoices it, like the SDK does within its caps. */
async function payWhenInvoiced(engine, wallet, id, { pay = true } = {}) {
  let v = engine.get(id);
  while (v.state !== "Invoiced" && !["Settled", "Cancelled", "Unpaid", "Expired"].includes(v.state)) v = await engine.waitChange(id, v.version, 2000);
  if (v.state === "Invoiced" && pay) await wallet.pay(v.invoice);
  while (!["Settled", "Cancelled", "Unpaid", "Expired"].includes(v.state)) v = await engine.waitChange(id, v.version, 2000);
  return v;
}

const msg = [{ role: "user", content: "hi" }];

test("no congestion: instant dispatch at base price, pay on delivery, receipt = K", async () => {
  const { net, engine, log } = setup();
  const w = net.agentWallet("a1");
  const before = w.balance();
  const v0 = engine.submit({ agent: "a1", model: "tiny", messages: msg, bid: 50n, max_total: 10_000n });
  assert.equal(v0.state, "Won");
  assert.equal(v0.mode, "instant");
  assert.equal(v0.priority_price, "0");
  const v = await payWhenInvoiced(engine, w, v0.id);
  assert.equal(v.state, "Settled");
  assert.match(v.answer, /answer to/);
  assert.equal(sha256(v.preimage), v.payment_hash, "receipt K hashes to H");
  assert.equal(w.balance().local, before.local - 1000n);
  assert.equal(w.balance().held, 0n);
  const entries = log.range(1, log.tip().seq);
  assert.ok(verifyLog(entries, log.publicKeyHex).ok);
  assert.equal(entries.at(-1).record.state, "Settled");
});

test("provider fails mid-answer: hold cancelled, agent pays nothing", async () => {
  const { net, engine } = setup({ dispatch: async () => { throw new Error("GPU fell over"); } });
  const w = net.agentWallet("a1");
  const before = w.balance();
  const v0 = engine.submit({ agent: "a1", model: "tiny", messages: msg, max_total: 10_000n });
  const v = await payWhenInvoiced(engine, w, v0.id);
  assert.equal(v.state, "Cancelled");
  assert.match(v.reason, /GPU fell over/);
  assert.equal(v.answer, undefined);
  assert.deepEqual(w.balance(), before);
});

test("empty or oversized answers are not 'delivered'", async () => {
  for (const [answer, re] of [[{ content: "  " }, /empty/], [{ content: "x", usage: { completion_tokens: 999 } }, /max_tokens/]]) {
    const { net, engine } = setup({ dispatch: async () => answer });
    const w = net.agentWallet("a1");
    const v = await payWhenInvoiced(engine, w, engine.submit({ agent: "a1", model: "tiny", messages: msg, max_total: 10_000n, max_tokens: 16 }).id);
    assert.equal(v.state, "Cancelled");
    assert.match(v.reason, re);
    assert.equal(w.balance().held, 0n);
  }
});

test("winner that never pays: Unpaid, invoice cancelled, slot freed", async () => {
  const { net, engine } = setup();
  const w = net.agentWallet("a1");
  const v = await payWhenInvoiced(engine, w, engine.submit({ agent: "a1", model: "tiny", messages: msg, max_total: 10_000n }).id, { pay: false });
  assert.equal(v.state, "Unpaid");
  assert.equal(net.byHash.get(v.payment_hash).status, "Cancelled");
  assert.equal(engine.snapshot().models[0].free_slots, 1);
});

test("congestion: one slot, three bidders -> uniform price = highest losing bid; losers stay queued", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { net, engine, log } = setup({ dispatch: async (p, r) => { await gate; return { content: "ok" }; } });
  const wa = net.agentWallet("busy"), w1 = net.agentWallet("urgent"), w2 = net.agentWallet("normal"), w3 = net.agentWallet("background");
  // Occupy the only slot.
  const first = engine.submit({ agent: "busy", model: "tiny", messages: msg, max_total: 10_000n });
  const pFirst = payWhenInvoiced(engine, wa, first.id);
  const u = engine.submit({ agent: "urgent", model: "tiny", messages: msg, bid: 900n, max_total: 10_000n });
  const n = engine.submit({ agent: "normal", model: "tiny", messages: msg, bid: 300n, max_total: 10_000n });
  const bg = engine.submit({ agent: "background", model: "tiny", messages: msg, bid: 0n, max_total: 10_000n });
  assert.equal(u.state, "Queued");
  // While the slot is busy, a round clears nobody (k = 0) but publishes the bids.
  const r0 = engine.closeRound("tiny");
  assert.equal(r0.k, 0);
  assert.equal(r0.bids.length, 3);
  release();
  await pFirst;
  const r1 = engine.closeRound("tiny");
  assert.equal(r1.k, 1);
  assert.equal(r1.price, 300n, "pays the highest losing bid, not its own 900");
  assert.deepEqual(r1.winners.map((x) => x.req), [u.id]);
  const vu = await payWhenInvoiced(engine, w1, u.id);
  assert.equal(vu.state, "Settled");
  assert.equal(vu.amount, (1000n + 300n).toString());
  assert.equal(engine.get(n.id).state, "Queued");
  assert.equal(engine.get(bg.id).state, "Queued");
  const roundRec = log.range(1, log.tip().seq).find((e) => e.record.type === "round" && e.record.round === r1.round);
  assert.equal(roundRec.record.bids.length, 3, "every bid is published");
  void w2; void w3;
});

test("cheapest provider first; slots across providers add up; over-cap winners stay queued", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { net, engine } = setup({ slots: [1, 1], dispatch: async () => { await gate; return { content: "ok" }; } });
  const w = net.agentWallet("a");
  const a = engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n });
  assert.equal(a.provider, "p0", "p0 (base 1000) is cheaper than p1 (base 1500)");
  const b = engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n });
  assert.equal(b.state, "Won", "the second slot is free, so b dispatches at once too");
  assert.equal(b.provider, "p1");
  // Both slots busy: c (rich) and d (cap too low for any provider + price) queue.
  const c = engine.submit({ agent: "a", model: "tiny", messages: msg, bid: 500n, max_total: 10_000n });
  const d = engine.submit({ agent: "a", model: "tiny", messages: msg, bid: 400n, max_total: 1200n });
  assert.equal(c.state, "Queued");
  release();
  await Promise.all([payWhenInvoiced(engine, w, a.id), payWhenInvoiced(engine, w, b.id)]);
  const r = engine.closeRound("tiny");
  assert.equal(r.k, 2);
  assert.equal(r.price, 0n, "two slots, two bids: uncontested, price = reserve (0)");
  assert.deepEqual(r.winners.map((x) => x.req), [c.id]);
  assert.deepEqual(r.over_cap, [d.id], "d won the auction but no provider fits its 1200 cap at base 1500");
  assert.equal(engine.get(d.id).state, "Queued");
  // d still fits p0 (base 1000) once p0 is free again.
  await payWhenInvoiced(engine, w, c.id);
  const r2 = engine.closeRound("tiny");
  assert.deepEqual(r2.winners.map((x) => x.provider), ["p0"]);
  await payWhenInvoiced(engine, w, d.id);
});

test("a request only goes instant when nobody else waits; deadline expiry while queued", async () => {
  const { net, engine } = setup({ slots: [1] });
  const w = net.agentWallet("a");
  const a = engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n });
  assert.equal(a.state, "Won");
  const b = engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n, deadline_ms: 1 });
  assert.equal(b.state, "Queued");
  await sleep(5);
  engine.closeRound("tiny");
  assert.equal(engine.get(b.id).state, "Expired");
  await payWhenInvoiced(engine, w, a.id);
});

test("raise and withdraw only while queued; bids only go up", async () => {
  const { net, engine } = setup({ slots: [1] });
  const w = net.agentWallet("a");
  const a = engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n });
  const b = engine.submit({ agent: "a", model: "tiny", messages: msg, bid: 10n, max_total: 10_000n });
  assert.equal(engine.raise(b.id, 20n).bid, "20");
  assert.throws(() => engine.raise(b.id, 5n), /only go up/);
  assert.throws(() => engine.withdraw(a.id), /queued/);
  assert.equal(engine.withdraw(b.id).state, "Withdrawn");
  await payWhenInvoiced(engine, w, a.id);
});

test("restart mid-request: reconcile cancels a held-but-undelivered payment", async () => {
  const db = new DatabaseSync(":memory:");
  let hang = true;
  const s1 = setup({ db, dispatch: async () => { while (hang) await sleep(5); return { content: "late" }; } });
  const w = s1.net.agentWallet("a");
  const v0 = s1.engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 10_000n });
  let v = s1.engine.get(v0.id);
  while (v.state !== "Invoiced") v = await s1.engine.waitChange(v0.id, v.version, 1000);
  await w.pay(v.invoice);
  while (v.state !== "Serving") v = await s1.engine.waitChange(v0.id, v.version, 1000);
  s1.engine.stop(); // "crash" while serving
  // A new engine on the same DB and the same provider nodes.
  const log2 = makeLog({ db, keyPath });
  const e2 = makeEngine({ db, log: log2, providers: s1.providers, dispatch: async () => ({ content: "x" }), config: { pollMs: 5 } });
  await e2.reconcile();
  assert.equal(e2.get(v0.id).state, "Cancelled");
  assert.equal(w.balance().held, 0n);
  hang = false;
});

test("validation errors", () => {
  const { engine } = setup();
  assert.throws(() => engine.submit({ agent: "a", model: "nope", messages: msg, max_total: 1n }), /no provider/);
  assert.throws(() => engine.submit({ agent: "a", model: "tiny", messages: [], max_total: 1n }), /messages/);
  assert.throws(() => engine.submit({ agent: "a", model: "tiny", messages: msg }), /max_total/);
  assert.throws(() => engine.submit({ agent: "a", model: "tiny", messages: msg, max_total: 5n, bid: -1n }), /bid/);
});

test("provider stats survive a market restart (they go into anchors, whose counts may never go down)", async () => {
  const db = new DatabaseSync(":memory:");
  const first = setup({ db });
  const w = first.net.agentWallet("a1");
  for (let i = 0; i < 2; i++) {
    const v0 = first.engine.submit({ agent: "a1", model: "tiny", messages: msg, bid: 0n, max_total: 10_000n });
    assert.equal((await payWhenInvoiced(first.engine, w, v0.id)).state, "Settled");
  }
  const unpaid = first.engine.submit({ agent: "a1", model: "tiny", messages: msg, bid: 0n, max_total: 10_000n });
  assert.equal((await payWhenInvoiced(first.engine, w, unpaid.id, { pay: false })).state, "Unpaid");
  first.engine.stop();
  const before = first.engine.providerStats()[0];
  assert.deepEqual([before.delivered, before.unpaid], [2, 1]);

  const second = setup({ db }); // a new engine on the same database = a restarted market
  const after = second.engine.providerStats()[0];
  assert.deepEqual([after.delivered, after.cancelled, after.unpaid, after.median_ttft_ms], [before.delivered, before.cancelled, before.unpaid, before.median_ttft_ms]);
  second.engine.stop();
});
