// The market's anchoring loop: every `everyMs`, if the round log has grown, write the next CKB anchor
// (Merkle root of the new record hashes + cumulative provider stats) and remember it.
// It uses its own CKB key and cell chain (.data/market/anchor-*), separate from the anchor module's test chain.
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { DATA } from "../common/config.mjs";
import { makeAnchor, EXPLORER_TX } from "./anchor.mjs";

const FAUCET = "https://faucet-api.nervos.org/claim_events";

export async function makeAnchorService({ log, engine, db = null, everyMs = 600_000 }) {
  const anchor = makeAnchor({ keyFile: join(DATA, "market", "anchor-ckb.key"), stateFile: join(DATA, "market", "anchor-state.json") });
  const events = new EventEmitter();
  const done = []; // anchors written by this process, newest last
  let busy = false;
  let lastError = null;
  let fundingNote = null; // not an error: the faucet claim usually lands within a minute

  async function ensureFunds() {
    const { address, balance_ckb } = await anchor.info();
    if (Number(balance_ckb) >= 500) return;
    // Testnet only: top up from the public faucet (no captcha).
    await fetch(FAUCET, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }),
    }).catch(() => {});
    fundingNote = `balance was ${balance_ckb} CKB; faucet claim sent at ${new Date().toISOString()}`;
  }

  async function anchorNow() {
    if (busy) return null;
    busy = true;
    try {
      const prev = await anchor.latest();
      const from = prev ? prev.toRecord + 1 : 1;
      const to = log.tip().seq;
      if (to < from) return null;
      const entries = log.range(from, to);
      const providers = engine.providerStats().map((p) => ({ id: p.id, delivered: p.delivered, cancelled: p.cancelled, unpaid: p.unpaid, medianTtftMs: p.median_ttft_ms ?? 0 }));
      const res = await anchor.writeAnchor({
        fromRecord: from,
        toRecord: to,
        leaves: entries.map((e) => e.hash),
        logTipHash: entries.at(-1).hash,
        logPubkey: log.publicKeyHex,
        providers,
        wait: true,
      });
      const a = { seq: res.seq, txHash: res.txHash, root: res.root, fromRecord: from, toRecord: to, at: new Date().toISOString(), explorer: EXPLORER_TX + res.txHash, providers };
      done.push(a);
      lastError = null;
      events.emit("anchor", a);
      console.log(`anchor #${a.seq}: records ${from}..${to} -> ${a.explorer}`);
      return a;
    } catch (e) {
      lastError = e.message;
      console.error("anchor:", e.message);
      if (/capacity|insufficient|balance/i.test(e.message)) await ensureFunds().catch(() => {});
      return null;
    } finally {
      busy = false;
    }
  }

  async function list() {
    let history = [];
    try {
      history = (await anchor.history(20)).map((a) => ({ seq: a.seq, txHash: a.outPoint.txHash, index: a.outPoint.index, fromRecord: a.fromRecord, toRecord: a.toRecord, root: a.merkleRoot, explorer: EXPLORER_TX + a.outPoint.txHash, providers: a.providers }));
    } catch (e) {
      lastError = e.message;
      history = done.slice().reverse();
    }
    const info = await anchor.info().catch(() => null);
    return { anchors: history, address: info?.address ?? null, balance_ckb: info?.balance_ckb ?? null, every_ms: everyMs, last_error: lastError,
      funding_note: Number(info?.balance_ckb) >= 500 ? null : fundingNote };
  }

  await ensureFunds().catch((e) => (lastError = e.message));
  const timer = setInterval(anchorNow, everyMs);
  timer.unref();
  void db;
  return { anchorNow, list, events, close: () => (clearInterval(timer), anchor.close()) };
}
