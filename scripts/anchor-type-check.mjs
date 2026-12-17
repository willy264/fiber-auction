// Live check of the anchor type script on CKB testnet (build plan M7b), on a throwaway chain with its own key.
//
//   node scripts/anchor-type-check.mjs
//
// 1. a genesis anchor and an append are accepted by CKB;
// 2. four attacks are rejected by CKB itself, each with the type script's own error code:
//    skip a seq (7), lower a provider's stats (11), destroy the chain (13), fork it with a fake genesis (15).
// Results: spike/results/anchor-type-<timestamp>.json
import { ccc } from "@ckb-ccc/core";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, ROOT } from "../src/common/config.mjs";
import { makeAnchor, loadAnchorType, EXPLORER_TX } from "../src/anchor/anchor.mjs";
import { encodeAnchor } from "../src/anchor/format.mjs";
import { merkleRoot } from "../src/anchor/merkle.mjs";

const T = loadAnchorType();
if (!T) throw new Error("deploy first: node scripts/deploy-anchor-type.mjs");
const dir = join(DATA, "anchor-typecheck");
rmSync(join(dir, "state.json"), { force: true }); // a fresh chain each run (the key, and its funds, are kept)
mkdirSync(dir, { recursive: true });
const anchor = makeAnchor({ keyFile: join(dir, "ckb.key"), stateFile: join(dir, "state.json"), anchorType: T });
const { client } = anchor;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const leaf = (i) => "0x" + createHash("sha256").update(`record ${i}`).digest("hex");
const leaves = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => leaf(a + i));
const logPubkey = "0x" + "ab".repeat(32);
const results = { codeHash: T.codeHash, steps: [] };
const step = (name, ok, extra = {}) => { results.steps.push({ name, ok, ...extra }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra.detail ? "  " + extra.detail : ""}`); };

try {
  const { address } = await anchor.info();
  const signer = new ccc.SignerCkbPrivateKey(client, readFileSync(join(dir, "ckb.key"), "utf8").trim());
  if ((await signer.getBalance()) < 2000n * 100_000_000n) {
    await fetch("https://faucet-api.nervos.org/claim_events", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }) });
    for (let i = 0; i < 36 && (await signer.getBalance()) < 2000n * 100_000_000n; i++) await sleep(10_000);
  }
  console.log(`test key ${address}: ${(await anchor.info()).balance_ckb} CKB`);

  // 1. Accepted: genesis (records 1-3) and an append (4-6).
  const provs1 = [{ id: "provA", delivered: 5, cancelled: 1, unpaid: 0, medianTtftMs: 120 }];
  const g = await anchor.writeAnchor({ fromRecord: 1, toRecord: 3, leaves: leaves(1, 3), logTipHash: leaf(3), logPubkey, providers: provs1, wait: true });
  step("genesis anchor accepted", true, { tx: EXPLORER_TX + g.txHash });
  const provs2 = [{ id: "provA", delivered: 9, cancelled: 1, unpaid: 0, medianTtftMs: 110 }];
  const a2 = await anchor.writeAnchor({ fromRecord: 4, toRecord: 6, leaves: leaves(4, 6), logTipHash: leaf(6), logPubkey, providers: provs2, wait: true });
  step("append anchor accepted", true, { tx: EXPLORER_TX + a2.txHash });

  const live = await anchor.latest();
  if (!live || live.seq !== 2) throw new Error("live anchor not found by its type script");
  step("live anchor found by its Type ID", true, { detail: `seq ${live.seq}, args ${live.type.args.slice(0, 18)}…` });
  const lock = live.lock;

  // 2. Rejected by CKB. Each attack is a transaction the market's own key signs; only the type script stops it.
  async function attack(name, wantCode, build) {
    const tx = await build();
    await tx.completeInputsByCapacity(signer);
    await tx.completeFeeBy(signer, 1000);
    try {
      const h = await signer.sendTransaction(tx);
      step(name, false, { detail: `ACCEPTED (bad): ${h}` });
    } catch (e) {
      const code = Number((String(e.message ?? e).match(/error code (-?\d+)/) ?? [])[1]);
      step(name, code === wantCode, { detail: `rejected, exit code ${code} (want ${wantCode})`, error: String(e.message ?? e).slice(0, 300) });
    }
  }
  const next = (over) => encodeAnchor({ seq: 3, fromRecord: 7, toRecord: 9, merkleRoot: merkleRoot(leaves(7, 9)), logTipHash: leaf(9), prevAnchorRoot: live.merkleRoot, logPubkey, providers: provs2, ...over });
  const spendLive = (data, withType = true) => ccc.Transaction.from({
    inputs: [{ previousOutput: live.outPoint }],
    outputs: [withType ? { lock, type: live.type } : { lock }],
    outputsData: [ccc.hexFrom(data)],
    cellDeps: [T.cellDep],
  });
  await attack("skip a seq (3 -> 4)", 7, async () => spendLive(next({ seq: 4 })));
  await attack("lower a provider's delivered count", 11, async () => spendLive(next({ providers: [{ ...provs2[0], delivered: 2 }] })));
  await attack("destroy the chain", 13, async () => spendLive(Buffer.alloc(0), false));
  await attack("fork: a second genesis with the same type args", 15, async () => ccc.Transaction.from({
    outputs: [{ lock, type: live.type }],
    outputsData: [ccc.hexFrom(encodeAnchor({ seq: 1, fromRecord: 1, toRecord: 1, merkleRoot: merkleRoot([leaf(1)]), logTipHash: leaf(1), prevAnchorRoot: "0x" + "00".repeat(32), logPubkey, providers: [] }))],
    cellDeps: [T.cellDep],
  }));
} catch (e) {
  step("unexpected error", false, { detail: e.message });
} finally {
  anchor.close();
  results.pass = results.steps.length >= 7 && results.steps.every((s) => s.ok);
  mkdirSync(join(ROOT, "spike", "results"), { recursive: true });
  const f = join(ROOT, "spike", "results", `anchor-type-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(f, JSON.stringify(results, null, 2));
  console.log(`${results.pass ? "ALL PASS" : "NOT ALL PASS"} -> ${f}`);
}
