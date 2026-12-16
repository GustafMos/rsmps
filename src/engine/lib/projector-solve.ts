/**
 * Projector Camera maths (pure, no GPU, no DOM): where a world point lands in a perspective camera's picture, and the inverse problem:
 * from a handful of model points and where they must land, find the camera (position, aim, roll, field of view, lens shift).
 *
 * Convention, exactly the renderer's (lib/model-render.ts `project`, lib/gen-camera.ts `cameraBasis`, the viewer's gizmoMath.projectPoint):
 * world x right, y up, z into the screen. A point d = p - position has camera coordinates (x, y, z) = (d.right, d.up, d.forward).
 * `fov` is over the frame's SHORTER side: tanH = tan(fov / 2), short = min(W, H). The frame position (0..1, y DOWN like the picture) is
 *   fx = 0.5 + ((x / (z tanH) + 2 shiftX) * short / W) / 2
 *   fy = 0.5 - ((y / (z tanH) + 2 shiftY) * short / H) / 2
 * i.e. in pixels, a pinhole with focal f = short / (2 tanH) and principal point (W/2 + shiftX short, H/2 - shiftY short).
 */
import type { CameraValue } from '../types';
import { cameraBasis, type V3 } from './gen-camera';
import { solveLinear } from './marker-pose';

export type { V3 };
export interface ProjectorPoint {
  /** The model point (world space). */
  p: V3;
  /** Where it must land in the picture: frame 0..1, y down. */
  a: [number, number];
}
export interface ProjectorSolveOptions {
  width: number;
  height: number;
  /** Lens shift to use when the principal point is not solved (fewer than six points, or flat points). */
  shift?: [number, number];
  /** The camera to start from (the current one). */
  start?: CameraValue;
  /** A field of view guess (degrees) for the seeds. */
  fovStart?: number;
}
export interface ProjectorSolution {
  camera: CameraValue;
  /** Root mean square distance between aimed and projected points, in pixels. */
  rms: number;
  /** Per point, in pixels. */
  errors: number[];
  /** True when the lens shift was solved too (six or more points that are not flat). */
  solvedShift: boolean;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** tan(fov / 2) the way the renderer clamps it. */
const tanHalf = (fov: number) => Math.tan((Math.min(179, Math.max(1, fov)) * Math.PI) / 360);

/**
 * Where a world point lands in the picture of a perspective camera: [x, y] in frame 0..1 (y down), matching the 3D renderer.
 * Null when the point is behind the camera.
 */
export function projectPoint(cam: CameraValue, p: V3, W: number, H: number): [number, number] | null {
  const b = cameraBasis(cam);
  const d = sub(p, b.position);
  const z = dot(d, b.forward);
  if (!(z > 1e-6)) return null;
  const short = Math.min(W, H);
  const t = tanHalf(cam.fov);
  const ux = dot(d, b.right) / (z * t) + cam.shift[0] * 2;
  const uy = dot(d, b.up) / (z * t) + cam.shift[1] * 2;
  return [0.5 + (ux * short * 0.5) / W, 0.5 - (uy * short * 0.5) / H];
}

/* ------------------------------------------------------------------ */
/* Internal state: rows of R are the camera's right, up, forward (world) */
/* ------------------------------------------------------------------ */

interface State {
  R: number[]; // 9, row-major: right, up, forward
  c: V3;
  lf: number; // ln(focal in pixels)
  cx: number; // principal point, pixels (y down)
  cy: number;
}

const BIG_PENALTY = 1e4;
/** The lens angles a real projector can have (over the shorter side). A hand-aimed set of points fits almost as well from very far with a very long lens; the bounds keep the solver off that. */
export const MIN_FOV = 4;
export const MAX_FOV = 130;

function residuals(s: State, pts: readonly ProjectorPoint[], W: number, H: number, out: number[]): void {
  const short = Math.min(W, H);
  const lfMin = Math.log(short / (2 * tanHalf(MAX_FOV)));
  const lfMax = Math.log(short / (2 * tanHalf(MIN_FOV)));
  out[2 * pts.length] = (s.lf > lfMax ? s.lf - lfMax : s.lf < lfMin ? lfMin - s.lf : 0) * BIG_PENALTY;
  const f = Math.exp(s.lf);
  const R = s.R;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i].p;
    const dx = p[0] - s.c[0], dy = p[1] - s.c[1], dz = p[2] - s.c[2];
    const x = R[0] * dx + R[1] * dy + R[2] * dz;
    const y = R[3] * dx + R[4] * dy + R[5] * dz;
    const z = R[6] * dx + R[7] * dy + R[8] * dz;
    const zc = Math.max(z, 1e-3);
    const pen = z < 1e-3 ? (1e-3 - z) * BIG_PENALTY : 0;
    out[2 * i] = s.cx + (f * x) / zc - pts[i].a[0] * W + pen;
    out[2 * i + 1] = s.cy - (f * y) / zc - pts[i].a[1] * H + pen;
  }
}

