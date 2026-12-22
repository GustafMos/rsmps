/**
 * Two helpers of the 3D Modeler's Move / Turn / Size, on top of mesh-edit.ts. PURE.
 *  - Proportional Edit: points near the picked ones follow them, fading with their distance to the NEAREST picked point (mesh space).
 *  - Orientation: which three directions X, Y and Z are (the scene's, the object's own, or those of what is picked).
 */
import { falloffWeight, type FalloffShape } from './falloff';
import { normalSum, selectedFaces, selectedVerts, type EditMesh, type Sel, type V3 } from './mesh-edit';

/** Per point, how far it is from the nearest of `verts` (0 for those themselves, Infinity when none are given). */
export function nearestDistances(m: EditMesh, verts: readonly number[]): Float64Array {
  const n = m.v.length / 3;
  const picked = [...new Set(verts)].filter((i) => Number.isInteger(i) && i >= 0 && i < n);
  const out = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    for (const j of picked) {
      const d = Math.hypot(m.v[i * 3] - m.v[j * 3], m.v[i * 3 + 1] - m.v[j * 3 + 1], m.v[i * 3 + 2] - m.v[j * 3 + 2]);
      if (d < out[i]) out[i] = d;
    }
  }
  for (const j of picked) out[j] = 0;
  return out;
}

/** The weight 0..1 of every point: 1 for the picked ones, fading to 0 at `radius` from the nearest of them (radius 0: only those). */
export function softWeights(m: EditMesh, verts: readonly number[], radius: number, shape: FalloffShape): number[] {
  const picked = new Set(verts);
  return Array.from(nearestDistances(m, verts), (d, i) => (picked.has(i) ? 1 : falloffWeight(shape, d, radius, i)));
}

/** Like `transformVerts`, but each point goes only its weight of the way to where `fn` would put it. */
export function transformVertsWeighted(m: EditMesh, weights: readonly number[], fn: (p: V3) => V3): EditMesh {
  const v = m.v.slice();
  for (let i = 0; i < m.v.length / 3; i++) {
    const w = weights[i] ?? 0;
    if (!(w > 0)) continue;
    const q = fn([m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]]);
    for (let k = 0; k < 3; k++) v[i * 3 + k] = w >= 1 ? q[k] : m.v[i * 3 + k] + (q[k] - m.v[i * 3 + k]) * w;
  }
  return { v, f: m.f.map((f) => f.slice()) };
}

export type Orientation = 'global' | 'local' | 'normal';
/** The directions of X, Y and Z, in the world, each of length 1. */
export type Basis = [V3, V3, V3];

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3, or: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or;
};

/** The faces whose direction stands for the selection: the picked faces; else the faces along the picked edges or around the points. */
function facesAround(m: EditMesh, sel: Sel): number[] {
  if (sel.mode === 'face') return selectedFaces(m, sel);
  const picked = new Set(selectedVerts(m, sel));
  const count = m.f.map((f) => f.filter((i) => picked.has(i)).length);
  const most = sel.mode === 'edge' && count.some((c) => c >= 2) ? 2 : 1;
  return count.flatMap((c, fi) => (c >= most ? [fi] : []));
}

/**
 * The axes of an orientation. `M` is the object's column-major 4x4 (mesh -> world, turn and one size).
 * Global: the scene's. Local: the object's own. Normal: Z points straight out of what is picked, Y as near to the object's up as that
 * allows. Normal is Local when nothing is picked or the picked faces point opposite ways.
 */
export function orientationBasis(kind: Orientation, M: readonly number[], mesh: EditMesh, sel: Sel): Basis {
  if (kind === 'global') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const local: Basis = [unit([M[0], M[1], M[2]], [1, 0, 0]), unit([M[4], M[5], M[6]], [0, 1, 0]), unit([M[8], M[9], M[10]], [0, 0, 1])];
  if (kind === 'local') return local;
  const n = normalSum(mesh, facesAround(mesh, sel));
  if (Math.hypot(n[0], n[1], n[2]) < 1e-9) return local;
  const w: V3 = [M[0] * n[0] + M[4] * n[1] + M[8] * n[2], M[1] * n[0] + M[5] * n[1] + M[9] * n[2], M[2] * n[0] + M[6] * n[1] + M[10] * n[2]];
  const z = unit(w, local[2]);
  // a face that looks straight up or down has no "up" of its own: take the object's forward axis instead
  const up = Math.abs(dot(z, local[1])) > 0.99 ? local[2] : local[1];
  const x = unit(cross(up, z), local[0]);
  return [x, unit(cross(z, x), local[1]), z];
}

/** Stretch `p` away from `center` by `factor`, along the direction `axis` (length 1) only. */
export function scaleAlong(p: V3, center: V3, axis: V3, factor: number): V3 {
  const k = dot([p[0] - center[0], p[1] - center[1], p[2] - center[2]], axis) * (factor - 1);
  return [p[0] + axis[0] * k, p[1] + axis[1] * k, p[2] + axis[2] * k];
}
