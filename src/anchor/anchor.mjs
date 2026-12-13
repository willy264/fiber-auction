// CKB L1 anchor writer (PRD 4.5). Each anchor is a cell whose data is an FAA1 record (format.mjs).
// Anchors form a CELL CHAIN: anchor N's tx spends anchor N-1's cell as input 0 and creates anchor N as output 0.
// So the one live FAA1 cell under the market's lock is always the latest anchor, and the history is walked by
// following input 0 back. Capacity is recycled; each anchor costs only the tx fee.
// CKB testnet only (ClientPublicTestnet).
import { ccc } from "@ckb-ccc/core";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { encodeAnchor, decodeAnchor, isAnchorData, MAGIC_HEX } from "./format.mjs";
import { merkleRoot, EMPTY_ROOT } from "./merkle.mjs";

export const EXPLORER_TX = "https://testnet.explorer.nervos.org/transaction/";

/** The public testnet client. CCC 1.25 opens a WebSocket by default: call dispose() or the process won't exit. */
export function openTestnet() {
  const owner = ccc.ClientPublicTestnet.open();
  return { client: owner.value, dispose: () => owner.dispose() };
}

const outPointKey = (op) => ({ txHash: op.txHash, index: Number(op.index) });

/** Fetch and decode the anchor in a (possibly spent) cell, or null if it is not an FAA1 cell. */
export async function readAnchorCell(client, outPoint) {
  const cell = await client.getCell(outPoint);
  if (!cell || !isAnchorData(cell.outputData)) return null;
  return { ...decodeAnchor(cell.outputData), outPoint: outPointKey(cell.outPoint), lock: cell.cellOutput.lock, capacity: cell.cellOutput.capacity };
}

/** Find the live anchor under a lock (the highest seq if, unexpectedly, there are several). */
export async function findLiveAnchor(client, lock) {
  let best = null;
  const key = { script: lock, scriptType: "lock", scriptSearchMode: "exact", filter: { outputData: MAGIC_HEX, outputDataSearchMode: "prefix" }, withData: true };
  for await (const cell of client.findCells(key)) {
    if (!isAnchorData(cell.outputData)) continue;
    const a = decodeAnchor(cell.outputData);
    if (!best || a.seq > best.seq) best = { ...a, outPoint: outPointKey(cell.outPoint), lock: cell.cellOutput.lock, capacity: cell.cellOutput.capacity };
  }
  return best;
}

/** Walk back from an anchor cell: [latest, latest-1, ...], at most n entries. */
export async function walkAnchors(client, outPoint, n = Infinity) {
  const out = [];
  let cur = await readAnchorCell(client, outPoint);
  while (cur && out.length < n) {
    out.push(cur);
    if (cur.seq <= 1) break;
    const tx = (await client.getTransaction(cur.outPoint.txHash))?.transaction;
    const prevOp = tx?.inputs[0]?.previousOutput;
    cur = prevOp ? await readAnchorCell(client, prevOp) : null;
  }
  return out;
}

function loadOrCreateCkbKey(path) {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "0x" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
    try { chmodSync(path, 0o600); } catch {} // no-op on Windows
  }
  return readFileSync(path, "utf8").trim();
}

/**
 * @param {{ keyFile?: string, stateFile?: string }} opts
 */
export function makeAnchor({ keyFile = ".data/anchor/ckb.key", stateFile = ".data/anchor/state.json" } = {}) {
  const { client, dispose } = openTestnet();
  const signer = new ccc.SignerCkbPrivateKey(client, loadOrCreateCkbKey(keyFile));
  const lockP = signer.getRecommendedAddressObj().then((a) => a.script);

  const readState = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null);
  const writeState = (s) => (mkdirSync(dirname(stateFile), { recursive: true }), writeFileSync(stateFile, JSON.stringify(s, null, 2)));

  /** The live anchor: from the state file if that cell is still live, else by searching our cells. */
  async function latest() {
    const st = readState();
    if (st?.outPoint) {
      const live = await client.getCellLive(st.outPoint, true, true);
      if (live && isAnchorData(live.outputData)) return { ...decodeAnchor(live.outputData), outPoint: st.outPoint, lock: live.cellOutput.lock, capacity: live.cellOutput.capacity };
    }
    return findLiveAnchor(client, await lockP);
  }

  async function info() {
    const address = await signer.getRecommendedAddress();
    return { address, balance_ckb: ccc.fixedPointToString(await signer.getBalance()) }; // spendable (empty-data) cells only
  }

  /**
   * Write the next anchor. fromRecord must follow the previous anchor's toRecord.
   * providers: [{ id, delivered, cancelled, unpaid, medianTtftMs }] (cumulative).
   * @returns {Promise<{ txHash: string, seq: number, root: string }>}
   */
  async function writeAnchor({ fromRecord, toRecord, leaves, logTipHash, logPubkey, providers = [], wait = false }) {
    if (leaves.length !== toRecord - fromRecord + 1 || leaves.length === 0) throw new Error("anchor: leaves must cover fromRecord..toRecord");
    if (leaves[leaves.length - 1] !== logTipHash) throw new Error("anchor: logTipHash must be the hash of toRecord");
    const prev = await latest();
    if (prev && fromRecord !== prev.toRecord + 1) throw new Error(`anchor: fromRecord ${fromRecord} must be ${prev.toRecord + 1}`);
    const seq = prev ? prev.seq + 1 : 1;
    const root = merkleRoot(leaves);
    const data = encodeAnchor({ seq, fromRecord, toRecord, merkleRoot: root, logTipHash, prevAnchorRoot: prev ? prev.merkleRoot : EMPTY_ROOT, logPubkey, providers });

    const lock = await lockP;
    const tx = ccc.Transaction.from({
      inputs: prev ? [{ previousOutput: prev.outPoint }] : [],
      outputs: [{ lock }], // capacity left out: CCC fills in the occupied capacity (61 + data bytes)
      outputsData: [ccc.hexFrom(data)],
    });
    await tx.completeInputsByCapacity(signer); // only collects empty-data cells, so never another anchor
    await tx.completeFeeBy(signer, 1000);
    const txHash = await signer.sendTransaction(tx);
    writeState({ outPoint: { txHash, index: 0 }, seq, root, toRecord, at: new Date().toISOString() });
    if (wait) await client.waitTransaction(txHash, 0, 180_000);
    return { txHash, seq, root };
  }

  async function history(n = 10) {
    const live = await latest();
    return live ? walkAnchors(client, live.outPoint, n) : [];
  }

  return { info, writeAnchor, latest, history, lock: () => lockP, client, close: dispose };
}
