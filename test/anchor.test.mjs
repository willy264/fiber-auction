// Merkle tree, anchor cell format and anchor verification. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { merkleRoot, merkleProof, verifyProof, EMPTY_ROOT } from "../src/anchor/merkle.mjs";
import { encodeAnchor, decodeAnchor, isAnchorData, HEADER_LEN } from "../src/anchor/format.mjs";
import { verifyAnchor, verifyAnchors } from "../src/anchor/verify.mjs";
import { makeLog, ZERO_HASH } from "../src/market/log.mjs";

const H = (s) => "0x" + createHash("sha256").update(String(s)).digest("hex");
const leaves = (n) => Array.from({ length: n }, (_, i) => H(i));
const TMP = ".data/test-anchor";

test("merkle: empty, single, known small trees", () => {
  assert.equal(merkleRoot([]), EMPTY_ROOT);
  const [a, b, c] = leaves(3);
  const lh = (x) => "0x" + createHash("sha256").update(Buffer.concat([Buffer.from([0]), Buffer.from(x.slice(2), "hex")])).digest("hex");
  const nh = (l, r) => "0x" + createHash("sha256").update(Buffer.concat([Buffer.from([1]), Buffer.from(l.slice(2), "hex"), Buffer.from(r.slice(2), "hex")])).digest("hex");
  assert.equal(merkleRoot([a]), lh(a)); // a single leaf is still domain-hashed
  assert.equal(merkleRoot([a, b]), nh(lh(a), lh(b)));
  assert.equal(merkleRoot([a, b, c]), nh(nh(lh(a), lh(b)), lh(c))); // lone node promoted
  assert.notEqual(merkleRoot([a, b, c]), merkleRoot([a, b, c, c])); // no duplicate-last ambiguity
  assert.notEqual(merkleRoot([a, b]), merkleRoot([b, a]));
  assert.throws(() => merkleRoot(["0x1234"]));
});

test("merkle: every proof verifies, tampered proofs fail", () => {
  for (const n of [1, 2, 3, 5, 7, 8, 13, 33]) {
    const ls = leaves(n), root = merkleRoot(ls);
    for (let i = 0; i < n; i++) {
      const p = merkleProof(ls, i);
      assert.ok(verifyProof(ls[i], p, root), `n=${n} i=${i}`);
      assert.ok(!verifyProof(H("x"), p, root));
      if (p.length) assert.ok(!verifyProof(ls[i], p.map((s, j) => (j === 0 ? { ...s, side: s.side === "L" ? "R" : "L" } : s)), root));
    }
  }
  assert.throws(() => merkleProof(leaves(3), 3));
});

const sample = {
  seq: 7, fromRecord: 101, toRecord: 250, merkleRoot: H("r"), logTipHash: H("t"), prevAnchorRoot: H("p"), logPubkey: H("k"),
  providers: [
    { id: "prov-a", delivered: 1200, cancelled: 3, unpaid: 0, medianTtftMs: 412 },
    { id: "llama-3.1-8b-q4k", delivered: 4294967295, cancelled: 0, unpaid: 2, medianTtftMs: 9 }, // exactly 16 bytes
  ],
};

test("format: round trip", () => {
  const buf = encodeAnchor(sample);
  assert.equal(buf.length, HEADER_LEN + 32 * 2);
  assert.ok(isAnchorData(buf) && isAnchorData("0x" + buf.toString("hex")));
  const d = decodeAnchor("0x" + buf.toString("hex"));
  assert.deepEqual(d, { ...sample, version: 1, recordCount: 150 });
  assert.deepEqual(decodeAnchor(encodeAnchor({ ...sample, providers: [] })).providers, []);
});

test("format: rejects bad input", () => {
  assert.throws(() => encodeAnchor({ ...sample, providers: [{ id: "x".repeat(17) }] }));
  assert.throws(() => encodeAnchor({ ...sample, merkleRoot: "0x12" }));
  const buf = encodeAnchor(sample);
  assert.throws(() => decodeAnchor(buf.subarray(0, buf.length - 1)));
  assert.throws(() => decodeAnchor(Buffer.concat([Buffer.from("XXXX"), buf.subarray(4)])));
  assert.ok(!isAnchorData("0x"));
});

/** A local log with n records, and anchors cut at the given record numbers. */
function setup(n, cuts) {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  const log = makeLog({ db: new DatabaseSync(":memory:"), keyPath: `${TMP}/log.key` });
  for (let i = 1; i <= n; i++) log.append(i % 3 ? "round" : "outcome", { round: i, bids: [{ agent: `a${i}`, price: BigInt(i * 10) }] }, 1_700_000_000_000 + i);
  const entries = log.range(1, n);
  const anchors = [];
  let from = 1;
  for (const to of cuts) {
    const range = entries.slice(from - 1, to);
    const prev = anchors.at(-1);
    anchors.push(decodeAnchor(encodeAnchor({
      seq: anchors.length + 1, fromRecord: from, toRecord: to, merkleRoot: merkleRoot(range.map((e) => e.hash)),
      logTipHash: range.at(-1).hash, prevAnchorRoot: prev ? prev.merkleRoot : ZERO_HASH, logPubkey: log.publicKeyHex,
      providers: [{ id: "p1", delivered: to, cancelled: 1, unpaid: 0, medianTtftMs: 300 }],
    })));
    from = to + 1;
  }
  return { log, entries, anchors };
}

test("verify: anchors over a real signed log pass", () => {
  const { log, entries, anchors } = setup(20, [7, 20]);
  const res = verifyAnchors(anchors, entries, log.publicKeyHex);
  assert.deepEqual(res.map((r) => r.errors), [[], []]);
  // a record's Merkle proof checks out against its anchor
  assert.ok(verifyProof(entries[9].hash, merkleProof(entries.slice(7, 20).map((e) => e.hash), 2), anchors[1].merkleRoot));
});

test("verify: tampering is caught", () => {
  const { log, entries, anchors } = setup(12, [5, 12]);
  const pk = log.publicKeyHex;
  const fail = (a, es, prev, re) => {
    const r = verifyAnchor(a, es, pk, prev);
    assert.ok(!r.ok && r.errors.some((e) => re.test(e)), r.errors.join("; "));
  };
  // edited record (hash no longer matches)
  const edited = entries.map((e) => (e.record.seq === 8 ? { ...e, record: { ...e.record, round: 999 } } : e));
  fail(anchors[1], edited, anchors[0], /hash mismatch/);
  // re-hashed but not re-signed
  const resigned = edited.map((e) => (e.record.seq === 8 ? { ...e, hash: H("forged") } : e));
  fail(anchors[1], resigned, anchors[0], /bad signature|merkle/);
  // dropped record
  fail(anchors[1], entries.filter((e) => e.record.seq !== 9), anchors[0], /of 8 records|gap/);
  // wrong root anchored
  fail({ ...anchors[1], merkleRoot: H("x") }, entries, anchors[0], /merkle root/);
  // broken anchor chain
  fail({ ...anchors[1], prevAnchorRoot: H("x") }, entries, anchors[0], /prev_anchor_root/);
  fail({ ...anchors[1], seq: 3 }, entries, anchors[0], /does not follow/);
  // a different log key
  assert.ok(!verifyAnchor(anchors[0], entries, "0x" + "ab".repeat(32)).ok);
  rmSync(TMP, { recursive: true, force: true });
});
