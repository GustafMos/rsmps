//! One simulated frame of the cloth (all small steps and the pass over the links inside), a port of `Cloth.substep`, `aero` and
//! `collide` in src/engine/lib/cloth/solver.ts. Same f64 math in the same order, so the result is bit-identical to the JavaScript
//! version (it uses no sin/cos/exp/pow; `hypot` and `max`/`min` come from jsmath.rs). Wind, pin targets and collider packing stay in
//! JavaScript: they are worked out once per frame, not per small step.

use crate::jsmath::{hypot, jmax, jmin};

const AIR_DENSITY: f64 = 1.2;
const MAX_SPEED: f64 = 80.0;
const SLOT: usize = 12;
const MAX_COLLIDERS: usize = 24;

/// A pointer that indexes without bounds checks: `rs_cloth_step` checks every length and index once, before the loops, and the loops
/// are the hot part (the checks cost a measurable share of the frame).
#[derive(Clone, Copy)]
struct Raw<T>(*mut T);
impl<T> std::ops::Index<usize> for Raw<T> {
    type Output = T;
    #[inline(always)]
    fn index(&self, i: usize) -> &T {
        unsafe { &*self.0.add(i) }
    }
}
impl<T> std::ops::IndexMut<usize> for Raw<T> {
    #[inline(always)]
    fn index_mut(&mut self, i: usize) -> &mut T {
        unsafe { &mut *self.0.add(i) }
    }
}

fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

/// JavaScript's `Math.sign(v || 1)`: a zero or NaN counts as 1.
fn sign1(v: f64) -> f64 {
    if v == 0.0 || v.is_nan() { 1.0 } else if v > 0.0 { 1.0 } else { -1.0 }
}

fn rotate(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let [qx, qy, qz, qw] = q;
    let [vx, vy, vz] = v;
    let tx = 2.0 * (qy * vz - qz * vy);
    let ty = 2.0 * (qz * vx - qx * vz);
    let tz = 2.0 * (qx * vy - qy * vx);
    [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)]
}

/// JavaScript's ToInt32 (what `Math.imul` and `| 0` apply to a number).
fn to_i32(x: f64) -> i32 {
    if x > -2147483648.0 && x < 2147483648.0 {
        return x as i32; // the usual case: no remainder needed (and NaN falls through to 0 below)
    }
    if !x.is_finite() {
        return 0;
    }
    x.trunc().rem_euclid(4294967296.0) as u32 as i32
}

/// `hash` of src/engine/lib/cloth/noise.ts.
fn hash(ix: f64, iy: f64, iz: f64, seed: f64) -> f64 {
    let mut h = to_i32(ix).wrapping_mul(0x27d4eb2d) ^ to_i32(iy).wrapping_mul(0x165667b1) ^ to_i32(iz).wrapping_mul(0x9e3779b1u32 as i32) ^ to_i32(seed).wrapping_mul(0x85ebca6bu32 as i32);
    h = (h ^ ((h as u32) >> 15) as i32).wrapping_mul(0x2c1b3c6d);
    h = (h ^ ((h as u32) >> 12) as i32).wrapping_mul(0x297a2d39);
    h ^= ((h as u32) >> 15) as i32;
    (h as u32) as f64 / 4294967296.0
}