/** exp of a rotation vector times R (the rotation is applied in the camera's frame). */
function rotate(R: number[], w: V3): number[] {
  const a = Math.hypot(w[0], w[1], w[2]);
  if (a < 1e-15) return R.slice();
  const k = norm(w);
  const c = Math.cos(a), sn = Math.sin(a), oc = 1 - c;
  // Rodrigues matrix
  const E = [
    c + k[0] * k[0] * oc, k[0] * k[1] * oc - k[2] * sn, k[0] * k[2] * oc + k[1] * sn,
    k[1] * k[0] * oc + k[2] * sn, c + k[1] * k[1] * oc, k[1] * k[2] * oc - k[0] * sn,
    k[2] * k[0] * oc - k[1] * sn, k[2] * k[1] * oc + k[0] * sn, c + k[2] * k[2] * oc,
  ];
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) out[r * 3 + q] = E[r * 3] * R[q] + E[r * 3 + 1] * R[3 + q] + E[r * 3 + 2] * R[6 + q];
  return out;
}

function step(s: State, d: number[], full: boolean): State {
  return {
    R: rotate(s.R, [d[0], d[1], d[2]]),
    c: [s.c[0] + d[3], s.c[1] + d[4], s.c[2] + d[5]],
    lf: s.lf + d[6],
    cx: full ? s.cx + d[7] : s.cx,
    cy: full ? s.cy + d[8] : s.cy,
  };
}

const sumSq = (r: number[]) => {
  let s = 0;
  for (const v of r) s += v * v;
  return s;
};

/** Levenberg-Marquardt on the reprojection error. `full` also solves the principal point (9 unknowns), else 7. */
function refine(start: State, pts: readonly ProjectorPoint[], W: number, H: number, full: boolean, scale: number): { s: State; cost: number } {
  const m = full ? 9 : 7;
  const n = pts.length * 2 + 1;
  let s = start;
  let r = new Array<number>(n);
  residuals(s, pts, W, H, r);
  let cost = sumSq(r);
  let lambda = 1e-3;
  const hs = [1e-6, 1e-6, 1e-6, 1e-6 * scale, 1e-6 * scale, 1e-6 * scale, 1e-6, 1e-4, 1e-4];
  const rp = new Array<number>(n);
  const rm = new Array<number>(n);
  for (let it = 0; it < 200; it++) {
    const J = new Array<number>(n * m);
    const zero = new Array<number>(9).fill(0);
    for (let k = 0; k < m; k++) {
      const dp = zero.slice(); dp[k] = hs[k];
      const dm = zero.slice(); dm[k] = -hs[k];
      residuals(step(s, dp, full), pts, W, H, rp);
      residuals(step(s, dm, full), pts, W, H, rm);
      for (let i = 0; i < n; i++) J[i * m + k] = (rp[i] - rm[i]) / (2 * hs[k]);
    }
    const A = new Array<number>(m * m).fill(0);
    const g = new Array<number>(m).fill(0);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < m; a++) {
        const ja = J[i * m + a];
        g[a] -= ja * r[i];
        for (let b = a; b < m; b++) A[a * m + b] += ja * J[i * m + b];
      }
    }
    for (let a = 0; a < m; a++) for (let b = 0; b < a; b++) A[a * m + b] = A[b * m + a];
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const M = A.slice();
      for (let a = 0; a < m; a++) M[a * m + a] += lambda * (A[a * m + a] + 1e-9);
      const d = solveLinear(M, g, m);
      if (!d || d.some((v) => !Number.isFinite(v))) { lambda *= 10; continue; }
      const full9 = d.concat(new Array<number>(9 - m).fill(0));
      const cand = step(s, full9, full);
      residuals(cand, pts, W, H, rp);
      const c2 = sumSq(rp);
      if (c2 < cost) {
        const rel = (cost - c2) / Math.max(cost, 1e-30);
        s = cand;
        cost = c2;
        for (let i = 0; i < n; i++) r[i] = rp[i];
        lambda = Math.max(lambda / 5, 1e-12);
        improved = true;
        if (rel < 1e-14 || Math.hypot(...d.slice(0, 3)) < 1e-12) return { s, cost };
        break;
      }
      lambda *= 8;
    }
    if (!improved) break;
    if (cost < 1e-16) break;
  }
  return { s, cost };
}

