#!/usr/bin/env node
// Verify the market's round log against its CKB testnet anchors. Anchor data is always read from the chain.
//
//   node scripts/verify-anchors.mjs [--market http://127.0.0.1:8400] [--log log.json]
//                                   [--tx <latest anchor tx> | --address <ckt1...> | --state .data/anchor/state.json] [--n 50]
//
// Log source: --log file ({ entries:[{record,hash,sig}], publicKeyHex }, the shape of GET /v1/log) or the market's
//   GET /v1/log?from=&to= per anchor range.
// Where to start walking the anchor chain (newest first): --tx, --address (finds the live FAA1 cell under that lock),
//   --state (a local anchor state file), else the newest txHash from the market's GET /v1/anchors.
import { readFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { ccc } from "@ckb-ccc/core";
import { openTestnet, walkAnchors, findLiveAnchor, loadAnchorType, EXPLORER_TX } from "../src/anchor/anchor.mjs";
import { verifyAnchors } from "../src/anchor/verify.mjs";

const { values: o } = parseArgs({
  options: {
    market: { type: "string", default: "http://127.0.0.1:8400" },
    log: { type: "string" },
    tx: { type: "string" },
    address: { type: "string" },
    state: { type: "string" },
    n: { type: "string", default: "50" },
  },
});
const getJson = async (path) => {
  const r = await fetch(new URL(path, o.market));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
};

const { client, dispose } = openTestnet();
let failed = 0;
try {
  // 1. Find the newest anchor on chain and walk back.
  let start;
  if (o.tx) start = { txHash: o.tx, index: 0 };
  else if (o.address) start = (await findLiveAnchor(client, (await ccc.Address.fromString(o.address, client)).script))?.outPoint;
  else if (o.state || (o.log && existsSync(".data/anchor/state.json"))) start = JSON.parse(readFileSync(o.state ?? ".data/anchor/state.json", "utf8")).outPoint;
  else {
    const res = await getJson("/v1/anchors");
    const list = Array.isArray(res) ? res : res.anchors ?? [];
    const newest = list.reduce((m, a) => (!m || (a.seq ?? 0) > (m.seq ?? 0) ? a : m), null);
    if (newest) start = { txHash: newest.txHash ?? newest.tx_hash, index: newest.index ?? 0 };
  }
  if (!start) throw new Error("no anchor to start from");
  const anchors = await walkAnchors(client, start, Number(o.n));
  if (!anchors.length) throw new Error(`no FAA1 anchor cell at ${start.txHash}:${start.index}`);

  // 2. Get the log entries for the anchored ranges.
  let entries, publicKeyHex;
  if (o.log) ({ entries, publicKeyHex } = JSON.parse(readFileSync(o.log, "utf8")));
  else {
    entries = [];
    for (const a of anchors) {
      const res = await getJson(`/v1/log?from=${a.fromRecord}&to=${a.toRecord}`);
      entries.push(...res.entries);
      publicKeyHex = res.publicKeyHex;
    }
  }

  // 3. Check each anchor and its link to the one before.
  for (const r of verifyAnchors(anchors, entries, publicKeyHex)) {
    const a = r.anchor;
    if (!r.ok) failed++;
    console.log(`${r.ok ? "PASS" : "FAIL"}  anchor #${a.seq}  records ${a.fromRecord}..${a.toRecord}  root ${a.merkleRoot}`);
    console.log(`      ${EXPLORER_TX}${a.outPoint.txHash}`);
    for (const p of a.providers) console.log(`      provider ${p.id}: delivered ${p.delivered}, cancelled ${p.cancelled}, unpaid ${p.unpaid}, median TTFT ${p.medianTtftMs} ms`);
    for (const e of r.errors) console.log(`      - ${e}`);
  }
  // 4. Is the chain enforced on-chain? Every anchor must carry the deployed type script (config/anchor-type.json,
  // contracts/anchor-type) with one Type ID; then CKB itself rejects forks, gaps, rewrites and deletion.
  const T = loadAnchorType();
  const typed = T && anchors.every((a) => a.type?.codeHash === T.codeHash && a.type?.hashType === T.hashType && a.type?.args === anchors[0].type.args);
  console.log(typed
    ? `on-chain rules: ENFORCED by type script ${T.codeHash.slice(0, 18)}… (Type ID ${anchors[0].type.args.slice(0, 18)}…): no fork, gap, rewrite or deletion is possible`
    : "on-chain rules: not enforced (untyped anchors): this chain is only as append-only as the market's key holder");
  const oldest = anchors[anchors.length - 1];
  if (oldest.seq > 1) console.log(`(walked ${anchors.length} anchors; older ones before #${oldest.seq} not checked, raise --n)`);
  console.log(failed ? `${failed} of ${anchors.length} anchors FAILED` : `all ${anchors.length} anchors PASS`);
} catch (err) {
  console.error("verify-anchors:", err.message, err.cause?.message ?? "");
  failed = 1;
} finally {
  await dispose();
}
process.exit(failed ? 1 : 0);