/// `noise3` of src/engine/lib/cloth/noise.ts (only arithmetic, so it agrees with JavaScript bit for bit).
fn noise3(x: f64, y: f64, z: f64, seed: f64) -> f64 {
    let fade = |t: f64| t * t * (3.0 - 2.0 * t);
    let (fx, fy, fz) = (x.floor(), y.floor(), z.floor());
    let (tx, ty, tz) = (fade(x - fx), fade(y - fy), fade(z - fz));
    // each corner is hashed once (the hash is a pure function, so this gives the same numbers as hashing it again and again)
    let h = |a: f64, b: f64, c: f64| hash(fx + a, fy + b, fz + c, seed);
    let (h000, h100, h010, h110) = (h(0.0, 0.0, 0.0), h(1.0, 0.0, 0.0), h(0.0, 1.0, 0.0), h(1.0, 1.0, 0.0));
    let (h001, h101, h011, h111) = (h(0.0, 0.0, 1.0), h(1.0, 0.0, 1.0), h(0.0, 1.0, 1.0), h(1.0, 1.0, 1.0));
    let x00 = h000 + (h100 - h000) * tx;
    let x10 = h010 + (h110 - h010) * tx;
    let x01 = h001 + (h101 - h001) * tx;
    let x11 = h011 + (h111 - h011) * tx;
    let y0 = x00 + (x10 - x00) * ty;
    let y1 = x01 + (x11 - x01) * ty;
    (y0 + (y1 - y0) * tz) * 2.0 - 1.0
}

struct Cloth {
    count: usize,
    n_links: usize,
    n_tris: usize,
    n_pins: usize,
    dt_base: f64,
    gravity: [f64; 3],
    damping: f64,
    air_drag: f64,
    air_lift: f64,
    margin: f64,
    mu: f64,
    pos: Raw<f64>,
    prev: Raw<f64>,
    vel: Raw<f64>,
    wind: Raw<f64>,
    w: Raw<f64>,
    la: Raw<i32>,
    lb: Raw<i32>,
    lrest: Raw<f64>,
    lstiff: Raw<f64>,
    tris: Raw<u32>,
    pins: Raw<i32>,
    pin_prev: Raw<f64>,
    pin_cur: Raw<f64>,
    col_count: usize,
    col_prev: Raw<f64>,
    col_cur: Raw<f64>,
    col_kind: Raw<i8>,
    col_now: Raw<f64>,
    col_move: Raw<f64>,
}

impl Cloth {
    /// `sampleWind` of solver.ts: the wind of this frame at every particle, from the positions at the start of the frame.
    /// `wd` is: on (1) or off (0), velocity x/y/z, gust, turbulence, seed, time.
    fn sample_wind(&mut self, wd: &[f64]) {
        if wd[0] == 0.0 {
            for k in 0..self.count * 3 {
                self.wind[k] = 0.0;
            }
            return;
        }
        let (vx, vy, vz, gust, turb, seed, t) = (wd[1], wd[2], wd[3], wd[4], wd[5], wd[6], wd[7]);
        let sp = hypot(&[vx, vy, vz]);
        let gust_k = 1.0 + gust * (0.75 * noise3(t * 0.45, 0.5, 0.5, seed) + 0.25 * noise3(t * 1.7, 3.1, 0.5, seed + 1.0));
        let g = jmax(0.0, gust_k);
        let tb = turb * sp * 0.9;
        for p in 0..self.count {
            let (x, y, z) = (self.pos[p * 3], self.pos[p * 3 + 1], self.pos[p * 3 + 2]);
            let (mut ox, mut oy, mut oz) = (vx * g, vy * g, vz * g);
            if tb > 0.0 {
                let f = 0.9;
                let ft = 1.6;
                ox += tb * noise3(x * f, y * f, z * f + t * ft, seed + 11.0);
                oy += tb * noise3(x * f + 7.3, y * f, z * f + t * ft, seed + 12.0);
                oz += tb * noise3(x * f, y * f + 3.7, z * f + t * ft + 5.1, seed + 13.0);
            }
            self.wind[p * 3] = ox;
            self.wind[p * 3 + 1] = oy;
            self.wind[p * 3 + 2] = oz;
        }
    }