/* ------------------------------------------------------------------ */
/* Starts                                                              */
/* ------------------------------------------------------------------ */

function stateFromCamera(cam: CameraValue, W: number, H: number): State {
  const b = cameraBasis(cam);
  const short = Math.min(W, H);
  return {
    R: [...b.right, ...b.up, ...b.forward],
    c: [...b.position] as V3,
    lf: Math.log(short / (2 * tanHalf(cam.fov))),
    cx: W / 2 + cam.shift[0] * short,
    cy: H / 2 - cam.shift[1] * short,
  };
}

function lookAtState(pos: V3, target: V3, fov: number, shift: [number, number], W: number, H: number): State {
  return stateFromCamera({ kind: 'camera', projection: 'perspective', fov, orthoSize: 1, position: pos, target, roll: 0, shift }, W, H);
}

function toCamera(s: State, centre: V3, W: number, H: number): CameraValue {
  const short = Math.min(W, H);
  const forward = norm([s.R[6], s.R[7], s.R[8]]);
  const up = norm([s.R[3], s.R[4], s.R[5]]);
  const dist = Math.max(1e-3, Math.hypot(centre[0] - s.c[0], centre[1] - s.c[1], centre[2] - s.c[2]));
  const target: V3 = [s.c[0] + forward[0] * dist, s.c[1] + forward[1] * dist, s.c[2] + forward[2] * dist];
  const b0 = cameraBasis({ position: s.c, target, roll: 0 });
  const roll = (Math.atan2(-dot(up, b0.right), dot(up, b0.up)) * 180) / Math.PI;
  const tanH = short / (2 * Math.exp(s.lf));
  return {
    kind: 'camera',
    projection: 'perspective',
    fov: (2 * Math.atan(tanH) * 180) / Math.PI,
    orthoSize: 2,
    position: s.c,
    target,
    roll,
    shift: [(s.cx - W / 2) / short, (H / 2 - s.cy) / short],
  };
}

/** Eigenvalues (descending) of a symmetric 3x3, row-major. */
function eig3(m: number[]): [number, number, number] {
  const p1 = m[1] * m[1] + m[2] * m[2] + m[5] * m[5];
  const q = (m[0] + m[4] + m[8]) / 3;
  if (p1 < 1e-30) return ([m[0], m[4], m[8]].sort((a, b) => b - a)) as [number, number, number];
  const p2 = (m[0] - q) ** 2 + (m[4] - q) ** 2 + (m[8] - q) ** 2 + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  const B = m.map((v, i) => (v - (i % 4 === 0 ? q : 0)) / p);
  const detB = B[0] * (B[4] * B[8] - B[5] * B[7]) - B[1] * (B[3] * B[8] - B[5] * B[6]) + B[2] * (B[3] * B[7] - B[4] * B[6]);
  const phi = Math.acos(Math.max(-1, Math.min(1, detB / 2))) / 3;
  const e1 = q + 2 * p * Math.cos(phi);
  const e3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  return [e1, 3 * q - e1 - e3, e3];
}

