// Check anchors against the log. Pure functions (no network) so they can be tested and reused.
import { verifyLog } from "../market/log.mjs";
import { merkleRoot, EMPTY_ROOT } from "./merkle.mjs";

/**
 * Check one decoded anchor against the log entries for its range (and against the anchor before it, if given).
 * @param {object} anchor  decodeAnchor() output
 * @param {{record, hash, sig}[]} entries  log entries; those in anchor's range are used
 * @param {string} publicKeyHex  the log's ed25519 key as published by the market
 * @param {object} [prev]  the anchor with seq - 1
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function verifyAnchor(anchor, entries, publicKeyHex, prev) {
  const errors = [];
  const range = entries.filter((e) => e.record.seq >= anchor.fromRecord && e.record.seq <= anchor.toRecord).sort((a, b) => a.record.seq - b.record.seq);
  const want = anchor.toRecord - anchor.fromRecord + 1;
  if (anchor.recordCount !== want) errors.push(`record_count ${anchor.recordCount} != range size ${want}`);
  if (range.length !== want) errors.push(`log has ${range.length} of ${want} records in ${anchor.fromRecord}..${anchor.toRecord}`);
  if (publicKeyHex.toLowerCase() !== anchor.logPubkey) errors.push("log public key differs from the anchored key");
  const log = verifyLog(range, anchor.logPubkey); // checks hashes, chain links, seq gaps, signatures
  errors.push(...log.errors);
  if (range.length && range[0].record.seq !== anchor.fromRecord) errors.push(`range starts at ${range[0].record.seq}`);
  if (merkleRoot(range.map((e) => e.hash)) !== anchor.merkleRoot) errors.push("merkle root mismatch");
  if (range.length && range[range.length - 1].hash !== anchor.logTipHash) errors.push("log tip hash mismatch");
  if (prev) {
    if (anchor.seq !== prev.seq + 1) errors.push(`seq ${anchor.seq} does not follow ${prev.seq}`);
    if (anchor.prevAnchorRoot !== prev.merkleRoot) errors.push("prev_anchor_root does not match the previous anchor");
    if (anchor.fromRecord !== prev.toRecord + 1) errors.push(`gap: previous anchor ended at ${prev.toRecord}`);
    // the first record of this range must chain onto the last record of the previous range
    if (range.length && range[0].record.prev !== prev.logTipHash) errors.push("first record does not chain onto the previous anchor's tip");
  } else if (anchor.seq === 1 && anchor.prevAnchorRoot !== EMPTY_ROOT) errors.push("first anchor must have zero prev_anchor_root");
  return { ok: errors.length === 0, errors };
}

/** Check a list of anchors (any order) as a chain. Returns [{ anchor, ok, errors }] oldest first. */
export function verifyAnchors(anchors, entries, publicKeyHex) {
  const sorted = [...anchors].sort((a, b) => a.seq - b.seq);
  return sorted.map((a, i) => {
    const r = verifyAnchor(a, entries, publicKeyHex, i > 0 ? sorted[i - 1] : undefined);
    return { anchor: a, ...r };
  });
}