    fn substep(&mut self, dt: f64, alpha: f64, d_alpha: f64) {
        let count = self.count;
        let [gx, gy, gz] = self.gravity;

        for c in 0..self.col_count {
            let o = c * SLOT;
            let a0 = alpha - d_alpha;
            for q in 0..SLOT {
                self.col_now[o + q] = lerp(self.col_prev[o + q], self.col_cur[o + q], alpha);
            }
            let kind = self.col_kind[c];
            let mv = c * 6;
            let dc = |idx: usize| lerp(self.col_prev[o + idx], self.col_cur[o + idx], alpha) - lerp(self.col_prev[o + idx], self.col_cur[o + idx], a0);
            if kind == 1 {
                let m = [dc(0), dc(1), dc(2), dc(3), dc(4), dc(5)];
                for q in 0..6 {
                    self.col_move[mv + q] = m[q];
                }
            } else if kind == 3 {
                for q in 0..6 {
                    self.col_move[mv + q] = 0.0;
                }
            } else {
                let m = [dc(0), dc(1), dc(2)];
                for q in 0..3 {
                    self.col_move[mv + q] = m[q];
                    self.col_move[mv + 3 + q] = m[q];
                }
            }
            if kind == 2 {
                let h = hypot(&[self.col_now[o + 6], self.col_now[o + 7], self.col_now[o + 8], self.col_now[o + 9]]);
                let l = if h == 0.0 || h.is_nan() { 1.0 } else { h };
                for q in 6..10 {
                    self.col_now[o + q] /= l;
                }
            }
        }

        if self.air_drag > 0.0 || self.air_lift > 0.0 {
            self.aero(dt);
        }

        let damp = jmax(0.0, 1.0 - self.damping * dt);
        for p in 0..count {
            let k = p * 3;
            self.prev[k] = self.pos[k];
            self.prev[k + 1] = self.pos[k + 1];
            self.prev[k + 2] = self.pos[k + 2];
            if self.w[p] == 0.0 {
                continue;
            }
            let mut vx = (self.vel[k] + gx * dt) * damp;
            let mut vy = (self.vel[k + 1] + gy * dt) * damp;
            let mut vz = (self.vel[k + 2] + gz * dt) * damp;
            // the exact (slow) length only matters above the limit, so skip it when the speed is clearly below
            let sq = vx * vx + vy * vy + vz * vz;
            let sp = if sq < 4900.0 { 0.0 } else { hypot(&[vx, vy, vz]) };
            if sp > MAX_SPEED {
                let f = MAX_SPEED / sp;
                vx *= f;
                vy *= f;
                vz *= f;
            }
            self.vel[k] = vx;
            self.vel[k + 1] = vy;
            self.vel[k + 2] = vz;
            self.pos[k] += vx * dt;
            self.pos[k + 1] += vy * dt;
            self.pos[k + 2] += vz * dt;
        }
        for q in 0..self.n_pins {
            let k = self.pins[q] as usize * 3;
            self.pos[k] = lerp(self.pin_prev[q * 3], self.pin_cur[q * 3], alpha);
            self.pos[k + 1] = lerp(self.pin_prev[q * 3 + 1], self.pin_cur[q * 3 + 1], alpha);
            self.pos[k + 2] = lerp(self.pin_prev[q * 3 + 2], self.pin_cur[q * 3 + 2], alpha);
        }

        for c in 0..self.n_links {
            let a = self.la[c] as usize;
            let b = self.lb[c] as usize;
            let wa = self.w[a];
            let wb = self.w[b];
            let ws = wa + wb;
            if ws == 0.0 {
                continue;
            }
            let ia = a * 3;
            let ib = b * 3;
            let dx = self.pos[ia] - self.pos[ib];
            let dy = self.pos[ia + 1] - self.pos[ib + 1];
            let dz = self.pos[ia + 2] - self.pos[ib + 2];
            let len = (dx * dx + dy * dy + dz * dz).sqrt();
            if len < 1e-12 {
                continue;
            }
            let st = self.lstiff[c];
            if st <= 0.0 {
                continue;
            }
            let cc = len - self.lrest[c];
            let dl = (-st * cc) / ws / len;
            self.pos[ia] += wa * dl * dx;
            self.pos[ia + 1] += wa * dl * dy;
            self.pos[ia + 2] += wa * dl * dz;
            self.pos[ib] -= wb * dl * dx;
            self.pos[ib + 1] -= wb * dl * dy;
            self.pos[ib + 2] -= wb * dl * dz;
        }

        if self.col_count > 0 {
            self.collide();
        }

        let inv = 1.0 / dt;
        for p in 0..count {
            let k = p * 3;
            self.vel[k] = (self.pos[k] - self.prev[k]) * inv;
            self.vel[k + 1] = (self.pos[k + 1] - self.prev[k + 1]) * inv;
            self.vel[k + 2] = (self.pos[k + 2] - self.prev[k + 2]) * inv;
        }
    }