/** Direct linear transform from 6+ points not on one plane; returns a camera state or null. */
function dltStart(pts: readonly ProjectorPoint[], centre: V3, spread: number, W: number, H: number): State | null {
  const n = pts.length;
  const wp = pts.map((q) => [(q.p[0] - centre[0]) / spread, (q.p[1] - centre[1]) / spread, (q.p[2] - centre[2]) / spread]);
  const sc = Math.max(W, H);
  const ip = pts.map((q) => [(q.a[0] * W - W / 2) / sc, (q.a[1] * H - H / 2) / sc]);
  // A^T A (12 x 12), accumulated from the 2n equations
  const AtA = new Array<number>(144).fill(0);
  const addRow = (row: number[]) => {
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) AtA[i * 12 + j] += row[i] * row[j];
  };
  for (let i = 0; i < n; i++) {
    const [X, Y, Z] = wp[i];
    const [u, v] = ip[i];
    addRow([X, Y, Z, 1, 0, 0, 0, 0, -u * X, -u * Y, -u * Z, -u]);
    addRow([0, 0, 0, 0, X, Y, Z, 1, -v * X, -v * Y, -v * Z, -v]);
  }
  // smallest eigenvector by inverse iteration
  let x = new Array<number>(12).fill(1 / Math.sqrt(12));
  const reg = AtA.slice();
  let tr = 0;
  for (let i = 0; i < 12; i++) tr += AtA[i * 13];
  for (let i = 0; i < 12; i++) reg[i * 13] += 1e-12 * tr + 1e-15;
  for (let it = 0; it < 8; it++) {
    const y = solveLinear(reg, x, 12);
    if (!y) return null;
    const l = Math.hypot(...y) || 1;
    x = y.map((v) => v / l);
  }
  // un-normalise: P = Timg^-1 * Pn * Tworld
  const Pn = [x.slice(0, 4), x.slice(4, 8), x.slice(8, 12)];
  // world normalisation: Xn = (X - centre)/spread
  const Pw = Pn.map((row) => {
    const o = row.slice();
    o[3] = row[3] - (row[0] * centre[0] + row[1] * centre[1] + row[2] * centre[2]) / spread;
    for (let k = 0; k < 3; k++) o[k] = row[k] / spread;
    return o;
  });
  // pixel = sc * un + (W/2, H/2): rows 0,1 -> sc * row + centre * row 2
  const P = [
    Pw[0].map((v, k) => sc * v + (W / 2) * Pw[2][k]),
    Pw[1].map((v, k) => sc * v + (H / 2) * Pw[2][k]),
    Pw[2].slice(),
  ];
  // RQ of M = P[:, :3] by Gram-Schmidt from the last row
  const M = P.map((r) => [r[0], r[1], r[2]] as V3);
  let r3 = norm(M[2]);
  let sign = 1;
  // choose the overall sign so the points lie in front (positive depth along r3)
  const camPosTry = (() => {
    const A = [M[0][0], M[0][1], M[0][2], M[1][0], M[1][1], M[1][2], M[2][0], M[2][1], M[2][2]];
    const t = [P[0][3], P[1][3], P[2][3]];
    const c = solveLinear(A, t, 3);
    return c ? ([-c[0], -c[1], -c[2]] as V3) : null;
  })();
  if (!camPosTry) return null;
  let front = 0;
  for (const q of pts) front += dot(sub(q.p, camPosTry), r3) > 0 ? 1 : -1;
  if (front < 0) {
    sign = -1;
    r3 = [-r3[0], -r3[1], -r3[2]];
  }
  const m1 = M[0].map((v) => v * sign) as V3;
  const m2 = M[1].map((v) => v * sign) as V3;
  const r2 = norm(sub(m2, r3.map((v) => v * dot(m2, r3)) as V3));
  const r1 = norm(sub(sub(m1, r3.map((v) => v * dot(m1, r3)) as V3), r2.map((v) => v * dot(m1, r2)) as V3));
  const fx = dot(m1, r1), fy = dot(m2, r2);
  const cx = dot(m1, r3), cy = dot(m2, r3);
  const scaleP = Math.hypot(...M[2]) || 1; // P is up to scale: r3 row has length scaleP
  const f = (Math.abs(fx) + Math.abs(fy)) / 2 / scaleP;
  const cxp = cx / scaleP, cyp = cy / scaleP;
  if (!(f > 1e-3) || !Number.isFinite(f) || !Number.isFinite(cxp) || !Number.isFinite(cyp)) return null;
  // image y goes down: pixel row axis r2 points down in the world, so the camera's up is -r2; right = r1 (fx > 0 assumed)
  const right = fx >= 0 ? r1 : ([-r1[0], -r1[1], -r1[2]] as V3);
  const up: V3 = fy >= 0 ? ([-r2[0], -r2[1], -r2[2]] as V3) : r2;
  return { R: [...right, ...up, ...r3], c: camPosTry, lf: Math.log(f), cx: cxp, cy: cyp };
}

/* ------------------------------------------------------------------ */
/* The solver                                                          */
/* ------------------------------------------------------------------ */

function validate(s: State, pts: readonly ProjectorPoint[], centre: V3, W: number, H: number): boolean {
  if (!Number.isFinite(s.lf) || !s.R.every(Number.isFinite) || !s.c.every(Number.isFinite)) return false;
  const f = Math.exp(s.lf);
  if (!(f > 1) || !(f < 1e6)) return false;
  const fovDeg = (2 * Math.atan(Math.min(W, H) / (2 * f)) * 180) / Math.PI;
  if (fovDeg < MIN_FOV - 0.5 || fovDeg > MAX_FOV + 0.5) return false;
  const fwd: V3 = [s.R[6], s.R[7], s.R[8]];
  for (const q of pts) if (!(dot(sub(q.p, s.c), fwd) > 1e-6)) return false;
  return dot(sub(centre, s.c), fwd) > 0;
}

