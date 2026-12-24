/**
 * The television sets of TV Wall, built in code: lofted rounded rectangles (real bevels with smooth normals) and bent tubes,
 * merged into one vertex list per set. A vertex is position, normal, colour and a material number (10 floats).
 */
export const FLOATS = 10;

/** w h d: cabinet. s: screen width, height, centre x, centre y from the cabinet's centre. */
export interface Model {
  w: number;
  h: number;
  d: number;
  s: [number, number, number, number];
}
export const MODELS = {
  trin: { w: 1.16, h: 0.94, d: 0.92, s: [0.9, 0.675, 0, 0.07] },
  wide: { w: 1.4, h: 0.92, d: 0.7, s: [1.02, 0.62, 0, 0.05] },
  wood: { w: 1.3, h: 0.94, d: 0.8, s: [0.86, 0.65, -0.15, 0.04] },
  port: { w: 0.9, h: 0.76, d: 0.7, s: [0.68, 0.51, 0, 0.04] },
  combo: { w: 1.06, h: 1.0, d: 0.84, s: [0.86, 0.645, 0, 0.12] },
  cube: { w: 1.02, h: 0.92, d: 0.96, s: [0.78, 0.585, 0, 0.07] },
  toy: { w: 0.98, h: 0.9, d: 0.74, s: [0.7, 0.525, -0.06, 0.05] },
} satisfies Record<string, Model>;
export type Kind = keyof typeof MODELS;
export const KINDS = Object.keys(MODELS) as Kind[];

export const MAT = { plastic: 0, gloss: 1, bezel: 2, grille: 3, chrome: 4, led: 5, wood: 6, silver: 7, back: 8, rubber: 9 };

type Vec = [number, number, number];
/** hw, hh, corner radius, z, centre x, centre y. */
type Ring = [number, number, number, number, number?, number?];

const N = 7; // points per corner
function ring(out: number[], [hw, hh, rad, z, cx = 0, cy = 0]: Ring): void {
  const r = Math.max(0.0005, Math.min(rad, hw, hh));
  const c = [[hw - r, hh - r, 0], [-(hw - r), hh - r, 1], [-(hw - r), -(hh - r), 2], [hw - r, -(hh - r), 3]];
  for (const [x, y, q] of c)
    for (let i = 0; i < N; i++) {
      const a = ((q + i / (N - 1)) * Math.PI) / 2;
      out.push(cx + x + Math.cos(a) * r, cy + y + Math.sin(a) * r, z);
    }
}

export function rgb(hex: string): Vec {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Smooth normals of an indexed mesh, weighted by area. */
export function normals(p: ArrayLike<number>, idx: ArrayLike<number>): Float32Array {
  const out = new Float32Array(p.length);
  const at = (i: number): Vec => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const n = cross(sub(at(c), at(b)), sub(at(a), at(b)));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) out[v * 3 + k] += n[k];
  }
  for (let i = 0; i < out.length; i += 3) out.set(norm([out[i], out[i + 1], out[i + 2]]), i);
  return out;
}

