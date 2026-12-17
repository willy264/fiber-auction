//! On-chain entry: load this script's cells and apply the rules in lib.rs. Raw syscalls into fixed buffers (no
//! ckb-types, no heap use) keep the binary small, which matters because deploying costs 1 CKB per byte.
#![no_std]
#![no_main]

use ckb_std::{ckb_constants::{CellField, Source}, error::SysError, syscalls};
use faa_anchor_type::{check_append, check_genesis, CkbHasher, Error, HEADER_LEN, PROVIDER_LEN};

ckb_std::entry!(program_entry);
ckb_std::default_alloc!(1024, 4096, 64); // the entry macro links `alloc`; nothing here allocates

const MAX_DATA: usize = HEADER_LEN + 255 * PROVIDER_LEN;

fn present(i: usize, s: Source) -> bool {
    let mut b = [0u8; 8];
    !matches!(syscalls::load_cell_by_field(&mut b, 0, i, s, CellField::Capacity), Err(SysError::IndexOutOfBound))
}

fn load_data<'a>(buf: &'a mut [u8; MAX_DATA], i: usize, s: Source) -> Result<&'a [u8], Error> {
    match syscalls::load_cell_data(buf, 0, i, s) {
        Ok(n) => Ok(&buf[..n]),
        Err(_) => Err(Error::Encoding), // larger than any valid anchor, or unreadable
    }
}

fn ckb_hash(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = CkbHasher::new();
    for p in parts {
        h.update(p);
    }
    h.finalize()
}

/// Type ID, as in ckb-std's type_id module: on creation, args must equal
/// blake2b(first input of the transaction || index of the output carrying this script, u64 LE).
fn check_type_id(creating: bool) -> Result<(), Error> {
    let mut script = [0u8; 128];
    let n = syscalls::load_script(&mut script, 0).map_err(|_| Error::TypeId)?;
    let s = &script[..n];
    // Script is a molecule table {code_hash, hash_type, args}: header = total size + 3 offsets.
    let args_off = u32::from_le_bytes([s[12], s[13], s[14], s[15]]) as usize;
    let args_len = u32::from_le_bytes([s[args_off], s[args_off + 1], s[args_off + 2], s[args_off + 3]]) as usize;
    if args_len != 32 || args_off + 4 + 32 > n {
        return Err(Error::TypeId);
    }
    if !creating {
        return Ok(());
    }
    let args = &s[args_off + 4..args_off + 36];
    let mut me = [0u8; 32];
    syscalls::load_script_hash(&mut me, 0).map_err(|_| Error::TypeId)?;
    let mut index = None;
    for i in 0.. {
        let mut th = [0u8; 32];
        match syscalls::load_cell_by_field(&mut th, 0, i, Source::Output, CellField::TypeHash) {
            Ok(_) if th == me => { index = Some(i as u64); break; }
            Ok(_) | Err(SysError::ItemMissing) => continue,
            Err(_) => break,
        }
    }
    let index = index.ok_or(Error::TypeId)?;
    let mut input = [0u8; 64];
    let len = syscalls::load_input(&mut input, 0, 0, Source::Input).map_err(|_| Error::TypeId)?;
    if ckb_hash(&[&input[..len], &index.to_le_bytes()]) != args {
        return Err(Error::TypeId);
    }
    Ok(())
}

fn run() -> Result<(), Error> {
    if present(1, Source::GroupInput) || present(1, Source::GroupOutput) {
        return Err(Error::TooManyCells);
    }
    let (has_in, has_out) = (present(0, Source::GroupInput), present(0, Source::GroupOutput));
    check_type_id(!has_in)?;
    let mut a = [0u8; MAX_DATA];
    let mut b = [0u8; MAX_DATA];
    match (has_in, has_out) {
        (false, true) => check_genesis(load_data(&mut b, 0, Source::GroupOutput)?),
        (true, true) => check_append(load_data(&mut a, 0, Source::GroupInput)?, load_data(&mut b, 0, Source::GroupOutput)?),
        (true, false) => Err(Error::DestroyForbidden),
        (false, false) => Ok(()),
    }
}

pub fn program_entry() -> i8 {
    match run() {
        Ok(()) => 0,
        Err(e) => e as i8,
    }
}
