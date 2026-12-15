//! Snappy block encoder, a port of `snappyEncode` in src/io/encoders/snappy.ts (same greedy matcher, same bytes).

const HASH_BITS: u32 = 15;

#[inline]
fn hash(src: &[u8], i: usize) -> usize {
    let v = (src[i] as u32) | ((src[i + 1] as u32) << 8) | ((src[i + 2] as u32) << 16) | ((src[i + 3] as u32) << 24);
    (v.wrapping_mul(0x1e35a7bd) >> (32 - HASH_BITS)) as usize
}

/// Compresses `src` into `out` (which must hold the usual upper bound `32 + n + n / 6`, plus 8). Returns the length written.
#[no_mangle]
pub unsafe extern "C" fn rs_snappy_encode(src: *const u8, n: u32, out: *mut u8, cap: u32) -> u32 {
    let n = n as usize;
    if (cap as usize) < 32 + n + n / 6 + 8 {
        return u32::MAX;
    }
    let src = std::slice::from_raw_parts(src, n);
    let out = std::slice::from_raw_parts_mut(out, cap as usize);
    let mut o = 0usize;
    let mut rest = n;
    while rest >= 128 {
        out[o] = ((rest % 128) | 128) as u8;
        o += 1;
        rest /= 128;
    }
    out[o] = rest as u8;
    o += 1;
    let mut table = vec![-1i32; 1 << HASH_BITS];

    let literal = |out: &mut [u8], o: &mut usize, from: usize, to: usize| {
        if to <= from {
            return;
        }
        let len = to - from;
        let l = len - 1;
        if l < 60 {
            out[*o] = (l << 2) as u8;
            *o += 1;
        } else if l < 256 {
            out[*o] = 60 << 2;
            out[*o + 1] = l as u8;
            *o += 2;
        } else if l < 65536 {
            out[*o] = 61 << 2;
            out[*o + 1] = (l & 255) as u8;
            out[*o + 2] = (l >> 8) as u8;
            *o += 3;
        } else if l < 16777216 {
            out[*o] = 62 << 2;
            out[*o + 1] = (l & 255) as u8;
            out[*o + 2] = ((l >> 8) & 255) as u8;
            out[*o + 3] = (l >> 16) as u8;
            *o += 4;
        } else {
            out[*o] = 63 << 2;
            out[*o + 1] = (l & 255) as u8;
            out[*o + 2] = ((l >> 8) & 255) as u8;
            out[*o + 3] = ((l >> 16) & 255) as u8;
            out[*o + 4] = ((l >> 24) & 255) as u8;
            *o += 5;
        }
        out[*o..*o + len].copy_from_slice(&src[from..to]);
        *o += len;
    };
    let copy = |out: &mut [u8], o: &mut usize, offset: usize, mut len: usize| {
        while len > 0 {
            let l = len.min(64);
            if offset < 2048 && (4..=11).contains(&l) {
                out[*o] = (1 | ((l - 4) << 2) | ((offset >> 8) << 5)) as u8;
                out[*o + 1] = (offset & 255) as u8;
                *o += 2;
            } else {
                out[*o] = (2 | ((l - 1) << 2)) as u8;
                out[*o + 1] = (offset & 255) as u8;
                out[*o + 2] = (offset >> 8) as u8;
                *o += 3;
            }
            len -= l;
        }
    };

    let mut lit = 0usize;
    let mut i = 0usize;
    if n >= 4 {
        let limit = n - 4;
        while i <= limit {
            let h = hash(src, i);
            let cand = table[h];
            table[h] = i as i32;
            if cand >= 0 && i - (cand as usize) < 65536 {
                let c = cand as usize;
                if src[c] == src[i] && src[c + 1] == src[i + 1] && src[c + 2] == src[i + 2] && src[c + 3] == src[i + 3] {
                    let mut len = 4usize;
                    while i + len < n && src[c + len] == src[i + len] {
                        len += 1;
                    }
                    literal(out, &mut o, lit, i);
                    copy(out, &mut o, i - c, len);
                    let end = i + len;
                    let mut k = i + 1;
                    while k < end && k <= limit {
                        table[hash(src, k)] = k as i32;
                        k += 2;
                    }
                    i = end;
                    lit = i;
                    continue;
                }
            }
            i += 1;
        }
    }
    literal(out, &mut o, lit, n);
    o as u32
}
