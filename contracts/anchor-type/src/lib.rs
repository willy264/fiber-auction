//! The rules of the FAA1 anchor chain (format: src/anchor/format.mjs), with no CKB syscalls so they can be unit
//! tested on the host. `main.rs` loads the cells and calls these.
//!
//! An anchor cell carrying this type script may only be:
//! * created once, as the chain's genesis (seq 1, records from 1, no previous root). The type args are a
//!   Type ID, so there can never be a second chain with the same type script;
//! * replaced by exactly one next anchor that continues it: seq + 1, records continuing exactly where the last
//!   anchor stopped, the previous Merkle root linked, the same log-signing key, and no provider's delivered,
//!   cancelled or unpaid count going down (a provider may be added, never dropped).
//!
//! It can never be destroyed, forked or rewritten. Who may append is decided by the cell's lock (the market's key).
#![no_std]

pub const HEADER_LEN: usize = 162;
pub const PROVIDER_LEN: usize = 32;

#[repr(i8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    // 1..=4 are ckb-std SysError codes
    Encoding = 5,
    BadGenesis = 6,
    BadSeq = 7,
    BadRange = 8,
    BadPrevRoot = 9,
    KeyChanged = 10,
    StatsDecreased = 11,
    ProviderDropped = 12,
    DestroyForbidden = 13,
    TooManyCells = 14,
    TypeId = 15,
}

#[derive(Debug, Clone, Copy)]
pub struct Anchor<'a> {
    pub seq: u64,
    pub from: u64,
    pub to: u64,
    pub merkle_root: &'a [u8],
    pub prev_root: &'a [u8],
    pub log_pubkey: &'a [u8],
    providers: &'a [u8],
}

fn u64_at(d: &[u8], o: usize) -> u64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&d[o..o + 8]);
    u64::from_le_bytes(b)
}
fn u32_at(d: &[u8], o: usize) -> u32 {
    let mut b = [0u8; 4];
    b.copy_from_slice(&d[o..o + 4]);
    u32::from_le_bytes(b)
}

impl<'a> Anchor<'a> {
    pub fn parse(d: &'a [u8]) -> Result<Self, Error> {
        if d.len() < HEADER_LEN || &d[0..4] != b"FAA1" || d[4] != 1 {
            return Err(Error::Encoding);
        }
        let n = d[161] as usize;
        if d.len() != HEADER_LEN + n * PROVIDER_LEN {
            return Err(Error::Encoding);
        }
        let a = Anchor {
            seq: u64_at(d, 5),
            from: u64_at(d, 13),
            to: u64_at(d, 21),
            merkle_root: &d[33..65],
            prev_root: &d[97..129],
            log_pubkey: &d[129..161],
            providers: &d[HEADER_LEN..],
        };
        if a.to < a.from || (a.to - a.from + 1) != u32_at(d, 29) as u64 {
            return Err(Error::BadRange);
        }
        Ok(a)
    }

