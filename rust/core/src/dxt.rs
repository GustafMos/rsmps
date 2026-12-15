//! S3TC block compressor, a port of `compressDxt` in src/io/encoders/dxt.ts (BC1, BC3 and the scaled YCoCg variant of HAP,
//! with the least-squares refinement). Integer maths except the refinement, which does the same f64 sums in the same order.

struct Block {
    r: [i32; 16],
    g: [i32; 16],
    b: [i32; 16],
    a: [i32; 16],
    pal: [i32; 12],
    last_err: i32,
}

#[inline]
fn q5(v: i32) -> i32 {
    (v * 62 + 255) / 510
}
#[inline]
fn q6(v: i32) -> i32 {
    (v * 126 + 255) / 510
}
#[inline]
fn e5(v: i32) -> i32 {
    (v << 3) | (v >> 2)
}
#[inline]
fn e6(v: i32) -> i32 {
    (v << 2) | (v >> 4)
}

impl Block {
    fn palette(&mut self, c0: i32, c1: i32) {
        self.pal[0] = e5(c0 >> 11);
        self.pal[1] = e6((c0 >> 5) & 63);
        self.pal[2] = e5(c0 & 31);
        self.pal[3] = e5(c1 >> 11);
        self.pal[4] = e6((c1 >> 5) & 63);
        self.pal[5] = e5(c1 & 31);
        for k in 0..3 {
            self.pal[6 + k] = (2 * self.pal[k] + self.pal[3 + k]) / 3;
            self.pal[9 + k] = (self.pal[k] + 2 * self.pal[3 + k]) / 3;
        }
    }

    fn assign(&mut self) -> u32 {
        let mut bits: u32 = 0;
        let mut err: i32 = 0;
        for p in 0..16 {
            let mut best = 0x7fffffff;
            let mut bi = 0u32;
            for k in 0..4 {
                let dr = self.r[p] - self.pal[k * 3];
                let dg = self.g[p] - self.pal[k * 3 + 1];
                let db = self.b[p] - self.pal[k * 3 + 2];
                let d = dr * dr + dg * dg + db * db;
                if d < best {
                    best = d;
                    bi = k as u32;
                }
            }
            err += best;
            bits |= bi << (p * 2);
        }
        self.last_err = err;
        bits
    }

    fn color_block(&mut self, out: &mut [u8], o: usize, refine: i32, lock_blue: i32) {
        let (mut min_r, mut min_g, mut min_b, mut max_r, mut max_g, mut max_b) = (255, 255, 255, 0, 0, 0);
        for p in 0..16 {
            min_r = min_r.min(self.r[p]);
            max_r = max_r.max(self.r[p]);
            min_g = min_g.min(self.g[p]);
            max_g = max_g.max(self.g[p]);
            min_b = min_b.min(self.b[p]);
            max_b = max_b.max(self.b[p]);
        }
        let mid_r = min_r + max_r;
        let mid_g = min_g + max_g;
        let mid_b = min_b + max_b;
        let mut cov_xz = 0i32;
        let mut cov_yz = 0i32;
        for p in 0..16 {
            let bz = 2 * self.b[p] - mid_b;
            cov_xz += (2 * self.r[p] - mid_r) * bz;
            cov_yz += (2 * self.g[p] - mid_g) * bz;
        }
        let ins_r = (max_r - min_r) >> 4;
        let ins_g = (max_g - min_g) >> 4;
        let ins_b = (max_b - min_b) >> 4;
        min_r += ins_r;
        max_r -= ins_r;
        min_g += ins_g;
        max_g -= ins_g;
        min_b += ins_b;
        max_b -= ins_b;
        if cov_xz < 0 {
            std::mem::swap(&mut min_r, &mut max_r);
        }
        if cov_yz < 0 {
            std::mem::swap(&mut min_g, &mut max_g);
        }
        let pack = |r: i32, g: i32, b: i32| (q5(r) << 11) | (q6(g) << 5) | if lock_blue >= 0 { q5(lock_blue) } else { q5(b) };
        let mut c0 = pack(max_r, max_g, max_b);
        let mut c1 = pack(min_r, min_g, min_b);
        if c0 < c1 {
            std::mem::swap(&mut c0, &mut c1);
        }
        if c0 == c1 {
            write_color(out, o, c0, c1, 0);
            return;
        }
        self.palette(c0, c1);
        let mut idx = self.assign();
        let mut best_err = self.last_err;
        let (mut bc0, mut bc1, mut bidx) = (c0, c1, idx);
        let mut it = 0;
        while it < refine && best_err > 0 {
            it += 1;
            let (mut aa, mut bb, mut ab) = (0f64, 0f64, 0f64);
            let mut sx = [0f64; 3];
            let mut sy = [0f64; 3];
            for p in 0..16 {
                let k = (idx >> (p * 2)) & 3;
                let wb = if k == 0 { 0.0 } else if k == 1 { 1.0 } else if k == 2 { 1.0 / 3.0 } else { 2.0 / 3.0 };
                let wa = 1.0 - wb;
                aa += wa * wa;
                bb += wb * wb;
                ab += wa * wb;
                sx[0] += wa * self.r[p] as f64;
                sx[1] += wa * self.g[p] as f64;
                sx[2] += wa * self.b[p] as f64;
                sy[0] += wb * self.r[p] as f64;
                sy[1] += wb * self.g[p] as f64;
                sy[2] += wb * self.b[p] as f64;
            }
            let det = aa * bb - ab * ab;
            if det.abs() < 1e-9 {
                break;
            }
            let clamp = |v: f64| ((v + 0.5).floor()).max(0.0).min(255.0) as i32;
            let mut ep = [0i32; 6];
            for c in 0..3 {
                ep[c] = clamp((sx[c] * bb - sy[c] * ab) / det);
                ep[3 + c] = clamp((sy[c] * aa - sx[c] * ab) / det);
            }
            let mut n0 = pack(ep[0], ep[1], ep[2]);
            let mut n1 = pack(ep[3], ep[4], ep[5]);
            if n0 < n1 {
                std::mem::swap(&mut n0, &mut n1);
            }
            if n0 == n1 || (n0 == c0 && n1 == c1) {
                break;
            }
            c0 = n0;
            c1 = n1;
            self.palette(c0, c1);
            idx = self.assign();
            if self.last_err < best_err {
                best_err = self.last_err;
                bc0 = c0;
                bc1 = c1;
                bidx = idx;
            }
        }
        write_color(out, o, bc0, bc1, bidx);
    }

