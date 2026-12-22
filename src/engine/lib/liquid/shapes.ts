/**
 * The real shape of a model in the liquid: a distance field of each mesh (lib/mpm/things.ts buildSdf, finer than the material solver's),
 * filled out past its exact band so that a particle anywhere near or deep inside knows the way out. Built once per mesh content.
 * Meshes that are simply a box keep the exact box collider (colliders.ts).
 */
import { buildSdf, isWatertight, meshKey, voxelFor, type ThingMesh } from '../mpm/things';

/** Most parts with their own shape; further parts get their box. */
export const MAX_SHAPES = 8;
/** Places looked at along a fast particle's step (at most). */
export const TRACE_STEPS = 16;
/** Floats of fields the graphics card buffer holds at most (64 MB). */
export const MAX_FIELD_FLOATS = 16e6;
/** Voxels across the long side of a field. */
const RES = 96;
/** A watertight mesh that fills this much of its bounding box is a box. */
const BOXY = 0.97;
/** Bigger meshes would take too long to measure: they keep their box. */
const MAX_TRIS = 200_000;

export interface ShapeField {
  key: string;
  dims: [number, number, number];
  /** The field's first corner, mesh space. */
  lo: [number, number, number];
  voxel: number;
  /** x + nx * (y + ny * z), mesh units, negative inside. */
  data: Float32Array;
  /** Not watertight: unsigned distance, the solver gives it a thickness. */
  open: boolean;
}

/** Signed volume of the triangles (about the middle of the bounds). */
function volumeOf(mesh: ThingMesh): number {
  const p = mesh.positions;
  const ix = mesh.indices;
  const { min, max } = mesh.bounds;
  const o = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const at = (i: number, k: number) => p[ix[i] * 3 + k] - o[k];
  let v = 0;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const ax = at(t, 0), ay = at(t, 1), az = at(t, 2), bx = at(t + 1, 0), by = at(t + 1, 1), bz = at(t + 1, 2), cx = at(t + 2, 0), cy = at(t + 2, 1), cz = at(t + 2, 2);
    v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

/** Carry the exact distances of the band outwards (and inwards) to every voxel: two chamfer sweeps, the sign stays. */
function fillFar(data: Float32Array, dims: readonly number[], voxel: number): void {
  const [nx, ny, nz] = dims;
  let far = 0;
  for (let i = 0; i < data.length; i++) far = Math.max(far, Math.abs(data[i]));
  const dist = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) dist[i] = Math.abs(data[i]) < far * 0.999 ? Math.abs(data[i]) : 1e9;
  const steps: number[][] = [];
  for (let z = -1; z <= 0; z++)
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) if (z < 0 || y < 0 || (y === 0 && x < 0)) steps.push([x, y, z, Math.hypot(x, y, z) * voxel]);
  for (const dir of [1, -1]) {
    for (let k = 0; k < data.length; k++) {
      const i = dir > 0 ? k : data.length - 1 - k;
      const x = i % nx;
      const y = Math.floor(i / nx) % ny;
      const z = Math.floor(i / (nx * ny));
      let best = dist[i];
      for (const [sx, sy, sz, w] of steps) {
        const a = x + sx * dir;
        const b = y + sy * dir;
        const c = z + sz * dir;
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
        const d = dist[a + nx * (b + ny * c)] + w;
        if (d < best) best = d;
      }
      dist[i] = best;
    }
  }
  for (let i = 0; i < data.length; i++) if (dist[i] < 1e9) data[i] = data[i] < 0 ? -dist[i] : dist[i];
}

const cache = new Map<string, ShapeField | null>();

/** The field of a mesh, or null when the liquid should use its box (it is a box, or too big to measure). Cached by mesh content. */
export function shapeFieldOf(mesh: ThingMesh): ShapeField | null {
  if (mesh.indices.length / 3 > MAX_TRIS) return null;
  const key = meshKey(mesh);
  let f = cache.get(key);
  if (f !== undefined) return f;
  const { min, max } = mesh.bounds;
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const longest = Math.max(...size);
  f = null;
  if (longest > 0 && Number.isFinite(longest) && !(isWatertight(mesh) && Math.abs(volumeOf(mesh)) >= BOXY * size[0] * size[1] * size[2])) {
    const sdf = buildSdf(mesh, voxelFor(longest, 0, RES));
    fillFar(sdf.data, sdf.dims, sdf.voxel);
    f = { key, dims: sdf.dims, lo: sdf.lo, voxel: sdf.voxel, data: sdf.data, open: sdf.open };
  }
  if (cache.size >= 24) cache.delete(cache.keys().next().value as string);
  cache.set(key, f);
  return f;
}
