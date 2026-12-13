// Binary SHA-256 Merkle tree over 32-byte leaf hashes (the log's record hashes).
//
// leaf node  = sha256(0x00 || leaf)          domain separation: a leaf can never pass as an inner node
// inner node = sha256(0x01 || left || right)
// odd count  = the last node of a level is PROMOTED unchanged to the next level (RFC 6962 style, no
//              duplication, so no two different leaf lists share a root - the duplicate-last-node ambiguity
//              of Bitcoin's tree does not arise).
// empty list = root is 32 zero bytes (an anchor never covers zero records, so this is only a sentinel).
// proof      = [{ side: "L" | "R", hash }] from the leaf level up; side says where the sibling sits.
import { createHash } from "node:crypto";

export const EMPTY_ROOT = "0x" + "00".repeat(32);

const bytes = (hex) => {
  const b = Buffer.from(hex.replace(/^0x/, ""), "hex");
  if (b.length !== 32) throw new Error(`merkle: expected 32-byte hash, got ${b.length} bytes`);
  return b;
};
const hex = (b) => "0x" + b.toString("hex");
const h = (...parts) => createHash("sha256").update(Buffer.concat(parts)).digest();
const LEAF = Buffer.from([0]), NODE = Buffer.from([1]);
const hashLeaf = (b) => h(LEAF, b);
const hashNode = (l, r) => h(NODE, l, r);

function nextLevel(level) {
  const out = [];
  for (let i = 0; i < level.length; i += 2) out.push(i + 1 < level.length ? hashNode(level[i], level[i + 1]) : level[i]);
  return out;
}

export function merkleRoot(leavesHex) {
  if (leavesHex.length === 0) return EMPTY_ROOT;
  let level = leavesHex.map((l) => hashLeaf(bytes(l)));
  while (level.length > 1) level = nextLevel(level);
  return hex(level[0]);
}

export function merkleProof(leavesHex, index) {
  if (!(index >= 0 && index < leavesHex.length)) throw new Error("merkle: index out of range");
  const proof = [];
  let level = leavesHex.map((l) => hashLeaf(bytes(l)));
  for (let i = index; level.length > 1; i >>= 1) {
    const sib = i ^ 1;
    if (sib < level.length) proof.push({ side: sib < i ? "L" : "R", hash: hex(level[sib]) }); // lone node: promoted, no step
    level = nextLevel(level);
  }
  return proof;
}

export function verifyProof(leafHex, proof, rootHex) {
  let acc = hashLeaf(bytes(leafHex));
  for (const { side, hash } of proof) acc = side === "L" ? hashNode(bytes(hash), acc) : hashNode(acc, bytes(hash));
  return hex(acc) === rootHex.toLowerCase();
}
