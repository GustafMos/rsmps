//! Stabilize analysis kernels, ports of `findCorners` and the per-corner patch matching of `estimateMotion` in
//! src/engine/lib/stabilize.ts. Same order of operations, f64 sums, f32 only where JS stores into a Float32Array, so
//! offsets and scores are bit-identical.

#[inline]
fn round_js(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// The best corner in each grid cell (Shi-Tomasi score over a 5x5 window), written as (x, y, score) f64 triples sorted by
/// position, like `findCorners`. `out` must hold `ceil(w/cell) * ceil(h/cell) * 3` f64. Returns the count, or `u32::MAX`
/// for arguments the caller must not send.
#[no_mangle]
pub unsafe extern "C" fn rs_stab_corners(d: *const f32, w: u32, h: u32, cell: u32, border: u32, min: f64, out: *mut f64) -> u32 {
    let (w, h, cell, border) = (w as usize, h as usize, cell as usize, border as usize);
    if cell == 0 || w < 2 * border + 6 || h < 2 * border + 6 || w < 3 || h < 3 {
        return u32::MAX;
    }
    let d = std::slice::from_raw_parts(d, w * h);
    let mut ixx = vec![0f32; w * h];
    let mut iyy = vec![0f32; w * h];
    let mut ixy = vec![0f32; w * h];
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let gx = (d[y * w + x + 1] as f64 - d[y * w + x - 1] as f64) * 0.5;
            let gy = (d[(y + 1) * w + x] as f64 - d[(y - 1) * w + x] as f64) * 0.5;
            let i = y * w + x;
            ixx[i] = (gx * gx) as f32;
            iyy[i] = (gy * gy) as f32;
            ixy[i] = (gx * gy) as f32;
        }
    }
    let r = 2usize;
    let area = ((2 * r + 1) * (2 * r + 1)) as f64;
    let cw = (w + cell - 1) / cell;
    let ch = (h + cell - 1) / cell;
    let mut best_score = vec![0f64; cw * ch];
    let mut best_at = vec![u32::MAX; cw * ch];
    for y in border..h - border {
        for x in border..w - border {
            let (mut a, mut b, mut c) = (0f64, 0f64, 0f64);
            for yy in y - r..=y + r {
                let row = yy * w;
                for xx in x - r..=x + r {
                    a += ixx[row + xx] as f64;
                    c += iyy[row + xx] as f64;
                    b += ixy[row + xx] as f64;
                }
            }
            a /= area;
            b /= area;
            c /= area;
            let score = (a + c - ((a - c) * (a - c) + 4.0 * b * b).sqrt()) * 0.5;
            if score < min {
                continue;
            }
            let key = (y / cell) * cw + (x / cell);
            if best_at[key] == u32::MAX || score > best_score[key] {
                best_score[key] = score;
                best_at[key] = (y * w + x) as u32;
            }
        }
    }
    let mut at: Vec<u32> = best_at.into_iter().filter(|&v| v != u32::MAX).collect();
    // the JS list is sorted by y * w + x, which is the stored position itself
    at.sort_unstable();
    let out = std::slice::from_raw_parts_mut(out, cw * ch * 3);
    for (k, &p) in at.iter().enumerate() {
        let (x, y) = (p as usize % w, p as usize / w);
        let key = (y / cell) * cw + (x / cell);
        out[k * 3] = x as f64;
        out[k * 3 + 1] = y as f64;
        out[k * 3 + 2] = best_score[key];
    }
    at.len() as u32
}

struct Level<'a> {
    w: usize,
    h: usize,
    d: &'a [f32],
}

fn zncc(tv: &[f32], norm: f64, hs: usize, g: &Level, cx: i64, cy: i64) -> f64 {
    let hs_i = hs as i64;
    if cx - hs_i < 0 || cy - hs_i < 0 || cx + hs_i >= g.w as i64 || cy + hs_i >= g.h as i64 {
        return -1.0;
    }
    let n = ((2 * hs + 1) * (2 * hs + 1)) as f64;
    let (mut sum, mut sq, mut dot) = (0f64, 0f64, 0f64);
    let mut k = 0usize;
    for y in cy - hs_i..=cy + hs_i {
        let mut i = (y as usize) * g.w + (cx - hs_i) as usize;
        for _ in 0..2 * hs + 1 {
            let v = g.d[i] as f64;
            sum += v;
            sq += v * v;
            dot += v * tv[k] as f64;
            k += 1;
            i += 1;
        }
    }
    let varc = sq - (sum * sum) / n;
    if varc < 1e-3 * n {
        return -1.0;
    }
    dot / (norm * varc.sqrt())
}

fn peak(m: f64, c: f64, p: f64) -> f64 {
    let den = m - 2.0 * c + p;
    if den >= -1e-9 {
        return 0.0;
    }
    ((0.5 * (m - p)) / den).min(0.5).max(-0.5)
}

