//! GIF encoder kernels, straight ports of `src/io/encoders/gif.ts`: the colour counting for the median cut, the
//! palette lookup with its three dither modes, and the LZW packer. Integer maths, or f32/f64 stored exactly where JS stores
//! into a Float32Array, so the bytes are identical to the JavaScript encoder's.

/// Counts every opaque pixel into 15-bit colour bins: pixel count and the sums of r, g, b (f64, so exact). The four
/// arrays hold 32768 f64 each, and are added to, not cleared.
#[no_mangle]
pub unsafe extern "C" fn rs_gif_bin(rgba: *const u8, npx: u32, thr: i32, cnt: *mut f64, sr: *mut f64, sg: *mut f64, sb: *mut f64) {
    let px = std::slice::from_raw_parts(rgba, npx as usize * 4);
    let cnt = std::slice::from_raw_parts_mut(cnt, 32768);
    let sr = std::slice::from_raw_parts_mut(sr, 32768);
    let sg = std::slice::from_raw_parts_mut(sg, 32768);
    let sb = std::slice::from_raw_parts_mut(sb, 32768);
    for p in px.chunks_exact(4) {
        if (p[3] as i32) < thr {
            continue;
        }
        let b = (((p[0] >> 3) as usize) << 10) | (((p[1] >> 3) as usize) << 5) | ((p[2] >> 3) as usize);
        cnt[b] += 1.0;
        sr[b] += p[0] as f64;
        sg[b] += p[1] as f64;
        sb[b] += p[2] as f64;
    }
}

/// JS `Math.round` for the numbers that appear here (never within an ulp of .5 from below).
#[inline]
fn round_js(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// The `clamp` of mapFrame: below 0 is 0, above 255 is 255, otherwise rounded.
#[inline]
fn clamp(v: f64) -> i32 {
    if v < 0.0 {
        0
    } else if v > 255.0 {
        255
    } else {
        round_js(v) as i32
    }
}

struct Pal<'a> {
    rgb: &'a [u8],
    n: usize,
}

struct Near {
    cache: Vec<i16>,
}

impl Near {
    #[inline]
    fn get(&mut self, pal: &Pal, r: i32, g: i32, b: i32) -> usize {
        let k = (((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)) as usize;
        let c = self.cache[k];
        if c >= 0 {
            return c as usize;
        }
        let mut best: i32 = 1_000_000_000;
        let mut bi = 0usize;
        for i in 0..pal.n {
            let dr = r - pal.rgb[i * 3] as i32;
            let dg = g - pal.rgb[i * 3 + 1] as i32;
            let db = b - pal.rgb[i * 3 + 2] as i32;
            let d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
            if d < best {
                best = d;
                bi = i;
            }
        }
        self.cache[k] = bi as i16;
        bi
    }
}

fn bayer8() -> [f32; 64] {
    let mut m = [0f32; 64];
    let b2 = [0i32, 2, 3, 1];
    for y in 0..8usize {
        for x in 0..8usize {
            let mut v = 0i32;
            for l in 0..3usize {
                v = v * 4 + b2[((((y >> (2 - l)) & 1) << 1) | ((x >> (2 - l)) & 1)) as usize];
            }
            m[y * 8 + x] = ((v as f64 + 0.5) / 64.0 - 0.5) as f32;
        }
    }
    m
}

/// `mapFrame` without the exact-colour shortcut: every pixel to its nearest palette colour. `dither`: 0 none, 1 ordered,
/// 2 Floyd-Steinberg. `idx_out` gets one byte per pixel, `target_out` the colour a viewer will show (0 for transparent).
/// Returns 0, or 1 when the arguments are not usable (the caller then runs the JavaScript version).
#[no_mangle]
pub unsafe extern "C" fn rs_gif_map(rgba: *const u8, w: u32, h: u32, pal_rgb: *const u8, pal_n: u32, trans: i32, thr: i32, dither: u32, idx_out: *mut u8, target_out: *mut u32) -> u32 {
    let (w, h) = (w as usize, h as usize);
    let n = w * h;
    if pal_n == 0 || pal_n > 256 || dither > 2 {
        return 1;
    }
    let px = std::slice::from_raw_parts(rgba, n * 4);
    let pal = Pal { rgb: std::slice::from_raw_parts(pal_rgb, pal_n as usize * 3), n: pal_n as usize };
    let idx = std::slice::from_raw_parts_mut(idx_out, n);
    let target = std::slice::from_raw_parts_mut(target_out, n);
    let mut near = Near { cache: vec![-1i16; 1 << 18] };
    let trans_b = trans as u8; // JS stores into a Uint8Array
    let put = |idx: &mut [u8], target: &mut [u32], p: usize, i: usize| {
        idx[p] = i as u8;
        target[p] = 0xff000000 | ((pal.rgb[i * 3] as u32) << 16) | ((pal.rgb[i * 3 + 1] as u32) << 8) | pal.rgb[i * 3 + 2] as u32;
    };
    if dither == 2 {
        let mut cur = vec![0f32; (w + 2) * 3];
        let mut nxt = vec![0f32; (w + 2) * 3];
        for y in 0..h {
            for v in nxt.iter_mut() {
                *v = 0.0;
            }
            for x in 0..w {
                let p = y * w + x;
                let o = p * 4;
                if (px[o + 3] as i32) < thr {
                    idx[p] = trans_b;
                    target[p] = 0;
                    continue;
                }
                let e = (x + 1) * 3;
                let r = clamp(px[o] as f64 + cur[e] as f64);
                let g = clamp(px[o + 1] as f64 + cur[e + 1] as f64);
                let b = clamp(px[o + 2] as f64 + cur[e + 2] as f64);
                let i = near.get(&pal, r, g, b);
                put(idx, target, p, i);
                let er = (r - pal.rgb[i * 3] as i32) as f64;
                let eg = (g - pal.rgb[i * 3 + 1] as i32) as f64;
                let eb = (b - pal.rgb[i * 3 + 2] as i32) as f64;
                let spread = |arr: &mut [f32], at: usize, f: f64| {
                    arr[at] = (arr[at] as f64 + er * f) as f32;
                    arr[at + 1] = (arr[at + 1] as f64 + eg * f) as f32;
                    arr[at + 2] = (arr[at + 2] as f64 + eb * f) as f32;
                };
                spread(&mut cur, e + 3, 7.0 / 16.0);
                spread(&mut nxt, e - 3, 3.0 / 16.0);
                spread(&mut nxt, e, 5.0 / 16.0);
                spread(&mut nxt, e + 3, 1.0 / 16.0);
            }
            std::mem::swap(&mut cur, &mut nxt);
        }
        return 0;
    }
    let bay = bayer8();
    let spread = if dither == 1 { 56.0f64 } else { 0.0 };
    for y in 0..h {
        for x in 0..w {
            let p = y * w + x;
            let o = p * 4;
            if (px[o + 3] as i32) < thr {
                idx[p] = trans_b;
                target[p] = 0;
                continue;
            }
            let i = if dither == 1 {
                let t = bay[(y & 7) * 8 + (x & 7)] as f64 * spread;
                near.get(&pal, clamp(px[o] as f64 + t), clamp(px[o + 1] as f64 + t), clamp(px[o + 2] as f64 + t))
            } else {
                near.get(&pal, px[o] as i32, px[o + 1] as i32, px[o + 2] as i32)
            };
            put(idx, target, p, i);
        }
    }
    0
}

struct BitOut<'a> {
    out: &'a mut [u8],
    o: usize,
    acc: u32,
    nbits: u32,
    over: bool,
}

