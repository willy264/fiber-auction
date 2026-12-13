// Anchor cell data layout (all integers little-endian):
//
//   off  size  field
//     0     4  magic "FAA1"
//     4     1  version (1)
//     5     8  seq u64               anchor number, 1, 2, 3 ... (+1 per anchor)
//    13     8  from_record u64       first log seq covered
//    21     8  to_record u64         last log seq covered (inclusive)
//    29     4  record_count u32      = to - from + 1
//    33    32  merkle_root           over the record hashes from..to (see merkle.mjs)
//    65    32  log_tip_hash          hash of record to_record
//    97    32  prev_anchor_root      merkle_root of anchor seq-1 (zeros for seq 1)
//   129    32  market_log_pubkey     raw ed25519 key that signs the log
//   161     1  provider_count u8
//   162  32*n  providers[]: id 16 (utf8, zero-padded) | delivered u32 | cancelled u32 | unpaid u32 | median_ttft_ms u32
//
// Size = 162 + 32n bytes. Provider stats are cumulative totals as of to_record.
// Occupied capacity of the cell (secp256k1 lock, no type) = 8 capacity + 53 lock + data
//   = 61 + 162 + 32n CKB  -> 223 CKB with no providers, 319 CKB with 3. The capacity is recycled
//   from anchor to anchor (cell chain), so each anchor only costs the tx fee (~0.0000x CKB).
export const MAGIC = "FAA1";
export const MAGIC_HEX = "0x" + Buffer.from(MAGIC).toString("hex");
export const VERSION = 1;
export const HEADER_LEN = 162;
export const PROVIDER_LEN = 32;
const ID_LEN = 16;

const h32 = (hex, name) => {
  const b = Buffer.from(String(hex ?? "").replace(/^0x/, ""), "hex");
  if (b.length !== 32) throw new Error(`anchor format: ${name} must be 32 bytes`);
  return b;
};
const toHex = (b) => "0x" + Buffer.from(b).toString("hex");

/** @returns {Buffer} */
export function encodeAnchor(a) {
  const providers = a.providers ?? [];
  if (providers.length > 255) throw new Error("anchor format: too many providers");
  const buf = Buffer.alloc(HEADER_LEN + PROVIDER_LEN * providers.length);
  buf.write(MAGIC, 0, "latin1");
  buf.writeUInt8(a.version ?? VERSION, 4);
  buf.writeBigUInt64LE(BigInt(a.seq), 5);
  buf.writeBigUInt64LE(BigInt(a.fromRecord), 13);
  buf.writeBigUInt64LE(BigInt(a.toRecord), 21);
  buf.writeUInt32LE(a.recordCount ?? a.toRecord - a.fromRecord + 1, 29);
  h32(a.merkleRoot, "merkleRoot").copy(buf, 33);
  h32(a.logTipHash, "logTipHash").copy(buf, 65);
  h32(a.prevAnchorRoot, "prevAnchorRoot").copy(buf, 97);
  h32(a.logPubkey, "logPubkey").copy(buf, 129);
  buf.writeUInt8(providers.length, 161);
  providers.forEach((p, i) => {
    const o = HEADER_LEN + i * PROVIDER_LEN;
    const id = Buffer.from(p.id, "utf8");
    if (id.length > ID_LEN) throw new Error(`anchor format: provider id "${p.id}" longer than ${ID_LEN} bytes`);
    id.copy(buf, o);
    buf.writeUInt32LE(p.delivered ?? 0, o + 16);
    buf.writeUInt32LE(p.cancelled ?? 0, o + 20);
    buf.writeUInt32LE(p.unpaid ?? 0, o + 24);
    buf.writeUInt32LE(p.medianTtftMs ?? 0, o + 28);
  });
  return buf;
}

export const isAnchorData = (data) => {
  const b = typeof data === "string" ? Buffer.from(data.replace(/^0x/, ""), "hex") : Buffer.from(data);
  return b.length >= HEADER_LEN && b.toString("latin1", 0, 4) === MAGIC;
};

/** Accepts a Buffer/Uint8Array or 0x-hex string. */
export function decodeAnchor(data) {
  const b = typeof data === "string" ? Buffer.from(data.replace(/^0x/, ""), "hex") : Buffer.from(data);
  if (!isAnchorData(b)) throw new Error("anchor format: not an FAA1 cell");
  const version = b.readUInt8(4);
  if (version !== VERSION) throw new Error(`anchor format: unsupported version ${version}`);
  const n = b.readUInt8(161);
  if (b.length !== HEADER_LEN + n * PROVIDER_LEN) throw new Error("anchor format: bad length");
  const providers = [];
  for (let i = 0; i < n; i++) {
    const o = HEADER_LEN + i * PROVIDER_LEN;
    const raw = b.subarray(o, o + ID_LEN);
    const end = raw.indexOf(0);
    providers.push({
      id: raw.subarray(0, end < 0 ? ID_LEN : end).toString("utf8"),
      delivered: b.readUInt32LE(o + 16),
      cancelled: b.readUInt32LE(o + 20),
      unpaid: b.readUInt32LE(o + 24),
      medianTtftMs: b.readUInt32LE(o + 28),
    });
  }
  return {
    version,
    seq: Number(b.readBigUInt64LE(5)),
    fromRecord: Number(b.readBigUInt64LE(13)),
    toRecord: Number(b.readBigUInt64LE(21)),
    recordCount: b.readUInt32LE(29),
    merkleRoot: toHex(b.subarray(33, 65)),
    logTipHash: toHex(b.subarray(65, 97)),
    prevAnchorRoot: toHex(b.subarray(97, 129)),
    logPubkey: toHex(b.subarray(129, 161)),
    providers,
  };
}
