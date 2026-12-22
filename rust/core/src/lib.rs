//! RSMPS core: CPU kernels compiled to WebAssembly. Plain C interface, no imports, no dependencies.
//! The JavaScript version of every kernel stays as the reference and the fallback (see docs/RUST.md).

use std::alloc::{alloc_zeroed, dealloc, Layout};

mod cloth;
mod jsmath;
mod surface;
mod label;
mod gif;
mod snappy;
mod dxt;
mod stabilize;

/// Bump this when an exported function changes its arguments, so an old generated file is never mixed with new JS.
const ABI_VERSION: u32 = 1;

#[no_mangle]
pub extern "C" fn rs_abi_version() -> u32 {
    ABI_VERSION
}

/// Memory for JS to copy into. 8-byte aligned so JS can view it as Float64Array.
#[no_mangle]
pub extern "C" fn rs_alloc(len: usize) -> *mut u8 {
    let len = len.max(8);
    unsafe { alloc_zeroed(Layout::from_size_align_unchecked(len, 8)) }
}

#[no_mangle]
pub extern "C" fn rs_free(ptr: *mut u8, len: usize) {
    let len = len.max(8);
    unsafe { dealloc(ptr, Layout::from_size_align_unchecked(len, 8)) }
}
