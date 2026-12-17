// Deploy the anchor type script (contracts/anchor-type, build plan M7b) to CKB testnet, once.
//
//   node scripts/deploy-anchor-type.mjs
//
// The binary goes into a cell owned by a separate deploy key (.data/deploy/ckb.key; funded from the testnet faucet),
// so this never races the market's anchor wallet. Scripts reference it by data hash (hash_type "data2"): the script's
// identity is the exact binary, so it does not depend on who holds the code cell (anyone can redeploy the same bytes).
// Writes config/anchor-type.json (committed): code hash, cell dep, binary SHA-256.
import { ccc } from "@ckb-ccc/core";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, DATA } from "../src/common/config.mjs";
import { openTestnet, EXPLORER_TX } from "../src/anchor/anchor.mjs";

const BIN = join(ROOT, "contracts", "anchor-type", "build", "faa-anchor-type");
const OUT = join(ROOT, "config", "anchor-type.json");
const KEY = join(DATA, "deploy", "ckb.key");
const FAUCET = "https://faucet-api.nervos.org/claim_events";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const binary = readFileSync(BIN);
const codeHash = ccc.hashCkb(binary);
if (existsSync(OUT)) {
  const cur = JSON.parse(readFileSync(OUT, "utf8"));
  if (cur.codeHash === codeHash) { console.log(`already deployed: ${cur.cellDep.outPoint.txHash}`); process.exit(0); }
}
if (!existsSync(KEY)) { mkdirSync(join(DATA, "deploy"), { recursive: true }); writeFileSync(KEY, "0x" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 }); }

const { client, dispose } = openTestnet();
try {
  const signer = new ccc.SignerCkbPrivateKey(client, readFileSync(KEY, "utf8").trim());
  const address = await signer.getRecommendedAddress();
  const lock = (await signer.getRecommendedAddressObj()).script;
  const need = BigInt(binary.length + 61 + 100) * 100_000_000n; // occupied capacity + fees
  let balance = await signer.getBalance();
  console.log(`deployer ${address}: ${ccc.fixedPointToString(balance)} CKB; binary ${binary.length} bytes, code hash ${codeHash}`);
  if (balance < need) {
    for (let claim = 0; balance < need; claim++) {
      if (claim > 1) throw new Error("faucet did not fund the deployer; fund it by hand");
      const r = await fetch(FAUCET, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }) });
      console.log(`faucet claim: HTTP ${r.status}`);
      for (let i = 0; i < 36 && balance < need; i++) { await sleep(10_000); balance = await signer.getBalance(); }
      console.log(`balance now ${ccc.fixedPointToString(balance)} CKB`);
    }
  }
  const tx = ccc.Transaction.from({ outputs: [{ lock }], outputsData: [ccc.hexFrom(binary)] });
  await tx.completeInputsByCapacity(signer);
  await tx.completeFeeBy(signer, 1000);
  const txHash = await signer.sendTransaction(tx);
  console.log(`sent ${txHash}; waiting for commit…`);
  await client.waitTransaction(txHash, 0, 300_000);
  const out = {
    note: "FAA1 anchor-chain type script (contracts/anchor-type). Referenced by data hash.",
    codeHash,
    hashType: "data2",
    cellDep: { outPoint: { txHash, index: 0 }, depType: "code" },
    binary: "contracts/anchor-type/build/faa-anchor-type",
    binarySha256: createHash("sha256").update(binary).digest("hex"),
    binaryBytes: binary.length,
    network: "ckb-testnet",
    explorer: EXPLORER_TX + txHash,
    deployedAt: new Date().toISOString(),
  };
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`deployed -> ${OUT}\n${out.explorer}`);
} finally {
  dispose();
}