/// Follows every corner from picture A to picture B through the pyramid levels `start_level..=0`, as the loop in
/// `estimateMotion` does. `da` / `db` hold the levels 0..=start_level one after the other (f32), `dims` their widths and
/// heights (u32 pairs). `corners` is (x, y) f64 pairs; `out` gets (ok, dx, dy) f64 triples, ok being 1 or 0.
#[no_mangle]
pub unsafe extern "C" fn rs_stab_match(da: *const f32, db: *const f32, dims: *const u32, start_level: u32, corners: *const f64, n: u32, gx: f64, gy: f64, scale_up: f64, out: *mut f64) -> u32 {
    let start = start_level as usize;
    let dims = std::slice::from_raw_parts(dims, (start + 1) * 2);
    let mut total = 0usize;
    for lv in 0..=start {
        if dims[lv * 2] == 0 || dims[lv * 2 + 1] == 0 {
            return 1;
        }
        total += dims[lv * 2] as usize * dims[lv * 2 + 1] as usize;
    }
    let da_all = std::slice::from_raw_parts(da, total);
    let db_all = std::slice::from_raw_parts(db, total);
    let mut la: Vec<Level> = Vec::new();
    let mut lb: Vec<Level> = Vec::new();
    let mut off = 0usize;
    for lv in 0..=start {
        let (w, h) = (dims[lv * 2] as usize, dims[lv * 2 + 1] as usize);
        la.push(Level { w, h, d: &da_all[off..off + w * h] });
        lb.push(Level { w, h, d: &db_all[off..off + w * h] });
        off += w * h;
    }
    let corners = std::slice::from_raw_parts(corners, n as usize * 2);
    let out = std::slice::from_raw_parts_mut(out, n as usize * 3);
    let mut tv: Vec<f32> = Vec::new();
    for ci in 0..n as usize {
        let (cx, cy) = (corners[ci * 2], corners[ci * 2 + 1]);
        let mut dx = gx * scale_up;
        let mut dy = gy * scale_up;
        let mut ok = true;
        for lv in (0..=start).rev() {
            let f = (1u64 << lv) as f64;
            let ga = &la[lv];
            let gb = &lb[lv];
            let hs: usize = if lv == 0 { 5 } else if lv == 1 { 4 } else { 3 };
            let tx = round_js(cx / f) as i64;
            let ty = round_js(cy / f) as i64;
            // the template (makeTemplate)
            let hs_i = hs as i64;
            if tx - hs_i < 0 || ty - hs_i < 0 || tx + hs_i >= ga.w as i64 || ty + hs_i >= ga.h as i64 {
                ok = false;
                break;
            }
            let tn = (2 * hs + 1) * (2 * hs + 1);
            tv.clear();
            let mut sum = 0f64;
            for y in ty - hs_i..=ty + hs_i {
                for x in tx - hs_i..=tx + hs_i {
                    let v = ga.d[y as usize * ga.w + x as usize];
                    tv.push(v);
                    sum += v as f64;
                }
            }
            let mean = sum / tn as f64;
            let mut sq = 0f64;
            for v in tv.iter_mut() {
                *v = (*v as f64 - mean) as f32;
                sq += *v as f64 * *v as f64;
            }
            let norm = sq.sqrt();
            if norm < 1e-3 * tn as f64 {
                ok = false;
                break;
            }
            // the search (searchBest)
            let r: i64 = if lv == start { 4 } else { 2 };
            let gxi = round_js(tx as f64 + dx) as i64;
            let gyi = round_js(ty as f64 + dy) as i64;
            let (mut bx, mut by, mut bs) = (gxi, gyi, -2.0f64);
            for y in gyi - r..=gyi + r {
                for x in gxi - r..=gxi + r {
                    let s = zncc(&tv, norm, hs, gb, x, y);
                    if s > bs {
                        bs = s;
                        bx = x;
                        by = y;
                    }
                }
            }
            if bs < if lv == 0 { 0.75 } else { 0.35 } {
                ok = false;
                break;
            }
            dx = (bx - tx) as f64;
            dy = (by - ty) as f64;
            if lv == 0 {
                let sx = peak(zncc(&tv, norm, hs, gb, bx - 1, by), bs, zncc(&tv, norm, hs, gb, bx + 1, by));
                let sy = peak(zncc(&tv, norm, hs, gb, bx, by - 1), bs, zncc(&tv, norm, hs, gb, bx, by + 1));
                dx += sx;
                dy += sy;
            } else {
                dx *= 2.0;
                dy *= 2.0;
            }
        }
        out[ci * 3] = if ok { 1.0 } else { 0.0 };
        out[ci * 3 + 1] = dx;
        out[ci * 3 + 2] = dy;
    }
    0
}
