#!/usr/bin/env node
// Live CKB testnet demo of the anchor chain: builds a small signed local log, writes two chained anchors,
// and saves the log as .data/anchor/demo-log.json for scripts/verify-anchors.mjs --log.
//   node scripts/anchor-demo.mjs info     address and spendable balance of the anchor key
//   node scripts/anchor-demo.mjs run      write two anchors (waits for each to commit)
//   node scripts/anchor-demo.mjs history  walk the anchor chain
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, mkdirSync } from "node:fs";
import { makeLog } from "../src/market/log.mjs";
import { makeAnchor, EXPLORER_TX } from "../src/anchor/anchor.mjs";

const cmd = process.argv[2] ?? "info";
const anchor = makeAnchor({ keyFile: ".data/anchor/ckb.key", stateFile: ".data/anchor/state.json" });
try {
  if (cmd === "info") console.log(await anchor.info());
  if (cmd === "history") for (const a of await anchor.history(20)) console.log(`#${a.seq} ${a.fromRecord}..${a.toRecord} root ${a.merkleRoot} ${EXPLORER_TX}${a.outPoint.txHash}`);
  if (cmd === "run") {
    mkdirSync(".data/anchor", { recursive: true });
    const db = new DatabaseSync(".data/anchor/demo-log.db");
    const log = makeLog({ db, keyPath: ".data/anchor/demo-log.key" });
    const prev = await anchor.latest();
    let from = prev ? prev.toRecord + 1 : 1;
    if (log.tip().seq >= from) throw new Error("demo log already past the last anchor; delete .data/anchor/demo-log.* and state");
    for (const batch of [6, 5]) {
      while (log.tip().seq < from + batch - 1) {
        const n = log.tip().seq + 1;
        log.append(n % 3 ? "round" : "outcome", n % 3 ? { round: n, k: 2, price: 1000 + n, bids: [{ agent: `ag${n % 4}`, bid: 1200 + n }] } : { round: n - 1, provider: "prov-a", delivered: true, ttft_ms: 300 + n });
      }
      const entries = log.range(from, log.tip().seq);
      const to = entries.at(-1).record.seq;
      const res = await anchor.writeAnchor({
        fromRecord: from, toRecord: to, leaves: entries.map((e) => e.hash), logTipHash: entries.at(-1).hash, logPubkey: log.publicKeyHex,
        providers: [{ id: "prov-a", delivered: Math.floor(to / 3), cancelled: 0, unpaid: 0, medianTtftMs: 305 }, { id: "prov-b", delivered: 1, cancelled: 1, unpaid: 0, medianTtftMs: 820 }],
        wait: true,
      });
      console.log(`anchor #${res.seq} records ${from}..${to} root ${res.root}\n  ${EXPLORER_TX}${res.txHash}`);
      from = to + 1;
    }
    writeFileSync(".data/anchor/demo-log.json", JSON.stringify({ entries: log.range(1, log.tip().seq), publicKeyHex: log.publicKeyHex }, null, 1));
    console.log("log saved to .data/anchor/demo-log.json");
  }
} finally {
  await anchor.close();
}