/** A tube along a smooth (centripetal) curve through `pts`. */
function tubeMesh(pts: Vec[], radius: number, segments: number): { p: number[]; n: number[]; idx: number[] } {
  const ctrl: Vec[] = [sub(pts[0], sub(pts[1], pts[0])), ...pts, sub(pts[pts.length - 1], sub(pts[pts.length - 2], pts[pts.length - 1]))];
  const fine: Vec[] = [];
  for (let s = 1; s < ctrl.length - 2; s++) {
    const [p0, p1, p2, p3] = [ctrl[s - 1], ctrl[s], ctrl[s + 1], ctrl[s + 2]];
    const gap = (a: Vec, b: Vec) => Math.max(1e-4, Math.sqrt(Math.hypot(...sub(a, b))));
    const [d0, d1, d2] = [gap(p0, p1), gap(p1, p2), gap(p2, p3)];
    for (let i = s === 1 ? 0 : 1; i <= 24; i++) {
      const t = i / 24;
      const out: number[] = [];
      for (let k = 0; k < 3; k++) {
        const t1 = ((p1[k] - p0[k]) / d0 - (p2[k] - p0[k]) / (d0 + d1) + (p2[k] - p1[k]) / d1) * d1;
        const t2 = ((p2[k] - p1[k]) / d1 - (p3[k] - p1[k]) / (d1 + d2) + (p3[k] - p2[k]) / d2) * d1;
        out.push(p1[k] + t1 * t + (-3 * p1[k] + 3 * p2[k] - 2 * t1 - t2) * t * t + (2 * p1[k] - 2 * p2[k] + t1 + t2) * t * t * t);
      }
      fine.push(out as Vec);
    }
  }
  const len = [0];
  for (let i = 1; i < fine.length; i++) len.push(len[i - 1] + Math.hypot(...sub(fine[i], fine[i - 1])));
  const at = (d: number): Vec => {
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const f = (d - len[i - 1]) / Math.max(1e-9, len[i] - len[i - 1]);
    return [0, 1, 2].map((k) => fine[i - 1][k] + (fine[i][k] - fine[i - 1][k]) * f) as Vec;
  };
  const total = len[len.length - 1];
  const p: number[] = [];
  const n: number[] = [];
  const idx: number[] = [];
  let side: Vec | null = null;
  const R = 6;
  for (let s = 0; s <= segments; s++) {
    const d = (s / segments) * total;
    const tan = norm(sub(at(Math.min(total, d + 0.002)), at(Math.max(0, d - 0.002))));
    if (!side) side = norm(cross(tan, Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    else {
      const along: number = side[0] * tan[0] + side[1] * tan[1] + side[2] * tan[2];
      side = norm([side[0] - tan[0] * along, side[1] - tan[1] * along, side[2] - tan[2] * along]);
    }
    const up = cross(tan, side);
    const c = at(d);
    for (let j = 0; j <= R; j++) {
      const a = (j / R) * Math.PI * 2;
      const dir: Vec = [0, 1, 2].map((k) => Math.cos(a) * side![k] + Math.sin(a) * up[k]) as Vec;
      n.push(...dir);
      p.push(c[0] + dir[0] * radius, c[1] + dir[1] * radius, c[2] + dir[2] * radius);
    }
  }
  for (let s = 0; s < segments; s++)
    for (let j = 0; j < R; j++) {
      const a = s * (R + 1) + j;
      const b = a + R + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  return { p, n, idx };
}

export class Builder {
  v: number[] = [];

  private add(p: ArrayLike<number>, n: ArrayLike<number>, idx: ArrayLike<number>, color: string, mat: number): void {
    const c = rgb(color);
    for (let i = 0; i < idx.length; i++) {
      const j = idx[i] * 3;
      this.v.push(p[j], p[j + 1], p[j + 2], n[j], n[j + 1], n[j + 2], c[0], c[1], c[2], mat);
    }
  }

  /** Skin a series of rounded rectangles; cap closes the last one. */
  loft(rings: Ring[], color: string, mat: number, cap = false): void {
    const pts: number[] = [];
    const idx: number[] = [];
    const K = N * 4;
    for (const r of rings) ring(pts, r);
    for (let s = 0; s < rings.length - 1; s++)
      for (let i = 0; i < K; i++) {
        const a = s * K + i;
        const b = s * K + ((i + 1) % K);
        idx.push(a, b, b + K, a, b + K, a + K);
      }
    this.add(pts, normals(pts, idx), idx, color, mat);
    if (!cap) return;
    const last = rings[rings.length - 1];
    const cp: number[] = [];
    const ci: number[] = [];
    ring(cp, last);
    cp.push(last[4] ?? 0, last[5] ?? 0, last[3]);
    for (let i = 0; i < K; i++) ci.push(K, i, (i + 1) % K);
    this.add(cp, normals(cp, ci), ci, color, mat);
  }

  /** A bevelled slab facing +z, from z0 to z1. */
  slab(cx: number, cy: number, w: number, h: number, r: number, z0: number, z1: number, color: string, mat: number, bev = 0.012): void {
    const hw = w / 2;
    const hh = h / 2;
    this.loft([[hw, hh, r, z0, cx, cy], [hw, hh, r, z1 - bev, cx, cy], [hw - bev * 0.3, hh - bev * 0.3, r, z1 - bev * 0.3, cx, cy], [hw - bev, hh - bev, r, z1, cx, cy]], color, mat, true);
  }

  knob(x: number, y: number, r: number, z: number, len: number, color: string, mat: number): void {
    this.loft([[r, r, r, z, x, y], [r, r, r, z + len * 0.8, x, y], [r * 0.82, r * 0.82, r, z + len, x, y]], color, mat, true);
    this.slab(x, y + r * 0.35, r * 0.18, r * 0.8, r * 0.09, z + len - 0.004, z + len + 0.006, '#161616', MAT.plastic, 0.003);
  }

  tube(points: Vec[], r: number, color: string, mat: number, segments = 24): void {
    const g = tubeMesh(points, r, segments);
    this.add(g.p, g.n, g.idx, color, mat);
  }

  /** Another builder's vertices, turned (y, then x, then z) and moved. */
  place(other: Builder, at: Vec, rx: number, ry: number, rz: number): void {
    const m = poseMatrix(at, rx, ry, rz);
    const o = other.v;
    for (let i = 0; i < o.length; i += FLOATS) {
      const [x, y, z, a, b, c] = [o[i], o[i + 1], o[i + 2], o[i + 3], o[i + 4], o[i + 5]];
      this.v.push(
        m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14],
        m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c,
        o[i + 6], o[i + 7], o[i + 8], o[i + 9],
      );
    }
  }
}

/** Column-major model matrix: translate * Ry * Rx * Rz. */
export function poseMatrix(at: readonly [number, number, number], rx: number, ry: number, rz: number): Float32Array {
  const [a, b] = [Math.cos(rx), Math.sin(rx)];
  const [c, d] = [Math.cos(ry), Math.sin(ry)];
  const [e, f] = [Math.cos(rz), Math.sin(rz)];
  return new Float32Array([
    c * e + d * b * f, a * f, -d * e + c * b * f, 0,
    -c * f + d * b * e, a * e, d * f + c * b * e, 0,
    d * a, -b, c * a, 0,
    at[0], at[1], at[2], 1,
  ]);
}

const COLORS: Record<Kind, [string, string]> = {
  trin: ['#17171a', '#2b2a2e'], wide: ['#aeb1b6', '#8b8f96'], wood: ['#7a4524', '#4e2a17'], port: ['#c8341f', '#e8b51b'],
  combo: ['#e4e0d4', '#c9c6bd'], cube: ['#4a4d52', '#6a6e74'], toy: ['#ef7fa8', '#2fb8ae'],
};
/** The cabinet colour round an open tube. */
export const BODY: Record<Kind, [string, string]> = {
  trin: ['#2a2a30', '#3a3940'], wide: ['#9a9da4', '#83878f'], wood: ['#8a5129', '#5c331b'], port: ['#c8341f', '#d9a516'],
  combo: ['#cfcbc0', '#bdbab1'], cube: ['#55585e', '#73777d'], toy: ['#e2759c', '#27a69d'],
};

export function tvGeometry(kind: Kind, col = 0): Float32Array {
  const M = MODELS[kind] as Model;
  const b = new Builder();
  const { w, h, d } = M;
  const hw = w / 2;
  const hh = h / 2;
  const [sw, sh, sx, sy] = M.s;
  const body = COLORS[kind][col % 2];
  const R = { trin: 0.055, wide: 0.075, wood: 0.04, port: 0.13, combo: 0.06, cube: 0.025, toy: 0.22 }[kind];
  const mat = { trin: MAT.gloss, wide: MAT.silver, wood: MAT.wood, port: MAT.gloss, combo: MAT.plastic, cube: MAT.plastic, toy: MAT.gloss }[kind];
  const foot = kind === 'toy' || kind === 'wood' ? 0.035 : 0.014;
  const bh = hh - foot / 2; // the shell sits on little feet
  const by = foot / 2;
  for (const fx of [-1, 1]) for (const fz of [-0.06, -d * 0.45]) b.slab(fx * (hw - 0.14), -hh + foot / 2, 0.09, foot + 0.012, 0.01, fz - 0.07, fz, '#0c0c0c', MAT.rubber, 0.004);

  // front shell: side wall, a generous bevel, the front face, then the dark throat down to the glass
  const bev = kind === 'toy' ? 0.07 : kind === 'port' ? 0.05 : kind === 'cube' ? 0.016 : 0.032;
  const depth = -Math.min(0.27, d * 0.36);
  b.loft(
    [
      [hw, bh, R, depth, 0, by], [hw, bh, R, -bev, 0, by],
      [hw - bev * 0.08, bh - bev * 0.08, R, -bev * 0.6, 0, by], [hw - bev * 0.3, bh - bev * 0.3, R, -bev * 0.28, 0, by],
      [hw - bev * 0.62, bh - bev * 0.62, R, -bev * 0.06, 0, by], [hw - bev, bh - bev, R, 0, 0, by],
    ],
    body, mat,
  );
  const lip = 0.028;
  const sr = kind === 'toy' ? 0.11 : 0.045;
  b.loft([[hw - bev, bh - bev, R, 0, 0, by], [sw / 2 + lip + 0.016, sh / 2 + lip + 0.016, sr + lip, 0, sx, sy]], body, mat);
  const trim: [string, number] = kind === 'wood' || kind === 'toy' ? ['#c9c2b0', MAT.chrome] : kind === 'wide' ? ['#3a3d43', MAT.gloss] : [body, mat];
  b.loft([[sw / 2 + lip + 0.016, sh / 2 + lip + 0.016, sr + lip, 0, sx, sy], [sw / 2 + lip + 0.008, sh / 2 + lip + 0.008, sr + lip, 0.01, sx, sy], [sw / 2 + lip, sh / 2 + lip, sr + lip, 0, sx, sy]], trim[0], trim[1]);
  b.loft([[sw / 2 + lip, sh / 2 + lip, sr + lip, 0, sx, sy], [sw / 2 - 0.004, sh / 2 - 0.004, sr, -0.058, sx, sy]], '#08080a', MAT.bezel);
  // shell back face and the tapering tube housing
  const bk = kind === 'wood' ? '#3a2416' : kind === 'cube' ? body : '#141416';
  b.loft([[hw, bh, R, depth, 0, by], [hw * 0.9, bh * 0.9, R, depth - 0.012, 0, by]], body, mat);
  b.loft(
    [
      [hw * 0.5, bh * 0.52, 0.09, -d, 0, -bh * 0.18], [hw * 0.62, bh * 0.66, 0.1, -d * 0.82, 0, -bh * 0.1],
      [hw * 0.84, bh * 0.84, 0.09, -d * 0.55, 0, by * 0.5], [hw * 0.9, bh * 0.9, R, depth - 0.012, 0, by],
    ],
    bk, MAT.back,
  );
  b.loft([[hw * 0.5, bh * 0.52, 0.09, -d, 0, -bh * 0.18], [hw * 0.3, bh * 0.3, 0.06, -d - 0.04, 0, -bh * 0.2]], bk, MAT.back, true);

  const low = (-hh + foot + (sy - sh / 2 - lip)) / 2; // middle of the chin
  const chin = sy - sh / 2 - lip - (-hh + foot);
  const led = (x: number, y: number, c = '#ff3a2a') => b.slab(x, y, 0.022, 0.022, 0.011, -0.01, 0.01, c, MAT.led, 0.004);
  const keys = (x: number, y: number, n: number, bw: number, c = '#2a2a2d', m = MAT.gloss) => {
    for (let i = 0; i < n; i++) b.slab(x + i * (bw + 0.012), y, bw, 0.028, 0.009, -0.01, 0.016, c, m, 0.006);
  };

  if (kind === 'trin') {
    b.slab(0, low, w * 0.62, chin * 0.52, 0.02, -0.02, 0.006, '#0d0d0f', MAT.grille, 0.004);
    keys(hw - 0.29, low, 4, 0.036);
    led(hw - 0.085, low, '#35ff7a');
    b.slab(-hw + 0.13, low, 0.1, 0.045, 0.02, -0.01, 0.012, '#8d9098', MAT.chrome, 0.006);
  } else if (kind === 'wide') {
    const gw = hw - sw / 2 - lip - 0.07;
    for (const s of [-1, 1]) {
      b.slab(s * (hw - 0.045 - gw / 2), 0.012, gw, h * 0.76, gw * 0.45, -0.02, 0.014, '#6d7178', MAT.grille, 0.008);
      b.knob(s * (hw - 0.045 - gw / 2), -hh * 0.55, gw * 0.3, 0.008, 0.012, '#3b3e44', MAT.gloss);
    }
    keys(-0.12, low + 0.005, 5, 0.04, '#c9ccd2', MAT.chrome);
    led(0.2, low + 0.005, '#4aa8ff');
  } else if (kind === 'wood') {
    const px = (sx + sw / 2 + lip + hw) / 2;
    const pw = hw - (sx + sw / 2 + lip) - 0.07;
    b.slab(px, by, pw + 0.03, h * 0.78, 0.02, -0.02, 0.008, '#b9b1a0', MAT.silver, 0.006);
    b.knob(px, hh * 0.52, pw * 0.3, 0.008, 0.06, '#d8d2c4', MAT.chrome);
    b.knob(px, hh * 0.14, pw * 0.3, 0.008, 0.06, '#d8d2c4', MAT.chrome);
    b.slab(px, -hh * 0.36, pw, h * 0.3, 0.012, -0.02, 0.016, '#3b2c1d', MAT.grille, 0.004);
    led(px, -hh * 0.62, '#ffb02e');
  } else if (kind === 'port') {
    keys(-0.16, low, 3, 0.05, '#efe9dc', MAT.gloss);
    led(0.14, low);
    b.knob(hw - 0.14, low, 0.038, 0, 0.035, '#e9e4d6', MAT.chrome);
    const top = hh - 0.02;
    b.tube([[-0.24, top, -0.22], [-0.21, top + 0.1, -0.22], [0, top + 0.125, -0.22], [0.21, top + 0.1, -0.22], [0.24, top, -0.22]], 0.024, '#222226', MAT.gloss);
    for (const s of [-1, 1]) {
      b.tube([[s * 0.04, top, -0.48], [s * 0.22, top + 0.26, -0.52], [s * 0.4, top + 0.52, -0.56]], 0.0065, '#cfd4da', MAT.chrome, 6);
      b.slab(s * 0.405, top + 0.53, 0.03, 0.03, 0.015, -0.575, -0.545, '#cfd4da', MAT.chrome, 0.008);
    }
  } else if (kind === 'combo') {
    const y = low + chin * 0.16;
    b.slab(-0.05, y, 0.6, 0.085, 0.012, -0.02, 0.01, '#c2beb2', MAT.plastic, 0.006);
    b.slab(-0.05, y, 0.54, 0.05, 0.006, -0.02, 0.012, '#050505', MAT.bezel, 0.002);
    keys(-0.3, y - chin * 0.36, 6, 0.05, '#8b887f', MAT.plastic);
    led(0.24, y - chin * 0.36, '#35ff7a');
    b.slab(hw - 0.16, y, 0.14, chin * 0.6, 0.02, -0.02, 0.006, '#b7b3a8', MAT.grille, 0.004);
  } else if (kind === 'cube') {
    for (const s of [-1, 1]) {
      const x = s * (hw - 0.065);
      b.tube([[x, hh * 0.62, -0.01], [x, hh * 0.56, 0.07], [x, 0, 0.078], [x, -hh * 0.56, 0.07], [x, -hh * 0.62, -0.01]], 0.019, '#d5d9de', MAT.chrome);
    }
    b.slab(0, hh - 0.055, 0.14, 0.042, 0.018, -0.02, 0.022, '#ff2414', MAT.led, 0.012);
    for (let i = 0; i < 4; i++) b.knob(-0.24 + i * 0.1, low, 0.027, 0, 0.032, '#c7cbd1', MAT.chrome);
    keys(0.18, low, 3, 0.042, '#b9bcc2', MAT.plastic);
  } else {
    const x = hw - 0.12;
    b.knob(x, 0.14, 0.066, -0.005, 0.07, '#f7f0df', MAT.gloss);
    b.knob(x, -0.06, 0.066, -0.005, 0.07, '#f7f0df', MAT.gloss);
    for (let i = 0; i < 4; i++) b.slab(-0.17 + i * 0.075, low, 0.026, chin * 0.45, 0.012, -0.02, 0.004, '#1c1014', MAT.bezel, 0.002);
    led(x, -0.24, '#fff27a');
  }
  return new Float32Array(b.v);
}

/** The curved glass, a shallow patch; position, normal and u v (v up) per vertex, 8 floats. */
export function glassGeometry(w: number, h: number, bulge = 0.045): Float32Array {
  const NX = 28;
  const NY = 22;
  const p: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NY; j++)
    for (let i = 0; i <= NX; i++) {
      const u = i / NX;
      const v = j / NY;
      const x = u * 2 - 1;
      const y = v * 2 - 1;
      p.push((x * w) / 2, (y * h) / 2, -0.056 + bulge * (1 - 0.55 * x * x - 0.55 * y * y + 0.1 * x * x * y * y) + 0.004);
      uv.push(u, v);
    }
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i;
      const c = a + NX + 1;
      idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  const n = normals(p, idx);
  const out = new Float32Array(idx.length * 8);
  idx.forEach((k, i) => out.set([p[k * 3], p[k * 3 + 1], p[k * 3 + 2], n[k * 3], n[k * 3 + 1], n[k * 3 + 2], uv[k * 2], uv[k * 2 + 1]], i * 8));
  return out;
}

/** Odds and ends on the floor: cables, a remote, tapes and a disc case, spread over `wide` to each side. */
export function propsGeometry(wide: number, k: number): Float32Array {
  const b = new Builder();
  const cables: Vec[][] = [
    [[-wide * 0.7, 0.5, -0.5], [-wide * 0.9, 0.04, 0.2], [-wide * 0.55, 0.018, 0.75], [-wide * 0.2, 0.018, 0.55], [wide * 0.08, 0.018, 1.15], [wide * 0.3, 0.018, 2.6]],
    [[wide * 0.85, 1.7, -0.35], [wide * 1.02, 0.9, 0.05], [wide * 0.98, 0.04, 0.4], [wide * 0.7, 0.018, 0.9], [wide * 0.85, 0.018, 1.5], [wide * 1.3, 0.018, 1.8]],
    [[-wide * 0.95, 2.4, -0.6], [-wide * 1.08, 1.1, -0.2], [-wide * 1.04, 0.04, 0.3], [-wide * 1.3, 0.018, 1.0], [-wide * 1.7, 0.018, 1.0]],
    [[wide * 0.25, 0.3, -0.3], [wide * 0.4, 0.018, 0.5], [wide * 0.62, 0.018, 0.55], [wide * 0.5, 0.018, 0.95], [wide * 0.2, 0.018, 0.8], [-wide * 0.05, 0.018, 1.6], [-wide * 0.3, 0.018, 3]],
  ];
  for (const c of cables) b.tube(c, 0.017, '#0b0b0c', MAT.rubber, 60);
  const items = [
    { type: 'remote', x: wide * 0.42, y: 0.01, z: 0.88 * k, ry: -0.5, label: '' },
    { type: 'tape', x: -wide * 0.62, y: 0.01, z: 0.6, ry: 0.25, label: '#e8d9b0' },
    { type: 'tape', x: -wide * 0.6, y: 0.09, z: 0.6, ry: -0.12, label: '#d8481f' },
    { type: 'case', x: -wide * 0.36, y: 0.01, z: 1.0 * k, ry: -0.4, label: '#2b6fb8' },
  ];
  for (const it of items) {
    const s = new Builder();
    if (it.type === 'remote') {
      s.slab(0, 0, 0.17, 0.46, 0.06, 0, 0.045, '#1b1b1f', MAT.gloss, 0.014);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) s.slab(-0.045 + c * 0.045, 0.12 - r * 0.052, 0.028, 0.028, 0.012, 0.04, 0.056, r === 0 && c === 0 ? '#d8261b' : '#777a80', MAT.plastic, 0.004);
    } else if (it.type === 'tape') {
      s.slab(0, 0, 0.56, 0.31, 0.012, 0, 0.075, '#121214', MAT.plastic, 0.006);
      s.slab(0, 0, 0.4, 0.17, 0.006, 0.07, 0.079, it.label, MAT.plastic, 0.002);
    } else {
      s.slab(0, 0, 0.36, 0.5, 0.012, 0, 0.038, '#0e0e10', MAT.gloss, 0.006);
      s.slab(0.01, 0, 0.31, 0.46, 0.006, 0.033, 0.041, it.label, MAT.gloss, 0.002);
    }
    b.place(s, [it.x, it.y, it.z], -Math.PI / 2, it.ry, 0);
  }
  return new Float32Array(b.v);
}
