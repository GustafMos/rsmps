/**
 * Moving, turning and copying whole 3D Model parts (pure): what Group 3D and Model Array share. Every kind of part moves with its matrix
 * (meshes and lamps); a liquid keeps only a move, so its middle is carried along; a gas or fog is already in the scene's numbers and is left
 * alone; a character's body shape (for Cape and Cloth) moves with it. Meshes are never copied.
 */
import { mul4 } from './path-copies';
import { rotationZYX } from './gen-common';
import type { ModelBody, ModelPart, Vec3 } from '../types';

export const IDENTITY4: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export const applyPoint = (m: readonly number[], p: readonly number[]): Vec3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

export const translation = (v: readonly number[]): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1];
export const scaling = (s: number): number[] => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
/** A row-major 3x3 as a column-major 4x4. */
export const fromMat3 = (r: ArrayLike<number>): number[] => [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, 0, 0, 0, 1];
export const turn4 = (x: number, y: number, z: number): number[] => fromMat3(rotationZYX(x, y, z));

/** Inverse of a column-major 4x4 that is an affine map (last row 0 0 0 1); null when singular. Returns the 3x4 rows [r0.xyz t0, ...] of the inverse. */
export function invertAffine(m: readonly number[]): { inv: number[]; det: number } | null {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!isFinite(det) || Math.abs(det) < 1e-24) return null;
  const id = 1 / det;
  const r00 = (e * i - f * h) * id, r01 = (c * h - b * i) * id, r02 = (b * f - c * e) * id;
  const r10 = (f * g - d * i) * id, r11 = (a * i - c * g) * id, r12 = (c * d - a * f) * id;
  const r20 = (d * h - e * g) * id, r21 = (b * g - a * h) * id, r22 = (a * e - b * d) * id;
  const tx = m[12], ty = m[13], tz = m[14];
  return {
    inv: [
      r00, r01, r02, -(r00 * tx + r01 * ty + r02 * tz),
      r10, r11, r12, -(r10 * tx + r11 * ty + r12 * tz),
      r20, r21, r22, -(r20 * tx + r21 * ty + r22 * tz),
    ],
    det,
  };
}

/** `invertAffine` as a column-major 4x4 again; null when `m` cannot be undone. */
export function invert4(m: readonly number[]): number[] | null {
  const r = invertAffine(m)?.inv;
  return r ? [r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, r[3], r[7], r[11], 1] : null;
}

function moveBody(body: ModelBody, m: readonly number[]): ModelBody {
  const s = Math.hypot(m[0], m[1], m[2]) || 1;
  const pt = (p: Vec3) => applyPoint(m, p);
  const f = applyPoint(m, body.front).map((v, i) => v - m[12 + i]);
  const n = Math.hypot(f[0], f[1], f[2]) || 1;
  return {
    capsules: body.capsules.map((c) => ({ a: pt(c.a), b: pt(c.b), radius: c.radius * s })),
    neck: pt(body.neck), leftShoulder: pt(body.leftShoulder), rightShoulder: pt(body.rightShoulder), hips: pt(body.hips),
    front: [f[0] / n, f[1] / n, f[2] / n],
    height: body.height * s,
  };
}

/** `part` with the transform `m` (column-major, uniform scale) applied on top of its own placement. */
export function movePart(part: ModelPart, m: readonly number[]): ModelPart {
  if (part.volume) return part;
  if (part.liquid) {
    const { min, max } = part.liquid.box;
    const mid = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const from = mid.map((v, i) => v + part.matrix[12 + i]);
    const to = applyPoint(m, from);
    const matrix = part.matrix.slice();
    for (let i = 0; i < 3; i++) matrix[12 + i] = to[i] - mid[i];
    return { ...part, matrix };
  }
  return { ...part, matrix: mul4(m, part.matrix), ...(part.body ? { body: moveBody(part.body, m) } : {}) };
}

/** The scene box of the parts that have something to see (lamps and gases do not count), or null when there is none. */
export function partsBox(parts: readonly ModelPart[]): { min: Vec3; max: Vec3 } | null {
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const q of parts) {
    const box = q.liquid ? q.liquid.box : q.mesh.triangleCount > 0 ? q.mesh.bounds : null;
    if (!box || q.volume) continue;
    const m = q.liquid ? translation([q.matrix[12], q.matrix[13], q.matrix[14]]) : q.matrix;
    for (let k = 0; k < 8; k++) {
      const v = applyPoint(m, [k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], k & 4 ? box.max[2] : box.min[2]]);
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], v[i]);
        hi[i] = Math.max(hi[i], v[i]);
      }
    }
  }
  return lo[0] <= hi[0] ? { min: lo, max: hi } : null;
}

/** The middle of the parts: of their box, or of the places of parts that have none (lamps). */
export function middleOf(parts: readonly ModelPart[]): Vec3 {
  const box = partsBox(parts);
  if (box) return [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec3;
  const at = parts.filter((q) => !q.volume).map((q) => (q.light ? applyPoint(q.matrix, q.light.pos) : [q.matrix[12], q.matrix[13], q.matrix[14]]));
  return [0, 1, 2].map((i) => at.reduce((n, p) => n + p[i], 0) / (at.length || 1)) as Vec3;
}
