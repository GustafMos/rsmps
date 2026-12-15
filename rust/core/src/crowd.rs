//! One step of the Rearrange Pixels crowd, a straight port of `CrowdSimulator.advance` in src/engine/lib/rearrange-crowd.ts.
//! The JavaScript keeps its numbers in Float32Arrays but does every sum in f64; this does the same (f64 math, cast to f32 on
//! store, same order of operations) so the trajectories come out bit-identical.

fn hash01(i: i64) -> f64 {
    let mut h: u32 = ((i + 0x9e3779b9) as u32).wrapping_mul(0x85ebca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2ae35);
    h ^= h >> 16;
    h as f64 / 4294967296.0
}

// Math.max / Math.min of JavaScript: a NaN anywhere gives NaN.
fn jmax(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else if a > b { a } else { b }
}
fn jmin(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else if a < b { a } else { b }
}

/// Math.hypot(a, b) as V8 computes it (scaled, Kahan-summed), so the speed limit triggers on exactly the same pixels.
fn hypot2(a: f64, b: f64) -> f64 {
    if a.is_infinite() || b.is_infinite() {
        return f64::INFINITY;
    }
    if a.is_nan() || b.is_nan() {
        return f64::NAN;
    }
    let (aa, ab) = (a.abs(), b.abs());
    let max = if aa > ab { aa } else { ab };
    if max == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0;
    let mut comp = 0.0;
    for v in [aa, ab] {
        let n = v / max;
        let summand = n * n - comp;
        let prelim = sum + summand;
        comp = (prelim - sum) - summand;
        sum = prelim;
    }
    sum.sqrt() * max
}

fn bin(v: f32, size: usize) -> usize {
    let f = jmin((size - 1) as f64, jmax(0.0, (v as f64).floor()));
    f as usize
}

/// `base` points at 9 f32 arrays of `n` (x, y, vx, vy, ax, ay, tx, ty, kScale) followed by 2 i32 arrays of `n` (binHead, binNext).
#[no_mangle]
pub unsafe extern "C" fn rs_crowd_advance(base: *mut u8, n: u32, cols: u32, rows: u32, k: f64, damp: f64, push: f64, pushing: u32, max_s: f64) {
    let n = n as usize;
    let (cols, rows) = (cols as usize, rows as usize);
    let f = base as *mut f32;
    let x = std::slice::from_raw_parts_mut(f, n);
    let y = std::slice::from_raw_parts_mut(f.add(n), n);
    let vx = std::slice::from_raw_parts_mut(f.add(2 * n), n);
    let vy = std::slice::from_raw_parts_mut(f.add(3 * n), n);
    let ax = std::slice::from_raw_parts_mut(f.add(4 * n), n);
    let ay = std::slice::from_raw_parts_mut(f.add(5 * n), n);
    let tx = std::slice::from_raw_parts(f.add(6 * n), n);
    let ty = std::slice::from_raw_parts(f.add(7 * n), n);
    let ks = std::slice::from_raw_parts(f.add(8 * n), n);
    let bin_head = std::slice::from_raw_parts_mut(f.add(9 * n) as *mut i32, n);
    let bin_next = std::slice::from_raw_parts_mut(f.add(10 * n) as *mut i32, n);

    for i in 0..n {
        ax[i] = ((tx[i] as f64 - x[i] as f64) * k * ks[i] as f64) as f32;
        ay[i] = ((ty[i] as f64 - y[i] as f64) * k * ks[i] as f64) as f32;
    }
    if pushing != 0 {
        for b in bin_head.iter_mut() {
            *b = -1;
        }
        for i in 0..n {
            let b = bin(y[i], rows) * cols + bin(x[i], cols);
            bin_next[i] = bin_head[b];
            bin_head[b] = i as i32;
        }
        for i in 0..n {
            let bx = bin(x[i], cols);
            let by = bin(y[i], rows);
            let (xi, yi) = (x[i] as f64, y[i] as f64);
            let (mut axi, mut ayi) = (ax[i] as f64, ay[i] as f64);
            for oy in by.saturating_sub(1)..=(by + 1).min(rows - 1) {
                for ox in bx.saturating_sub(1)..=(bx + 1).min(cols - 1) {
                    let mut j = *bin_head.get_unchecked(oy * cols + ox);
                    while j >= 0 {
                        let ju = j as usize;
                        if ju > i {
                            let mut dx = xi - *x.get_unchecked(ju) as f64;
                            let mut dy = yi - *y.get_unchecked(ju) as f64;
                            let d2 = dx * dx + dy * dy;
                            if d2 < 1.0 {
                                let mut d = d2.sqrt();
                                if d < 1e-4 {
                                    let a = hash01(i as i64 * 7919 + ju as i64) * std::f64::consts::PI * 2.0;
                                    dx = a.cos();
                                    dy = a.sin();
                                    d = 0.0;
                                } else {
                                    dx /= d;
                                    dy /= d;
                                }
                                let fo = push * (1.0 - d);
                                // ax[i] is a Float32Array slot in the JS version: round after every add, like it does
                                axi = (axi + dx * fo) as f32 as f64;
                                ayi = (ayi + dy * fo) as f32 as f64;
                                *ax.get_unchecked_mut(ju) = (*ax.get_unchecked(ju) as f64 - dx * fo) as f32;
                                *ay.get_unchecked_mut(ju) = (*ay.get_unchecked(ju) as f64 - dy * fo) as f32;
                            }
                        }
                        j = *bin_next.get_unchecked(ju);
                    }
                }
            }
            ax[i] = axi as f32;
            ay[i] = ayi as f32;
        }
    }
    let (colsf, rowsf) = (cols as f64, rows as f64);
    for i in 0..n {
        let mut nvx = (vx[i] as f64 + ax[i] as f64) * damp;
        let mut nvy = (vy[i] as f64 + ay[i] as f64) * damp;
        let sp = hypot2(nvx, nvy);
        if sp > max_s {
            nvx *= max_s / sp;
            nvy *= max_s / sp;
        }
        let mut nx = x[i] as f64 + nvx;
        let mut ny = y[i] as f64 + nvy;
        if nx < 0.5 {
            nx = 1.0 - nx;
            nvx = nvx.abs() * 0.5;
        } else if nx > colsf - 0.5 {
            nx = 2.0 * colsf - 1.0 - nx;
            nvx = -nvx.abs() * 0.5;
        }
        if ny < 0.5 {
            ny = 1.0 - ny;
            nvy = nvy.abs() * 0.5;
        } else if ny > rowsf - 0.5 {
            ny = 2.0 * rowsf - 1.0 - ny;
            nvy = -nvy.abs() * 0.5;
        }
        vx[i] = nvx as f32;
        vy[i] = nvy as f32;
        x[i] = jmin(colsf - 0.5, jmax(0.5, nx)) as f32;
        y[i] = jmin(rowsf - 0.5, jmax(0.5, ny)) as f32;
    }
}