    fn aero(&mut self, dt: f64) {
        let cd = 0.5 * AIR_DENSITY * self.air_drag;
        let cl = 0.5 * AIR_DENSITY * self.air_lift;
        let (pos, mut vel, wind, w) = (self.pos, self.vel, self.wind, self.w);
        let mut t = 0;
        while t < self.n_tris * 3 {
            let (ta, tb, tc) = (self.tris[t] as usize, self.tris[t + 1] as usize, self.tris[t + 2] as usize);
            t += 3;
            let (a, b, c) = (ta * 3, tb * 3, tc * 3);
            let e1x = pos[b] - pos[a];
            let e1y = pos[b + 1] - pos[a + 1];
            let e1z = pos[b + 2] - pos[a + 2];
            let e2x = pos[c] - pos[a];
            let e2y = pos[c + 1] - pos[a + 1];
            let e2z = pos[c + 2] - pos[a + 2];
            let mut nx = e1y * e2z - e1z * e2y;
            let mut ny = e1z * e2x - e1x * e2z;
            let mut nz = e1x * e2y - e1y * e2x;
            let l2 = (nx * nx + ny * ny + nz * nz).sqrt();
            if l2 < 1e-14 {
                continue;
            }
            nx /= l2;
            ny /= l2;
            nz /= l2;
            let area = l2 * 0.5;
            let rx = (vel[a] + vel[b] + vel[c] - wind[a] - wind[b] - wind[c]) / 3.0;
            let ry = (vel[a + 1] + vel[b + 1] + vel[c + 1] - wind[a + 1] - wind[b + 1] - wind[c + 1]) / 3.0;
            let rz = (vel[a + 2] + vel[b + 2] + vel[c + 2] - wind[a + 2] - wind[b + 2] - wind[c + 2]) / 3.0;
            let vn = rx * nx + ry * ny + rz * nz;
            let vt = jmax(0.0, rx * rx + ry * ry + rz * rz - vn * vn).sqrt();
            let mut f = (-area * (cd * vn.abs() + cl * vt) * vn) / 3.0;
            let (wa, wb, wc) = (w[ta], w[tb], w[tc]);
            let dvn = f.abs() * dt * (wa + wb + wc) / 3.0;
            if dvn > 0.5 * vn.abs() {
                f *= (0.5 * vn.abs()) / dvn;
            }
            let fx = f * nx * dt;
            let fy = f * ny * dt;
            let fz = f * nz * dt;
            vel[a] += fx * wa;
            vel[a + 1] += fy * wa;
            vel[a + 2] += fz * wa;
            vel[b] += fx * wb;
            vel[b + 1] += fy * wb;
            vel[b + 2] += fz * wb;
            vel[c] += fx * wc;
            vel[c + 1] += fy * wc;
            vel[c + 2] += fz * wc;
        }
    }