export function solveProjector(points: readonly ProjectorPoint[], opts: ProjectorSolveOptions): ProjectorSolution | null {
  if (!(opts.width > 0) || !(opts.height > 0)) return null;
  // solve in a frame whose shorter side is 1000, so the answer is the same at every preview size; errors are scaled back at the end
  const K = 1000 / Math.min(opts.width, opts.height);
  const W = opts.width * K, H = opts.height * K;
  const pts = points.filter((q) => q.p.every(Number.isFinite) && q.a.every(Number.isFinite));
  if (pts.length < 4 || !(W > 0) || !(H > 0)) return null;
  const n = pts.length;
  const centre: V3 = [0, 0, 0];
  for (const q of pts) for (let k = 0; k < 3; k++) centre[k] += q.p[k] / n;
  // covariance of the points: flat? in a line?
  const cov = new Array<number>(9).fill(0);
  for (const q of pts) {
    const d = sub(q.p, centre);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i * 3 + j] += (d[i] * d[j]) / n;
  }
  const [e1, e2, e3] = eig3(cov);
  if (!(e1 > 1e-18) || e2 < 1e-6 * e1) return null; // all in one spot or on one line
  const spread = Math.sqrt(e1) * 2 || 1;
  const flat = e3 < 1e-4 * e1;
  const shift: [number, number] = opts.shift ?? [0, 0];
  const short = Math.min(W, H);

  const cost = (s: State) => {
    const r = new Array<number>(n * 2 + 1);
    residuals(s, pts, W, H, r);
    return sumSq(r);
  };
  let best: { s: State; cost: number } | null = null;
  const consider = (s: State, full: boolean) => {
    const out = refine(s, pts, W, H, full, spread);
    if (!validate(out.s, pts, centre, W, H)) return;
    if (!best || out.cost < best.cost) best = out;
  };

  let solvedShift = false;
  if (n >= 6 && !flat) {
    const d = dltStart(pts, centre, spread, W, H);
    if (d && validate(d, pts, centre, W, H)) consider(d, true);
    // a second try from the multi-start when the direct way did not fit well (noise, near-degenerate set)
    const ok = best && Math.sqrt((best as { cost: number }).cost / n) < 3;
    if (!ok) {
      for (const s of seeds(opts, pts, centre, spread, shift, W, H)) consider({ ...s, cx: s.cx, cy: s.cy }, true);
    }
    if (best) solvedShift = true;
  }
  if (!best) {
    for (const s of seeds(opts, pts, centre, spread, shift, W, H)) consider(s, false);
    solvedShift = false;
  }
  const win = best as { s: State; cost: number } | null;
  if (!win) return null;
  void cost;
  void short;
  const camera = toCamera(win.s, centre, W, H);
  const errors: number[] = [];
  for (const q of pts) {
    const pr = projectPoint(camera, q.p, W, H);
    if (!pr) return null;
    errors.push(Math.hypot((pr[0] - q.a[0]) * opts.width, (pr[1] - q.a[1]) * opts.height));
  }
  const rms = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length);
  if (!Number.isFinite(rms)) return null;
  return { camera, rms, errors, solvedShift };
}

/** Starting states: the given camera, then a few fields of view and viewpoints around the points' centre. */
function* seeds(opts: ProjectorSolveOptions, pts: readonly ProjectorPoint[], centre: V3, spread: number, shift: [number, number], W: number, H: number): Generator<State> {
  if (opts.start) {
    const s = stateFromCamera(opts.start, W, H);
    // keep the principal point the caller chose when it is not being solved
    yield s;
    yield { ...s, cx: W / 2 + shift[0] * Math.min(W, H), cy: H / 2 - shift[1] * Math.min(W, H) };
  }
  const fovs = [opts.fovStart && opts.fovStart > 1 ? opts.fovStart : 30, 15, 45, 70];
  const dirs: V3[] = [];
  for (const el of [0, 35, -35]) for (let az = 0; az < 360; az += el === 0 ? 45 : 90) {
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    dirs.push([Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)]);
  }
  void pts;
  for (const fov of fovs) {
    const t = tanHalf(fov);
    const dist = (spread * 1.2) / t;
    for (const d of dirs) {
      yield lookAtState([centre[0] + d[0] * dist, centre[1] + d[1] * dist, centre[2] + d[2] * dist], centre, fov, shift, W, H);
    }
  }
}
