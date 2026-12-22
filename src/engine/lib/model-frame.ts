import { meshId } from './mesh-ops';
import type { ModelPart } from '../types';

/**
 * A model's "own up" (pure): splits the part matrices into one frame (rotation, uniform scale, translation) and what is left, so a
 * node can build geometry on the model as if it were never turned, and then turn the result with the frame. That also means turning,
 * moving or evenly scaling a model does not change the built mesh, only the matrix of the part that carries it.
 */

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** 'model' = the top is the model's own top; 'world' = straight up in the scene. */
export type UpMode = 'model' | 'world';

export interface ModelFrame {
  /** Column-major 4x4; `frame * local[i].matrix` is the matrix of the part it came from. */
  frame: number[];
  local: ModelPart[];
}

interface Basis {
  /** Unit columns, right handed. */
  r: [number[], number[], number[]];
  scale: number;
}

/** Rotation of a part matrix, keeping the direction of its Y column exactly; null when there is none (flat or broken matrix). */
function basis(m: readonly number[]): Basis | null {
  if (m.length !== 16 || !m.every(Number.isFinite)) return null;
  const c0 = [m[0], m[1], m[2]], c1 = [m[4], m[5], m[6]], c2 = [m[8], m[9], m[10]];
  const l0 = Math.hypot(...c0), l1 = Math.hypot(...c1), l2 = Math.hypot(...c2);
  const det = c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) - c1[0] * (c0[1] * c2[2] - c0[2] * c2[1]) + c2[0] * (c0[1] * c1[2] - c0[2] * c1[1]);
  if (!(l0 > 1e-12 && l1 > 1e-12 && l2 > 1e-12) || !(Math.abs(det) > 1e-9 * l0 * l1 * l2)) return null;
  const y = c1.map((v) => v / l1);
  const d = c0[0] * y[0] + c0[1] * y[1] + c0[2] * y[2];
  const xr = c0.map((v, i) => v - d * y[i]);
  const lx = Math.hypot(...xr);
  if (!(lx > 1e-9 * l0)) return null;
  const x = xr.map((v) => v / lx);
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return { r: [x, y, z], scale: l1 };
}

/**
 * The shared frame of the parts that have triangles (the first one gives scale and position). When they are not all turned the same
 * way there is no single "own up": the frame is then the identity and the parts come back as they are.
 */
export function modelFrame(parts: readonly ModelPart[]): ModelFrame {
  const asIs: ModelFrame = { frame: IDENTITY, local: parts as ModelPart[] };
  const usable = parts.filter((p) => p.mesh.triangleCount > 0);
  if (!usable.length) return asIs;
  const bases = usable.map((p) => basis(p.matrix));
  const first = bases[0];
  if (!first) return asIs;
  for (const b of bases) {
    if (!b || b.r.some((col, i) => col.some((v, k) => Math.abs(v - first.r[i][k]) > 1e-4))) return asIs;
  }
  const { r, scale } = first;
  const m0 = usable[0].matrix;
  const t = [m0[12], m0[13], m0[14]];
  const frame = [r[0][0] * scale, r[0][1] * scale, r[0][2] * scale, 0, r[1][0] * scale, r[1][1] * scale, r[1][2] * scale, 0, r[2][0] * scale, r[2][1] * scale, r[2][2] * scale, 0, t[0], t[1], t[2], 1];
  const local = parts.map((part) => {
    const m = part.matrix;
    if (m.length !== 16) return part; // only a part without triangles can get here
    const out = IDENTITY.slice();
    for (let c = 0; c < 4; c++) {
      const v = c === 3 ? [m[12] - t[0], m[13] - t[1], m[14] - t[2]] : [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
      for (let row = 0; row < 3; row++) out[c * 4 + row] = (r[row][0] * v[0] + r[row][1] * v[1] + r[row][2] * v[2]) / scale;
    }
    return { ...part, matrix: out.every((v, i) => Math.abs(v - IDENTITY[i]) <= 1e-9) ? IDENTITY : out };
  });
  return { frame, local };
}

/** `modelFrame`, or the parts as they are for "Straight up". */
export const frameFor = (parts: readonly ModelPart[], up: UpMode): ModelFrame => (up === 'world' ? { frame: IDENTITY, local: parts as ModelPart[] } : modelFrame(parts));

/**
 * What a build on these parts depends on: which meshes, and their matrices (to 1e-6). `mesh` is the first mesh with triangles, to hang
 * a MeshCache on; null when there is nothing to build on.
 */
export function partsKey(parts: readonly ModelPart[]): { mesh: object | null; key: string } {
  const usable = parts.filter((p) => p.mesh.triangleCount > 0);
  const key = usable.map((p) => `${meshId(p.mesh)}:${p.matrix.map((v) => Math.round(v * 1e6)).join(',')}`).join(';');
  return { mesh: usable[0]?.mesh ?? null, key };
}
