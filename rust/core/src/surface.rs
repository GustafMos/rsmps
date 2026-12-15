//! World-space triangle soup of one model part, a port of the per-part loops of `surfaceTriangles` in
//! src/engine/lib/scatter-surface.ts (same f64 math, f32 stores, same order, so the output is bit-identical).

use crate::jsmath::{hypot, jmax, jmin};

fn norm3(x: f64, y: f64, z: f64) -> [f64; 3] {
    let l = hypot(&[x, y, z]);
    if l > 1e-12 {
        [x / l, y / l, z / l]
    } else {
        [0.0, 1.0, 0.0]
    }
}

/// `m` is 16 f64 (column-major), `nm` 9 f64. `wp`/`wn` are scratch (3 f32 per vertex). `pos`/`nrm` get 9 f32 per triangle,
/// `cum` one f64 per triangle (running area, starting from `total_in`). `bounds` is 6 f64 (min xyz, max xyz), updated.
/// Returns the new running area, or -1 when an index is out of range (the caller then keeps the JavaScript version).
#[no_mangle]
pub unsafe extern "C" fn rs_surface_part(
    p: *const f32, n: *const f32, idx: *const u32, vcount: u32, tcount: u32,
    m: *const f64, nm: *const f64,
    wp: *mut f32, wn: *mut f32, pos: *mut f32, nrm: *mut f32, cum: *mut f64, bounds: *mut f64, total_in: f64,
) -> f64 {
    let (vc, tc) = (vcount as usize, tcount as usize);
    let p = std::slice::from_raw_parts(p, vc * 3);
    let n = std::slice::from_raw_parts(n, vc * 3);
    let idx = std::slice::from_raw_parts(idx, tc * 3);
    let m = std::slice::from_raw_parts(m, 16);
    let nm = std::slice::from_raw_parts(nm, 9);
    let wp = std::slice::from_raw_parts_mut(wp, vc * 3);
    let wn = std::slice::from_raw_parts_mut(wn, vc * 3);
    let pos = std::slice::from_raw_parts_mut(pos, tc * 9);
    let nrm = std::slice::from_raw_parts_mut(nrm, tc * 9);
    let cum = std::slice::from_raw_parts_mut(cum, tc);
    let bounds = std::slice::from_raw_parts_mut(bounds, 6);
    if idx.iter().any(|&i| i as usize >= vc) {
        return -1.0;
    }
    for v in 0..vc {
        let (x, y, z) = (p[v * 3] as f64, p[v * 3 + 1] as f64, p[v * 3 + 2] as f64);
        wp[v * 3] = (m[0] * x + m[4] * y + m[8] * z + m[12]) as f32;
        wp[v * 3 + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) as f32;
        wp[v * 3 + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) as f32;
        let (nx, ny, nz) = (n[v * 3] as f64, n[v * 3 + 1] as f64, n[v * 3 + 2] as f64);
        let q = norm3(nm[0] * nx + nm[1] * ny + nm[2] * nz, nm[3] * nx + nm[4] * ny + nm[5] * nz, nm[6] * nx + nm[7] * ny + nm[8] * nz);
        wn[v * 3] = q[0] as f32;
        wn[v * 3 + 1] = q[1] as f32;
        wn[v * 3 + 2] = q[2] as f32;
        for r in 0..3 {
            bounds[r] = jmin(bounds[r], wp[v * 3 + r] as f64);
            bounds[3 + r] = jmax(bounds[3 + r], wp[v * 3 + r] as f64);
        }
    }
    let mut total = total_in;
    for k in 0..tc {
        let (a, b, c) = (idx[k * 3] as usize, idx[k * 3 + 1] as usize, idx[k * 3 + 2] as usize);
        for r in 0..3 {
            pos[k * 9 + r] = wp[a * 3 + r];
            pos[k * 9 + 3 + r] = wp[b * 3 + r];
            pos[k * 9 + 6 + r] = wp[c * 3 + r];
            nrm[k * 9 + r] = wn[a * 3 + r];
            nrm[k * 9 + 3 + r] = wn[b * 3 + r];
            nrm[k * 9 + 6 + r] = wn[c * 3 + r];
        }
        let t = k * 9;
        let ux = pos[t + 3] as f64 - pos[t] as f64;
        let uy = pos[t + 4] as f64 - pos[t + 1] as f64;
        let uz = pos[t + 5] as f64 - pos[t + 2] as f64;
        let vx = pos[t + 6] as f64 - pos[t] as f64;
        let vy = pos[t + 7] as f64 - pos[t + 1] as f64;
        let vz = pos[t + 8] as f64 - pos[t + 2] as f64;
        total += 0.5 * hypot(&[uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
        cum[k] = total;
    }
    total
}