impl BitOut<'_> {
    fn write(&mut self, code: u32, size: u32) {
        self.acc |= code << self.nbits;
        self.nbits += size;
        while self.nbits >= 8 {
            if self.o >= self.out.len() {
                self.over = true;
                return;
            }
            self.out[self.o] = (self.acc & 255) as u8;
            self.o += 1;
            self.acc >>= 8;
            self.nbits -= 8;
        }
    }
}

static mut DICT: [u32; 1 << 20] = [0; 1 << 20];
static mut DICT_GEN: u32 = 0;

/// Entries are (generation << 12) | code; start over from zero before the counter could wrap.
fn fresh(dict: &mut [u32; 1 << 20], gen: &mut u32) {
    if *gen >= (1 << 19) {
        for v in dict.iter_mut() {
            *v = 0;
        }
        *gen = 0;
    }
    *gen += 1;
}

/// GIF LZW, the same code stream as `lzwEncode`. Returns its length, or `u32::MAX` when `cap` bytes are not enough.
#[no_mangle]
pub unsafe extern "C" fn rs_lzw_encode(src: *const u8, len: u32, min_code: u32, out: *mut u8, cap: u32) -> u32 {
    if !(2..=8).contains(&min_code) {
        return u32::MAX;
    }
    let src = std::slice::from_raw_parts(src, len as usize);
    let out = std::slice::from_raw_parts_mut(out, cap as usize);
    let dict = &mut *std::ptr::addr_of_mut!(DICT);
    let gen = &mut *std::ptr::addr_of_mut!(DICT_GEN);
    let clear = 1u32 << min_code;
    let eoi = clear + 1;
    let mut bo = BitOut { out, o: 0, acc: 0, nbits: 0, over: false };
    let mut next = eoi + 1;
    let mut size = min_code + 1;
    fresh(dict, gen);
    bo.write(clear, size);
    if !src.is_empty() {
        let mut prefix = src[0] as u32;
        for &c in &src[1..] {
            let k = ((prefix << 8) | c as u32) as usize;
            let e = dict[k];
            if (e >> 12) == *gen {
                prefix = e & 4095;
                continue;
            }
            bo.write(prefix, size);
            dict[k] = (*gen << 12) | next;
            next += 1;
            if next > 4095 {
                bo.write(clear, size);
                fresh(dict, gen);
                next = eoi + 1;
                size = min_code + 1;
            } else if next > (1 << size) {
                size += 1;
            }
            prefix = c as u32;
        }
        bo.write(prefix, size);
    }
    bo.write(eoi, size);
    if bo.nbits > 0 {
        let pad = 8 - bo.nbits;
        bo.write(0, pad);
    }
    if bo.over {
        return u32::MAX;
    }
    bo.o as u32
}
