/**
 * Simulate Materials: the wired points as solver particles. Any spacing works: the spacing is measured (spec.estimateSpacing) and the
 * grid is built from it, so the caller only passes the settings. Points without a `mat` attribute count as sand.
 */
import type { PointsValue } from '../../types';
import { estimateSpacing, MAT_SAND, materialsPresent, type MpmSpec } from './spec';
import type { MpmParticles } from './solver';

/** The most particles one simulation takes (160 bytes each on the card, plus the grid). More are thinned evenly. */
export const MAX_MPM_PARTICLES = 1_000_000;

/** What sand gets when no Set Material is wired: (type, a, b, c). */
export const DEFAULT_MAT: readonly [number, number, number, number] = [MAT_SAND, 0.5, 0.1, 0];

export interface MpmInput {
  particles: MpmParticles;
  /** Measured distance between neighbouring particles. */
  spacing: number;
  /** The points had no `mat` attribute (so everything is sand). */
  noMaterial: boolean;
  /** Points left out because there were more than `MAX_MPM_PARTICLES`. */
  thinned: number;
  /** Strongest `a` per material, -1 = absent (see materialsPresent). */
  present: number[];
}

export function particlesFromPoints(v: PointsValue, max = MAX_MPM_PARTICLES): MpmInput {
  const total = Math.max(0, Math.min(v.count, Math.floor(v.P.length / 3)));
  const step = Math.max(1, Math.ceil(total / max));
  const n = Math.ceil(total / step);
  const matAttr = v.attrs.mat && v.attrs.mat.size === 4 ? v.attrs.mat.data : null;
  const toAttr = v.attrs.matTo && v.attrs.matTo.size === 4 ? v.attrs.matTo.data : null;
  const cd = v.attrs.Cd && v.attrs.Cd.size === 4 ? v.attrs.Cd.data : null;
  const P = new Float32Array(n * 3);
  const mat = new Float32Array(n * 4);
  const matTo = toAttr ? new Float32Array(n * 4) : undefined;
  const color = cd ? new Float32Array(n * 4) : undefined;
  for (let j = 0, i = 0; j < n; j++, i += step) {
    P[j * 3] = v.P[i * 3];
    P[j * 3 + 1] = v.P[i * 3 + 1];
    P[j * 3 + 2] = v.P[i * 3 + 2];
    for (let k = 0; k < 4; k++) mat[j * 4 + k] = matAttr ? matAttr[i * 4 + k] : DEFAULT_MAT[k];
    if (matTo && toAttr) for (let k = 0; k < 4; k++) matTo[j * 4 + k] = toAttr[i * 4 + k];
    if (color && cd) for (let k = 0; k < 4; k++) color[j * 4 + k] = cd[i * 4 + k];
  }
  return { particles: { count: n, P, mat, color, matTo }, spacing: estimateSpacing(P, n), noMaterial: !matAttr, thinned: total - n, present: materialsPresent(mat, n, matTo) };
}

/** The walls of the sim box for the settings. `walls`: a box around the start `boxSize` times its size; otherwise a wide box. */
export function boxFor(P: Float32Array, count: number, spec: MpmSpec, walls: boolean, boxSize: number): MpmSpec {
  if (!walls) return { ...spec, domain: { mode: 'auto', pad: 1 } };
  let lo: [number, number, number] = [Infinity, Infinity, Infinity];
  let hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], P[i * 3 + k]);
      hi[k] = Math.max(hi[k], P[i * 3 + k]);
    }
  if (count === 0) {
    lo = [0, 0, 0];
    hi = [1, 1, 1];
  }
  const longest = Math.max(1e-3, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const f = Math.max(1, boxSize);
  const l: [number, number, number] = [0, 0, 0];
  const h: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const c = (lo[k] + hi[k]) / 2;
    const half = (Math.max(hi[k] - lo[k], longest * 0.25) / 2) * f;
    l[k] = c - half;
    h[k] = c + half;
  }
  if (spec.floorOn) l[1] = Math.min(l[1], spec.floorY);
  return { ...spec, domain: { mode: 'fixed', lo: l, hi: h } };
}
