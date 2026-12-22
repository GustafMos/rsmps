/**
 * The real shape of a model in the liquid: a distance field of each mesh (lib/mpm/things.ts buildSdf, finer than the material solver's),
 * filled out past its exact band so that a particle anywhere near or deep inside knows the way out. Built once per mesh content.
 * Meshes that are simply a box keep the exact box collider (colliders.ts).
 */
import { buildSdf, isWatertight, meshKey, voxelFor, type ThingMesh } from '../mpm/things';

/** Most parts with their own shape (the largest ones); further parts get their box. */
export const MAX_SHAPES = 32;
/** Places looked at along a fast particle's step (at most). */
export const TRACE_STEPS = 16;
/** Floats of fields the graphics card buffer holds at most (64 MB). */
export const MAX_FIELD_FLOATS = 16e6;
/** Voxels across the long side of a field: with up to FEW parts, with more, and for a mesh that changes every frame (`liveKey`). */
const RES = 96;
const RES_MANY = 48;
const RES_LIVE = 32;
const FEW = 8;
/** Floats of fields kept for re-use (2 models of 32 parts fit). */
const CACHE_FLOATS = 32e6;
const CACHE_FIELDS = 80;
/** The voxels across a field when there are `parts` parts in the liquid. */
export const shapeRes = (parts: number): number => (parts > FEW ? RES_MANY : RES);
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
  /** Open and coarse (a live mesh): at least this half thickness (mesh units), else a thin sheet falls between the voxels. */
  shell?: number;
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
  const steps: number[] = [];
  for (let z = -1; z <= 0; z++)
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) if (z < 0 || y < 0 || (y === 0 && x < 0)) steps.push(x, y, z, Math.hypot(x, y, z) * voxel);
  const n = data.length;
  for (const dir of [1, -1]) {
    let x = dir > 0 ? 0 : nx - 1;
    let y = dir > 0 ? 0 : ny - 1;
    let z = dir > 0 ? 0 : nz - 1;
    for (let k = 0; k < n; k++) {
      const i = dir > 0 ? k : n - 1 - k;
      let best = dist[i];
      for (let s = 0; s < steps.length; s += 4) {
        const a = x + steps[s] * dir;
        const b = y + steps[s + 1] * dir;
        const c = z + steps[s + 2] * dir;
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
        const d = dist[a + nx * (b + ny * c)] + steps[s + 3];
        if (d < best) best = d;
      }
      dist[i] = best;
      x += dir;
      if (x < 0 || x >= nx) {
        x = dir > 0 ? 0 : nx - 1;
        y += dir;
        if (y < 0 || y >= ny) {
          y = dir > 0 ? 0 : ny - 1;
          z += dir;
        }
      }
    }
  }
  for (let i = 0; i < data.length; i++) if (dist[i] < 1e9) data[i] = data[i] < 0 ? -dist[i] : dist[i];
}

/** A live mesh keeps its triangles from frame to frame: whether it is open is looked at once. */
const liveOpen = new WeakMap<Uint32Array, boolean>();
function openOf(mesh: ThingMesh): boolean {
  let o = liveOpen.get(mesh.indices);
  if (o === undefined) liveOpen.set(mesh.indices, (o = !isWatertight(mesh)));
  return o;
}

const cache = new Map<string, ShapeField | null>();
let cached = 0;

/**
 * The field of a mesh, or null when the liquid should use its box (it is a box, or too big to measure). Cached by mesh content and
 * resolution. A live mesh (new positions every frame) gets a coarse field, and never a box: it may stop being one the next frame.
 */
export function shapeFieldOf(mesh: ThingMesh & { liveKey?: string }, res = RES): ShapeField | null {
  if (mesh.indices.length / 3 > MAX_TRIS) return null;
  const live = !!mesh.liveKey;
  const across = live ? Math.min(res, RES_LIVE) : res;
  const key = `${meshKey(mesh)}@${across}${live ? 'l' : ''}`;
  let f = cache.get(key);
  if (f !== undefined) {
    cache.delete(key);
    cache.set(key, f);
    return f;
  }
  const { min, max } = mesh.bounds;
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const longest = Math.max(...size);
  f = null;
  if (longest > 0 && Number.isFinite(longest) && !(!live && isWatertight(mesh) && Math.abs(volumeOf(mesh)) >= BOXY * size[0] * size[1] * size[2])) {
    const voxel = voxelFor(longest, 0, across);
    const sdf = live ? buildSdf(mesh, voxel, 1, openOf(mesh)) : buildSdf(mesh, voxel);
    fillFar(sdf.data, sdf.dims, sdf.voxel);
    f = { key, dims: sdf.dims, lo: sdf.lo, voxel: sdf.voxel, data: sdf.data, open: sdf.open, ...(live && sdf.open ? { shell: 0.6 * sdf.voxel } : {}) };
  }
  cache.set(key, f);
  cached += f?.data.length ?? 0;
  while (cache.size > CACHE_FIELDS || cached > CACHE_FLOATS) {
    const [old, v] = cache.entries().next().value as [string, ShapeField | null];
    cache.delete(old);
    cached -= v?.data.length ?? 0;
  }
  return f;
}

const stretched = new Map<string, ThingMesh & { liveKey?: string }>();

/** The mesh with a stretch put into its positions (the solver's axes are then unit and its size 1). Cached by content and stretch. */
export function stretchedMesh(mesh: ThingMesh & { liveKey?: string }, scale: readonly [number, number, number]): ThingMesh & { liveKey?: string } {
  const key = `${meshKey(mesh)}*${scale.join(',')}${mesh.liveKey ? 'l' : ''}`;
  let out = stretched.get(key);
  if (out) return out;
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i++) positions[i] = mesh.positions[i] * scale[i % 3];
  const at = (v: readonly number[]) => [v[0] * scale[0], v[1] * scale[1], v[2] * scale[2]] as [number, number, number];
  out = { positions, indices: mesh.indices, bounds: { min: at(mesh.bounds.min), max: at(mesh.bounds.max) }, ...(mesh.liveKey ? { liveKey: mesh.liveKey } : {}) };
  if (stretched.size >= 64) stretched.delete(stretched.keys().next().value as string);
  stretched.set(key, out);
  return out;
}