    fn collide(&mut self) {
        let margin = self.margin;
        let mu = self.mu;
        for c in 0..self.col_count {
            let o = c * SLOT;
            let mv = c * 6;
            let kind = self.col_kind[c];
            for p in 0..self.count {
                if self.w[p] == 0.0 {
                    continue;
                }
                let k = p * 3;
                let (px, py, pz) = (self.pos[k], self.pos[k + 1], self.pos[k + 2]);
                let cn = self.col_now;
                let (nx, ny, nz, pen, mx, my, mz);
                if kind == 0 || kind == 1 {
                    let (mut cx, mut cy, mut cz) = (cn[o], cn[o + 1], cn[o + 2]);
                    let mut r = cn[o + 3];
                    let mut tt = 0.0;
                    if kind == 1 {
                        let bx = cn[o + 3] - cx;
                        let by = cn[o + 4] - cy;
                        let bz = cn[o + 5] - cz;
                        r = cn[o + 6];
                        let bb = bx * bx + by * by + bz * bz;
                        tt = if bb > 1e-12 { jmin(1.0, jmax(0.0, ((px - cx) * bx + (py - cy) * by + (pz - cz) * bz) / bb)) } else { 0.0 };
                        cx += bx * tt;
                        cy += by * tt;
                        cz += bz * tt;
                    }
                    let dx = px - cx;
                    let dy = py - cy;
                    let dz = pz - cz;
                    let d2 = dx * dx + dy * dy + dz * dz;
                    let rr = r + margin;
                    if d2 >= rr * rr {
                        continue;
                    }
                    let d = d2.sqrt();
                    if d > 1e-9 {
                        nx = dx / d;
                        ny = dy / d;
                        nz = dz / d;
                    } else {
                        nx = 0.0;
                        ny = 1.0;
                        nz = 0.0;
                    }
                    pen = rr - d;
                    mx = lerp(self.col_move[mv], self.col_move[mv + 3], tt);
                    my = lerp(self.col_move[mv + 1], self.col_move[mv + 4], tt);
                    mz = lerp(self.col_move[mv + 2], self.col_move[mv + 5], tt);
                } else if kind == 3 {
                    let dist = px * cn[o] + py * cn[o + 1] + pz * cn[o + 2] - cn[o + 3];
                    if dist >= margin {
                        continue;
                    }
                    nx = cn[o];
                    ny = cn[o + 1];
                    nz = cn[o + 2];
                    pen = margin - dist;
                    mx = 0.0;
                    my = 0.0;
                    mz = 0.0;
                } else {
                    let (qx, qy, qz, qw) = (cn[o + 6], cn[o + 7], cn[o + 8], cn[o + 9]);
                    let rx = px - cn[o];
                    let ry = py - cn[o + 1];
                    let rz = pz - cn[o + 2];
                    let l = rotate([-qx, -qy, -qz, qw], [rx, ry, rz]);
                    let (lx, ly, lz) = (l[0], l[1], l[2]);
                    let (hx, hy, hz) = (cn[o + 3], cn[o + 4], cn[o + 5]);
                    let ex = lx.abs() - hx;
                    let ey = ly.abs() - hy;
                    let ez = lz.abs() - hz;
                    let ox = jmax(ex, 0.0);
                    let oy = jmax(ey, 0.0);
                    let oz = jmax(ez, 0.0);
                    let outside = (ox * ox + oy * oy + oz * oz).sqrt();
                    let sdf;
                    let (mut bx, mut by, mut bz) = (0.0, 0.0, 0.0);
                    if outside > 0.0 {
                        sdf = outside;
                        bx = (ox / outside) * sign1(lx);
                        by = (oy / outside) * sign1(ly);
                        bz = (oz / outside) * sign1(lz);
                    } else {
                        sdf = jmax(jmax(ex, ey), ez);
                        if ex >= ey && ex >= ez {
                            bx = sign1(lx);
                        } else if ey >= ez {
                            by = sign1(ly);
                        } else {
                            bz = sign1(lz);
                        }
                    }
                    if sdf >= margin {
                        continue;
                    }
                    pen = margin - sdf;
                    let n = rotate([qx, qy, qz, qw], [bx, by, bz]);
                    nx = n[0];
                    ny = n[1];
                    nz = n[2];
                    mx = self.col_move[mv];
                    my = self.col_move[mv + 1];
                    mz = self.col_move[mv + 2];
                }
                self.pos[k] = px + nx * pen;
                self.pos[k + 1] = py + ny * pen;
                self.pos[k + 2] = pz + nz * pen;
                if mu > 0.0 {
                    let rx = self.pos[k] - self.prev[k] - mx;
                    let ry = self.pos[k + 1] - self.prev[k + 1] - my;
                    let rz = self.pos[k + 2] - self.prev[k + 2] - mz;
                    let rn = rx * nx + ry * ny + rz * nz;
                    let tx = rx - rn * nx;
                    let ty = ry - rn * ny;
                    let tz = rz - rn * nz;
                    let tl = (tx * tx + ty * ty + tz * tz).sqrt();
                    if tl > 1e-12 {
                        let cut = jmin(tl, mu * pen) / tl;
                        self.pos[k] -= tx * cut;
                        self.pos[k + 1] -= ty * cut;
                        self.pos[k + 2] -= tz * cut;
                    }
                }
            }
        }
    }
}