    fn alpha_block(&self, out: &mut [u8], o: usize) {
        let (mut mn, mut mx) = (255, 0);
        for p in 0..16 {
            mn = mn.min(self.a[p]);
            mx = mx.max(self.a[p]);
        }
        out[o] = mx as u8;
        out[o + 1] = mn as u8;
        if mx == mn {
            for v in &mut out[o + 2..o + 8] {
                *v = 0;
            }
            return;
        }
        let mut pal = [mx, mn, 0, 0, 0, 0, 0, 0];
        for k in 2..8 {
            pal[k] = ((8 - k as i32) * mx + (k as i32 - 1) * mn) / 7;
        }
        let (mut lo, mut hi) = (0u32, 0u32);
        for p in 0..16 {
            let mut best = 0x7fffffff;
            let mut bi = 0u32;
            for k in 0..8 {
                let d = (self.a[p] - pal[k]).abs();
                if d < best {
                    best = d;
                    bi = k as u32;
                }
            }
            let bit = p * 3;
            if bit < 24 {
                lo |= bi << bit;
            } else {
                hi |= bi << (bit - 24);
            }
        }
        out[o + 2] = (lo & 255) as u8;
        out[o + 3] = ((lo >> 8) & 255) as u8;
        out[o + 4] = ((lo >> 16) & 255) as u8;
        out[o + 5] = (hi & 255) as u8;
        out[o + 6] = ((hi >> 8) & 255) as u8;
        out[o + 7] = ((hi >> 16) & 255) as u8;
    }
}

fn write_color(out: &mut [u8], o: usize, c0: i32, c1: i32, idx: u32) {
    out[o] = (c0 & 255) as u8;
    out[o + 1] = (c0 >> 8) as u8;
    out[o + 2] = (c1 & 255) as u8;
    out[o + 3] = (c1 >> 8) as u8;
    out[o + 4] = (idx & 255) as u8;
    out[o + 5] = ((idx >> 8) & 255) as u8;
    out[o + 6] = ((idx >> 16) & 255) as u8;
    out[o + 7] = ((idx >> 24) & 255) as u8;
}

/// `fmt`: 0 = Hap1 (BC1), 1 = Hap5 (BC3), 2 = HapY (scaled YCoCg in BC3). `out` must hold the whole compressed frame.
/// Returns 0, or 1 for arguments the caller must not send (it then runs the JavaScript version).
#[no_mangle]
pub unsafe extern "C" fn rs_dxt_compress(rgba: *const u8, width: u32, height: u32, fmt: u32, refine: i32, out: *mut u8, out_len: u32) -> u32 {
    if width == 0 || height == 0 || fmt > 2 || refine < 0 {
        return 1;
    }
    let (width, height) = (width as usize, height as usize);
    let bw = (width + 3) / 4;
    let bh = (height + 3) / 4;
    let bsz = if fmt == 0 { 8 } else { 16 };
    if (out_len as usize) < bw * bh * bsz {
        return 1;
    }
    let px = std::slice::from_raw_parts(rgba, width * height * 4);
    let out = std::slice::from_raw_parts_mut(out, out_len as usize);
    let mut b = Block { r: [0; 16], g: [0; 16], b: [0; 16], a: [0; 16], pal: [0; 12], last_err: 0 };
    let mut o = 0usize;
    for by in 0..bh {
        for bx in 0..bw {
            for p in 0..16usize {
                let x = (bx * 4 + (p & 3)).min(width - 1);
                let y = (by * 4 + (p >> 2)).min(height - 1);
                let i = (y * width + x) * 4;
                b.r[p] = px[i] as i32;
                b.g[p] = px[i + 1] as i32;
                b.b[p] = px[i + 2] as i32;
                b.a[p] = px[i + 3] as i32;
            }
            if fmt == 0 {
                b.color_block(out, o, refine, -1);
            } else if fmt == 1 {
                b.alpha_block(out, o);
                b.color_block(out, o + 8, refine, -1);
            } else {
                let mut dev = 0i32;
                for p in 0..16 {
                    let (r, g, bl) = (b.r[p], b.g[p], b.b[p]);
                    let y = (r + 2 * g + bl + 2) >> 2;
                    let co = (((r - bl) >> 1) + 128).min(255).max(1);
                    let cg = (((2 * g - r - bl) >> 2) + 128).min(255).max(1);
                    b.a[p] = y;
                    b.r[p] = co;
                    b.g[p] = cg;
                    dev = dev.max((co - 128).abs()).max((cg - 128).abs());
                }
                let s = if dev < 32 { 4 } else if dev < 64 { 2 } else { 1 };
                let blue = (s - 1) * 8;
                for p in 0..16 {
                    b.r[p] = ((b.r[p] - 128) * s + 128).min(255).max(0);
                    b.g[p] = ((b.g[p] - 128) * s + 128).min(255).max(0);
                    b.b[p] = blue;
                }
                b.alpha_block(out, o);
                b.color_block(out, o + 8, refine, blue);
            }
            o += bsz;
        }
    }
    0
}