    /// (id, delivered, cancelled, unpaid) for each provider entry.
    pub fn providers(&self) -> impl Iterator<Item = (&'a [u8], u32, u32, u32)> + 'a {
        self.providers.chunks_exact(PROVIDER_LEN).map(|p| (&p[0..16], u32_at(p, 16), u32_at(p, 20), u32_at(p, 24)))
    }
}

pub fn check_genesis(next: &[u8]) -> Result<(), Error> {
    let a = Anchor::parse(next)?;
    if a.seq != 1 || a.from != 1 || a.prev_root.iter().any(|b| *b != 0) {
        return Err(Error::BadGenesis);
    }
    Ok(())
}

pub fn check_append(prev: &[u8], next: &[u8]) -> Result<(), Error> {
    let p = Anchor::parse(prev)?;
    let n = Anchor::parse(next)?;
    if p.seq.checked_add(1) != Some(n.seq) {
        return Err(Error::BadSeq);
    }
    if p.to.checked_add(1) != Some(n.from) {
        return Err(Error::BadRange);
    }
    if n.prev_root != p.merkle_root {
        return Err(Error::BadPrevRoot);
    }
    if n.log_pubkey != p.log_pubkey {
        return Err(Error::KeyChanged);
    }
    for (id, d, c, u) in p.providers() {
        match n.providers().find(|(nid, ..)| *nid == id) {
            None => return Err(Error::ProviderDropped),
            Some((_, nd, nc, nu)) if nd < d || nc < c || nu < u => return Err(Error::StatsDecreased),
            _ => {}
        }
    }
    Ok(())
}

/// CKB's hash: BLAKE2b-256 with personalization "ckb-default-hash". A compact (looped, not unrolled) BLAKE2b,
/// because every byte of the deployed binary costs 1 CKB; checked against blake2b-ref in the tests.
pub struct CkbHasher { h: [u64; 8], t: u128, buf: [u8; 128], n: usize }

const IV: [u64; 8] = [
    0x6a09e667f3bcc908, 0xbb67ae8584caa73b, 0x3c6ef372fe94f82b, 0xa54ff53a5f1d36f1,
    0x510e527fade682d1, 0x9b05688c2b3e6c1f, 0x1f83d9abfb41bd6b, 0x5be0cd19137e2179,
];
const SIGMA: [[u8; 16]; 10] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
    [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
    [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
    [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
    [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
    [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
    [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
    [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
    [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

impl CkbHasher {
    pub fn new() -> Self {
        let mut h = IV;
        h[0] ^= 0x0101_0000 ^ 32; // digest length 32, no key, fanout 1, depth 1
        let p = b"ckb-default-hash";
        h[6] ^= u64::from_le_bytes([p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]]);
        h[7] ^= u64::from_le_bytes([p[8], p[9], p[10], p[11], p[12], p[13], p[14], p[15]]);
        CkbHasher { h, t: 0, buf: [0; 128], n: 0 }
    }
    fn compress(&mut self, last: bool) {
        let mut m = [0u64; 16];
        for (i, w) in m.iter_mut().enumerate() {
            let mut b = [0u8; 8];
            b.copy_from_slice(&self.buf[i * 8..i * 8 + 8]);
            *w = u64::from_le_bytes(b);
        }
        let mut v = [0u64; 16];
        v[..8].copy_from_slice(&self.h);
        v[8..].copy_from_slice(&IV);
        v[12] ^= self.t as u64;
        v[13] ^= (self.t >> 64) as u64;
        if last {
            v[14] = !v[14];
        }
        const G: [[usize; 4]; 8] = [[0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], [0, 5, 10, 15], [1, 6, 11, 12], [2, 7, 8, 13], [3, 4, 9, 14]];
        for r in 0..12 {
            let s = &SIGMA[r % 10];
            for (i, [a, b, c, d]) in G.iter().enumerate() {
                let (x, y) = (m[s[2 * i] as usize], m[s[2 * i + 1] as usize]);
                v[*a] = v[*a].wrapping_add(v[*b]).wrapping_add(x);
                v[*d] = (v[*d] ^ v[*a]).rotate_right(32);
                v[*c] = v[*c].wrapping_add(v[*d]);
                v[*b] = (v[*b] ^ v[*c]).rotate_right(24);
                v[*a] = v[*a].wrapping_add(v[*b]).wrapping_add(y);
                v[*d] = (v[*d] ^ v[*a]).rotate_right(16);
                v[*c] = v[*c].wrapping_add(v[*d]);
                v[*b] = (v[*b] ^ v[*c]).rotate_right(63);
            }
        }
        for i in 0..8 {
            self.h[i] ^= v[i] ^ v[i + 8];
        }
    }
    pub fn update(&mut self, mut data: &[u8]) {
        while !data.is_empty() {
            if self.n == 128 {
                self.t += 128;
                self.compress(false);
                self.n = 0;
            }
            let k = core::cmp::min(128 - self.n, data.len());
            self.buf[self.n..self.n + k].copy_from_slice(&data[..k]);
            self.n += k;
            data = &data[k..];
        }
    }
    pub fn finalize(mut self) -> [u8; 32] {
        self.t += self.n as u128;
        for b in &mut self.buf[self.n..] {
            *b = 0;
        }
        self.compress(true);
        let mut out = [0u8; 32];
        for i in 0..4 {
            out[i * 8..i * 8 + 8].copy_from_slice(&self.h[i].to_le_bytes());
        }
        out
    }
}

#[cfg(test)]
extern crate std;

#[cfg(test)]
mod tests {
    use super::*;
    use std::vec::Vec;

    struct A { seq: u64, from: u64, to: u64, root: u8, prev: u8, key: u8, provs: Vec<(&'static str, u32, u32, u32)> }
    fn enc(a: &A) -> Vec<u8> {
        let mut d = Vec::new();
        d.extend_from_slice(b"FAA1");
        d.push(1);
        d.extend_from_slice(&a.seq.to_le_bytes());
        d.extend_from_slice(&a.from.to_le_bytes());
        d.extend_from_slice(&a.to.to_le_bytes());
        d.extend_from_slice(&((a.to - a.from + 1) as u32).to_le_bytes());
        d.extend_from_slice(&[a.root; 32]);
        d.extend_from_slice(&[0xee; 32]); // log tip hash: not checked
        d.extend_from_slice(&[a.prev; 32]);
        d.extend_from_slice(&[a.key; 32]);
        d.push(a.provs.len() as u8);
        for (id, dl, c, u) in &a.provs {
            let mut idb = [0u8; 16];
            idb[..id.len()].copy_from_slice(id.as_bytes());
            d.extend_from_slice(&idb);
            for v in [*dl, *c, *u, 100u32] { d.extend_from_slice(&v.to_le_bytes()); }
        }
        d
    }
    fn first() -> A { A { seq: 1, from: 1, to: 100, root: 1, prev: 0, key: 7, provs: std::vec![("provA", 10, 1, 0)] } }
    fn second() -> A { A { seq: 2, from: 101, to: 250, root: 2, prev: 1, key: 7, provs: std::vec![("provA", 12, 1, 0), ("provB", 3, 0, 0)] } }

    #[test] fn genesis_ok() { assert_eq!(check_genesis(&enc(&first())), Ok(())); }
    #[test] fn genesis_must_start_at_1() {
        assert_eq!(check_genesis(&enc(&A { seq: 2, ..first() })), Err(Error::BadGenesis));
        assert_eq!(check_genesis(&enc(&A { from: 5, to: 9, ..first() })), Err(Error::BadGenesis));
        assert_eq!(check_genesis(&enc(&A { prev: 3, ..first() })), Err(Error::BadGenesis));
    }
    #[test] fn append_ok() { assert_eq!(check_append(&enc(&first()), &enc(&second())), Ok(())); }
    #[test] fn append_rejects_gaps_and_rewrites() {
        let p = enc(&first());
        assert_eq!(check_append(&p, &enc(&A { seq: 3, ..second() })), Err(Error::BadSeq));
        assert_eq!(check_append(&p, &enc(&A { seq: 1, ..second() })), Err(Error::BadSeq));
        assert_eq!(check_append(&p, &enc(&A { from: 90, ..second() })), Err(Error::BadRange), "overlap = rewriting history");
        assert_eq!(check_append(&p, &enc(&A { from: 120, ..second() })), Err(Error::BadRange), "gap = hiding records");
        assert_eq!(check_append(&p, &enc(&A { prev: 9, ..second() })), Err(Error::BadPrevRoot));
        assert_eq!(check_append(&p, &enc(&A { key: 8, ..second() })), Err(Error::KeyChanged));
    }
    #[test] fn provider_stats_only_grow() {
        let p = enc(&first());
        assert_eq!(check_append(&p, &enc(&A { provs: std::vec![("provA", 9, 1, 0)], ..second() })), Err(Error::StatsDecreased));
        assert_eq!(check_append(&p, &enc(&A { provs: std::vec![("provA", 12, 0, 0)], ..second() })), Err(Error::StatsDecreased));
        assert_eq!(check_append(&p, &enc(&A { provs: std::vec![("provB", 3, 0, 0)], ..second() })), Err(Error::ProviderDropped));
    }
    #[test] fn ckb_hash_matches_blake2b_ref() {
        for len in [0usize, 1, 44, 52, 127, 128, 129, 255, 256, 257, 1000] {
            let data: Vec<u8> = (0..len).map(|i| (i * 7 + 3) as u8).collect();
            let mut want = [0u8; 32];
            let mut r = blake2b_ref::Blake2bBuilder::new(32).personal(b"ckb-default-hash").build();
            r.update(&data);
            r.finalize(&mut want);
            let mut h = CkbHasher::new();
            let (a, b) = data.split_at(len / 3); // also exercise split updates
            h.update(a);
            h.update(b);
            assert_eq!(h.finalize(), want, "len {len}");
        }
        // The well-known CKB hash of empty input.
        let empty = CkbHasher::new().finalize();
        assert_eq!(empty[..4], [0x44, 0xf4, 0xc6, 0x97]);
    }
    #[test] fn bad_encoding() {
        let mut d = enc(&first());
        d.push(0);
        assert_eq!(Anchor::parse(&d).err(), Some(Error::Encoding));
        let mut d = enc(&first());
        d[29] = 7; // record_count != to - from + 1
        assert_eq!(Anchor::parse(&d).err(), Some(Error::BadRange));
        assert_eq!(Anchor::parse(b"FAA2").err(), Some(Error::Encoding));
    }
}
