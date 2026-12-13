// The public round log: an append-only, hash-chained, signed list of records.
// Every round's bids, the clearing price, the winners, and every request's outcome go here. Anyone can download it,
// recompute each hash, check the chain and the market's signature, and check ranges against the CKB anchors.
//
// record   = { seq, at, type, prev, ...payload }        (prev = hash of record seq-1, or 32 zero bytes)
// hash     = sha256(canonical(record))                   hex, 0x-prefixed
// sig      = ed25519(market log key, hash bytes)         hex
import { createHash, generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const ZERO_HASH = "0x" + "00".repeat(32);

/** Deterministic JSON: sorted keys, bigint as decimal string, no whitespace. */
export function canonical(value) {
  if (value === null || typeof value !== "object") {
    if (typeof value === "bigint") return JSON.stringify(value.toString());
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export const sha256Hex = (data) => "0x" + createHash("sha256").update(data).digest("hex");
export const recordHash = (record) => sha256Hex(canonical(record));

export function loadOrCreateKey(path) {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  }
  const privateKey = createPrivateKey(readFileSync(path));
  const publicKey = createPublicKey(privateKey);
  const publicKeyHex = "0x" + publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex");
  return { privateKey, publicKey, publicKeyHex };
}

export function signHash(privateKey, hash) {
  return "0x" + sign(null, Buffer.from(hash.slice(2), "hex"), privateKey).toString("hex");
}

export function publicKeyFromHex(hex) {
  // Wrap a raw 32-byte ed25519 key in its SPKI DER prefix.
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(hex.replace(/^0x/, ""), "hex")]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

/** Check a list of {record, hash, sig} entries: hashes, chain links and signatures. Returns { ok, errors[] }. */
export function verifyLog(entries, publicKeyHex) {
  const pub = publicKeyFromHex(publicKeyHex);
  const errors = [];
  let prev = null;
  for (const e of entries) {
    const h = recordHash(e.record);
    if (h !== e.hash) errors.push(`seq ${e.record.seq}: hash mismatch`);
    if (prev && e.record.prev !== prev.hash) errors.push(`seq ${e.record.seq}: chain broken`);
    if (prev && e.record.seq !== prev.record.seq + 1) errors.push(`seq ${e.record.seq}: gap after ${prev.record.seq}`);
    if (!verify(null, Buffer.from(e.hash.slice(2), "hex"), pub, Buffer.from(e.sig.slice(2), "hex"))) errors.push(`seq ${e.record.seq}: bad signature`);
    prev = e;
  }
  return { ok: errors.length === 0, errors };
}

/**
 * The market's log writer. Storage is a SQLite table (db from node:sqlite).
 * @param {{ db: import('node:sqlite').DatabaseSync, keyPath: string }} opts
 */
export function makeLog({ db, keyPath }) {
  db.exec(`CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, type TEXT NOT NULL, hash TEXT NOT NULL, sig TEXT NOT NULL, json TEXT NOT NULL)`);
  const key = loadOrCreateKey(keyPath);
  const insert = db.prepare("INSERT INTO log (seq, at, type, hash, sig, json) VALUES (?, ?, ?, ?, ?, ?)");
  const last = () => db.prepare("SELECT seq, hash FROM log ORDER BY seq DESC LIMIT 1").get();
  const listeners = new Set();

  function append(type, payload, at = Date.now()) {
    const tip = last();
    const record = { ...payload, seq: tip ? tip.seq + 1 : 1, at, type, prev: tip ? tip.hash : ZERO_HASH };
    const hash = recordHash(record);
    const sig = signHash(key.privateKey, hash);
    insert.run(record.seq, at, type, hash, sig, canonical(record));
    const entry = { record, hash, sig };
    for (const fn of listeners) fn(entry);
    return entry;
  }

  function range(fromSeq, toSeq) {
    return db
      .prepare("SELECT hash, sig, json FROM log WHERE seq >= ? AND seq <= ? ORDER BY seq")
      .all(fromSeq, toSeq)
      .map((r) => ({ record: JSON.parse(r.json), hash: r.hash, sig: r.sig }));
  }

  return {
    append,
    range,
    tip: () => last() ?? { seq: 0, hash: ZERO_HASH },
    publicKeyHex: key.publicKeyHex,
    onAppend: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
  };
}