/// Runs `sub` small steps of one frame. `u` holds 6 counts then pointers (see `cloth_core` in solver.ts for the order), `f` holds
/// dt, gravity x/y/z, damping, air drag, air lift, thickness, friction, then the 8 wind numbers of `sample_wind`. `pos` and `vel` are read and written; everything else is read
/// (`prev`, `col_now` and `col_move` are scratch). Returns 0, or -1 when the counts are not usable (the caller then keeps JavaScript).
#[no_mangle]
pub unsafe extern "C" fn rs_cloth_step(u: *const u32, f: *const f64) -> i32 {
    let u = std::slice::from_raw_parts(u, 24);
    let f = std::slice::from_raw_parts(f, 17);
    let (count, nlinks, ntris, npins, col_count, sub) = (u[0] as usize, u[1] as usize, u[2] as usize, u[3] as usize, u[4] as usize, u[5] as usize);
    if col_count > MAX_COLLIDERS || sub == 0 || count == 0 {
        return -1;
    }
    let p = |i: usize| u[i] as usize;
    let la = std::slice::from_raw_parts(p(11) as *const i32, nlinks);
    let lb = std::slice::from_raw_parts(p(12) as *const i32, nlinks);
    let pins = std::slice::from_raw_parts(p(16) as *const i32, npins);
    let tris = std::slice::from_raw_parts(p(15) as *const u32, ntris * 3);
    if la.iter().chain(lb.iter()).any(|&i| i < 0 || i as usize >= count)
        || pins.iter().any(|&i| i < 0 || i as usize >= count)
        || tris.iter().any(|&i| i as usize >= count)
    {
        return -1;
    }
    let r = |i: usize| p(i) as *mut f64;
    let mut cloth = Cloth {
        count,
        n_links: nlinks,
        n_tris: ntris,
        n_pins: npins,
        dt_base: f[0],
        gravity: [f[1], f[2], f[3]],
        damping: f[4],
        air_drag: f[5],
        air_lift: f[6],
        margin: f[7],
        mu: f[8],
        pos: Raw(r(6)),
        prev: Raw(r(7)),
        vel: Raw(r(8)),
        wind: Raw(r(9)),
        w: Raw(r(10)),
        la: Raw(p(11) as *mut i32),
        lb: Raw(p(12) as *mut i32),
        lrest: Raw(r(13)),
        lstiff: Raw(r(14)),
        tris: Raw(p(15) as *mut u32),
        pins: Raw(p(16) as *mut i32),
        pin_prev: Raw(r(17)),
        pin_cur: Raw(r(18)),
        col_count,
        col_prev: Raw(r(19)),
        col_cur: Raw(r(20)),
        col_kind: Raw(p(21) as *mut i8),
        col_now: Raw(r(22)),
        col_move: Raw(r(23)),
    };
    cloth.sample_wind(&f[9..17]);
    let dt = cloth.dt_base;
    for k in 0..sub {
        cloth.substep(dt, (k + 1) as f64 / sub as f64, 1.0 / sub as f64);
    }
    0
}
