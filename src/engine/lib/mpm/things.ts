/**
 * Material Solver, "Things in the way": 3D models wired in act as solid objects the material piles on, flows around and is pushed by.
 * This file is the processor side (pure numbers, no graphics card): the signed distance field of a mesh in the mesh's own space, the
 * poses (position, turn, size) of every object per frame, and the per-substep records the grid pass reads. The solver uploads them.
 *
 * Distance field: a grid of voxels over the mesh's bounds plus a margin. Voxels within BAND voxels of a triangle hold the exact
 * distance to it (negative inside); farther ones hold plus or minus (BAND + 1) voxels. A closed mesh gets its sign by counting crossings
 * of a ray along x. An open mesh (a cup, a plane) has no inside: the field is the plain distance and the solver gives it a thickness of
 * 1.5 grid cells, so it still holds material.
 *
 * Motion: every frame has one pose per object (recorded by the node, see ThingFrames). The substeps of frame f blend the poses of
 * frame f - 1 and f, and a record holds what the grid pass needs for the end of that substep: world to local (3 x 4), the velocity the
 * object gives to a point at a place (3 x 4) and the size. Same recorded poses = same bytes, so scrubbing equals playing.
 */
import type { ModelValue } from '../../types';

/** Most objects at once (the rest are left out; the node says so). */
export const MAX_THINGS = 8;
/** vec4 slots one object takes in a substep record: 3 world-to-local rows, 3 velocity rows, 1 size / enabled. */
export const THING_V4 = 7;
/** vec4 slots of a whole substep record. */
export const RECORD_V4 = MAX_THINGS * THING_V4;
/** Voxels around a triangle that hold an exact distance. */
export const BAND = 3;
/** Voxels across the long side of an object's field: at most / at least. */
const MAX_RES = 56;
const MIN_RES = 16;
/** Half the thickness of an open mesh, in grid cells (a total of 1.5). */
export const SHELL_HALF_CELLS = 0.75;
/** How far outside a surface a grid node already feels it, in grid cells. */
export const SKIN_CELLS = 0.5;

export interface ThingMesh {
  positions: Float32Array;
  indices: Uint32Array;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

export interface ThingPart {
  mesh: ThingMesh;
  /** Model -> scene, column-major 4x4. */
  matrix: number[];
}

/** The parts of the wired models, the first `MAX_THINGS` of them; `ignored` counts the rest. */
export function partsOfModels(models: readonly (ModelValue | null | undefined)[]): { parts: ThingPart[]; ignored: number } {
  const parts: ThingPart[] = [];
  let ignored = 0;
  for (const m of models) {
    if (!m || m.kind !== 'model') continue;
    for (const part of m.parts) {
      const mesh = part.mesh;
      if (!mesh || !mesh.indices || mesh.indices.length < 3 || !part.matrix || part.matrix.length < 16) continue;
      if (parts.length >= MAX_THINGS) ignored++;
      else parts.push({ mesh, matrix: part.matrix });
    }
  }
  return { parts, ignored };
}

/* ---- a name for a mesh --------------------------------------------------------------------------------------------------- */

const keys = new WeakMap<object, string>();

/** A short name made from the content of a mesh (computed once per mesh object): the same shape rebuilt gives the same name. */
export function meshKey(mesh: ThingMesh): string {
  let k = keys.get(mesh);
  if (k) return k;
  let h = 2166136261;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v & 0xffff), 16777619);
    h = Math.imul(h ^ (v >>> 16), 16777619);
  };
  const p = mesh.positions;
  const stride = Math.max(1, Math.floor(p.length / 3 / 4096));
  for (let i = 0; i < p.length / 3; i += stride) {
    mix(Math.round(p[i * 3] * 1e4) | 0);
    mix(Math.round(p[i * 3 + 1] * 1e4) | 0);
    mix(Math.round(p[i * 3 + 2] * 1e4) | 0);
  }
  const ix = mesh.indices;
  const s2 = Math.max(1, Math.floor(ix.length / 4096));
  for (let i = 0; i < ix.length; i += s2) mix(ix[i] | 0);
  k = `${p.length / 3}.${ix.length / 3}.${(h >>> 0).toString(36)}`;
  keys.set(mesh, k);
  return k;
}

/** Everything about the parts that makes the field different (not where they are). */
export const thingsKey = (parts: readonly ThingPart[], ignored = 0): string => (parts.length ? `${parts.map((p) => meshKey(p.mesh)).join('+')}${ignored ? `!${ignored}` : ''}` : '');

/* ---- distance field ------------------------------------------------------------------------------------------------------ */

export interface ThingSdf {
  dims: [number, number, number];
  /** Where the field's first corner is, in the mesh's own space. */
  lo: [number, number, number];
  /** Voxel size, mesh units. */
  voxel: number;
  /** x + nx * (y + ny * z), mesh units, negative inside (closed meshes only). */
  data: Float32Array;
  /** The mesh has holes (not watertight): no inside, the solver gives it a thickness. */
  open: boolean;
}

type V3 = [number, number, number];

const sq = (x: number, y: number, z: number) => x * x + y * y + z * z;

/** Squared distance from p to the triangle abc (Ericson, Real-Time Collision Detection). */
function dist2Tri(px: number, py: number, pz: number, a: V3, b: V3, c: V3): number {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return sq(apx, apy, apz);
  const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return sq(bpx, bpy, bpz);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return sq(apx - v * abx, apy - v * aby, apz - v * abz);
  }
  const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return sq(cpx, cpy, cpz);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return sq(apx - w * acx, apy - w * acy, apz - w * acz);
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return sq(bpx - w * (c[0] - b[0]), bpy - w * (c[1] - b[1]), bpz - w * (c[2] - b[2]));
  }
  const den = 1 / (va + vb + vc);
  const v = vb * den;
  const w = vc * den;
  return sq(apx - abx * v - acx * w, apy - aby * v - acy * w, apz - abz * v - acz * w);
}

/** Is every edge shared by an even number of triangles (welding vertices at the same place)? Then a ray count tells inside from outside. */
export function isWatertight(mesh: ThingMesh): boolean {
  const p = mesh.positions;
  const ext = Math.max(1e-9, mesh.bounds.max[0] - mesh.bounds.min[0], mesh.bounds.max[1] - mesh.bounds.min[1], mesh.bounds.max[2] - mesh.bounds.min[2]);
  const q = ext * 1e-5;
  const weld = new Map<string, number>();
  const vid = (i: number): number => {
    const k = `${Math.round(p[i * 3] / q)},${Math.round(p[i * 3 + 1] / q)},${Math.round(p[i * 3 + 2] / q)}`;
    let v = weld.get(k);
    if (v === undefined) weld.set(k, (v = weld.size));
    return v;
  };
  const ix = mesh.indices;
  const tris = Math.floor(ix.length / 3);
  if (tris < 4) return false;
  const edges = new Map<number, number>();
  const add = (a: number, b: number) => {
    if (a === b) return;
    const k = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    edges.set(k, (edges.get(k) ?? 0) + 1);
  };
  for (let t = 0; t < tris; t++) {
    const a = vid(ix[t * 3]);
    const b = vid(ix[t * 3 + 1]);
    const c = vid(ix[t * 3 + 2]);
    add(a, b);
    add(b, c);
    add(c, a);
  }
  for (const n of edges.values()) if (n % 2 !== 0) return false;
  return edges.size > 0;
}

/** The voxel size for an object `longest` long (mesh units): about half a grid cell, but 16 to 56 voxels across (`maxRes`, the liquid asks for more). `cell` is the cell size in mesh units. */
export function voxelFor(longest: number, cell: number, maxRes = MAX_RES): number {
  const l = Math.max(1e-6, longest);
  return Math.min(l / MIN_RES, Math.max(l / maxRes, 0.5 * cell));
}

/**
 * The distance field of a mesh. Pure; a few milliseconds for a few thousand triangles. `bandVoxels` narrows the exact part (much
 * faster for a mesh measured every frame); `open` saves the watertight test when it is known.
 */
export function buildSdf(mesh: ThingMesh, voxel: number, bandVoxels = BAND, knownOpen?: boolean): ThingSdf {
  const { min, max } = mesh.bounds;
  const pad = BAND + 1;
  const dims: V3 = [0, 0, 0];
  const lo: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    dims[k] = Math.max(1, Math.ceil((max[k] - min[k]) / voxel)) + 2 * pad;
    lo[k] = min[k] - pad * voxel;
  }
  const [nx, ny, nz] = dims;
  const n = nx * ny * nz;
  const far = (bandVoxels + 1) * voxel;
  const d2 = new Float32Array(n).fill(far * far);
  const p = mesh.positions;
  const ix = mesh.indices;
  const tris = Math.floor(ix.length / 3);
  const a: V3 = [0, 0, 0], b: V3 = [0, 0, 0], c: V3 = [0, 0, 0];
  const band = bandVoxels * voxel;
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      a[k] = p[ix[t * 3] * 3 + k];
      b[k] = p[ix[t * 3 + 1] * 3 + k];
      c[k] = p[ix[t * 3 + 2] * 3 + k];
    }
    const i0: V3 = [0, 0, 0], i1: V3 = [0, 0, 0];
    let skip = false;
    for (let k = 0; k < 3; k++) {
      const l = Math.min(a[k], b[k], c[k]) - band;
      const h = Math.max(a[k], b[k], c[k]) + band;
      // a narrowed band takes only the voxels inside it
      i0[k] = Math.max(0, (bandVoxels < BAND ? Math.ceil : Math.floor)((l - lo[k]) / voxel - 0.5));
      i1[k] = Math.min(dims[k] - 1, (bandVoxels < BAND ? Math.floor : Math.ceil)((h - lo[k]) / voxel - 0.5));
      if (!(i0[k] <= i1[k])) skip = true;
    }
    if (skip) continue;
    for (let z = i0[2]; z <= i1[2]; z++) {
      const pz = lo[2] + (z + 0.5) * voxel;
      for (let y = i0[1]; y <= i1[1]; y++) {
        const py = lo[1] + (y + 0.5) * voxel;
        let o = nx * (y + ny * z) + i0[0];
        for (let x = i0[0]; x <= i1[0]; x++, o++) {
          const d = dist2Tri(lo[0] + (x + 0.5) * voxel, py, pz, a, b, c);
          if (d < d2[o]) d2[o] = d;
        }
      }
    }
  }
  const open = knownOpen ?? !isWatertight(mesh);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = Math.sqrt(d2[i]);
  if (!open) {
    // sign: cross rows along x and count the triangles in front of each voxel centre (a little off-grid so no ray runs along an edge)
    const jy = 0.0137 * voxel;
    const jz = 0.0071 * voxel;
    const rows: number[][] = new Array(ny * nz);
    for (let t = 0; t < tris; t++) {
      const ax = p[ix[t * 3] * 3], ay = p[ix[t * 3] * 3 + 1], az = p[ix[t * 3] * 3 + 2];
      const bx = p[ix[t * 3 + 1] * 3], by = p[ix[t * 3 + 1] * 3 + 1], bz = p[ix[t * 3 + 1] * 3 + 2];
      const cx = p[ix[t * 3 + 2] * 3], cy = p[ix[t * 3 + 2] * 3 + 1], cz = p[ix[t * 3 + 2] * 3 + 2];
      const det = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      if (Math.abs(det) < 1e-18) continue; // edge-on to the ray
      const y0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - jy - lo[1]) / voxel - 0.5));
      const y1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - jy - lo[1]) / voxel - 0.5));
      const z0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - jz - lo[2]) / voxel - 0.5));
      const z1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - jz - lo[2]) / voxel - 0.5));
      for (let z = z0; z <= z1; z++) {
        const qz = lo[2] + (z + 0.5) * voxel + jz;
        for (let y = y0; y <= y1; y++) {
          const qy = lo[1] + (y + 0.5) * voxel + jy;
          // barycentric (u, v) of (qy, qz) in the triangle's y-z shadow
          const u = ((qy - ay) * (cz - az) - (qz - az) * (cy - ay)) / det;
          const v = ((by - ay) * (qz - az) - (bz - az) * (qy - ay)) / det;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const xHit = ax + u * (bx - ax) + v * (cx - ax);
          (rows[y + ny * z] ??= []).push(xHit);
        }
      }
    }
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++) {
        const r = rows[y + ny * z];
        if (!r || r.length < 2) continue;
        r.sort((m, k) => m - k);
        let j = 0;
        const base = nx * (y + ny * z);
        for (let x = 0; x < nx; x++) {
          const cxv = lo[0] + (x + 0.5) * voxel;
          while (j < r.length && r[j] < cxv) j++;
          if (j & 1) data[base + x] = -data[base + x];
        }
      }
  }
  for (let i = 0; i < n; i++) {
    const m = data[i] < 0 ? -1 : 1;
    data[i] = m * Math.min(far, Math.abs(data[i]));
  }
  return { dims, lo, voxel, data, open };
}

const sdfCache = new Map<string, ThingSdf>();
/** Cached by mesh content and voxel size (a few at a time). */
export function sdfFor(mesh: ThingMesh, voxel: number): ThingSdf {
  const k = `${meshKey(mesh)}|${voxel.toPrecision(5)}`;
  let s = sdfCache.get(k);
  if (!s) {
    s = buildSdf(mesh, voxel);
    if (sdfCache.size >= 24) sdfCache.delete(sdfCache.keys().next().value as string);
    sdfCache.set(k, s);
  }
  return s;
}

/** Fields side by side in one 3D picture (one slot of `slot` voxels along x each). */
export function packAtlas(sdfs: readonly ThingSdf[]): { size: [number, number, number]; slot: number; data: Float32Array } {
  const slot = Math.max(1, ...sdfs.map((s) => s.dims[0]));
  const ny = Math.max(1, ...sdfs.map((s) => s.dims[1]));
  const nz = Math.max(1, ...sdfs.map((s) => s.dims[2]));
  const w = slot * Math.max(1, sdfs.length);
  const data = new Float32Array(w * ny * nz).fill(1e3);
  sdfs.forEach((s, o) => {
    const [sx, sy, sz] = s.dims;
    for (let z = 0; z < sz; z++)
      for (let y = 0; y < sy; y++) {
        const from = sx * (y + sy * z);
        data.set(s.data.subarray(from, from + sx), o * slot + w * (y + ny * z));
      }
  });
  return { size: [w, ny, nz], slot, data };
}

/* ---- poses and per-frame matrices ---------------------------------------------------------------------------------------- */

export interface Pose {
  t: V3;
  /** Unit quaternion x y z w. */
  q: [number, number, number, number];
  s: V3;
}

/** Position, turn and size of a column-major matrix (shear is ignored). */
export function poseOf(m: readonly number[]): Pose {
  const col = (i: number): V3 => [m[i * 4], m[i * 4 + 1], m[i * 4 + 2]];
  const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
  const c0 = col(0), c1 = col(1), c2 = col(2);
  const s: V3 = [len(c0) || 1e-9, len(c1) || 1e-9, len(c2) || 1e-9];
  const x: V3 = [c0[0] / s[0], c0[1] / s[0], c0[2] / s[0]];
  const y: V3 = [c1[0] / s[1], c1[1] / s[1], c1[2] / s[1]];
  const z: V3 = [c2[0] / s[2], c2[1] / s[2], c2[2] / s[2]];
  // a mirrored matrix: flip one axis so the rest is a pure turn
  const det = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]);
  if (det < 0) {
    s[0] = -s[0];
    x[0] = -x[0];
    x[1] = -x[1];
    x[2] = -x[2];
  }
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: [number, number, number, number];
  if (tr > 0) {
    const k = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / k, (m02 - m20) / k, (m10 - m01) / k, 0.25 * k];
  } else if (m00 > m11 && m00 > m22) {
    const k = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * k, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k];
  } else if (m11 > m22) {
    const k = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / k, 0.25 * k, (m12 + m21) / k, (m02 - m20) / k];
  } else {
    const k = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / k, (m12 + m21) / k, 0.25 * k, (m10 - m01) / k];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return { t: [m[12], m[13], m[14]], q: [q[0] / l, q[1] / l, q[2] / l, q[3] / l], s };
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  let [bx, by, bz, bw] = b.q;
  let dot = a.q[0] * bx + a.q[1] * by + a.q[2] * bz + a.q[3] * bw;
  if (dot < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
    dot = -dot;
  }
  let ka = 1 - t;
  let kb = t;
  if (dot < 0.9995) {
    const th = Math.acos(Math.min(1, dot));
    const sn = Math.sin(th);
    ka = Math.sin((1 - t) * th) / sn;
    kb = Math.sin(t * th) / sn;
  }
  const q: [number, number, number, number] = [a.q[0] * ka + bx * kb, a.q[1] * ka + by * kb, a.q[2] * ka + bz * kb, a.q[3] * ka + bw * kb];
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { t: [mix(a.t[0], b.t[0]), mix(a.t[1], b.t[1]), mix(a.t[2], b.t[2])], q: [q[0] / l, q[1] / l, q[2] / l, q[3] / l], s: [mix(a.s[0], b.s[0]), mix(a.s[1], b.s[1]), mix(a.s[2], b.s[2])] };
}

/** Row-major 3 x 4 affine: [r0 (3 + translation), r1, r2]. */
type Aff = number[];

const rotation = (p: Pose): number[] => {
  const [x, y, z, w] = p.q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
};

/** Pose -> affine (local to world). */
export function affineOf(p: Pose): Aff {
  const r = rotation(p);
  return [r[0] * p.s[0], r[1] * p.s[1], r[2] * p.s[2], p.t[0], r[3] * p.s[0], r[4] * p.s[1], r[5] * p.s[2], p.t[1], r[6] * p.s[0], r[7] * p.s[1], r[8] * p.s[2], p.t[2]];
}

/** Inverse of a pose's affine (world to local). */
export function inverseAffine(p: Pose): Aff {
  const r = rotation(p);
  // inverse = S^-1 R^T: row i of the result is column i of R divided by s_i
  const inv: Aff = [];
  for (let i = 0; i < 3; i++) {
    const s = Math.abs(p.s[i]) < 1e-9 ? 1e-9 : p.s[i];
    const row = [r[i] / s, r[3 + i] / s, r[6 + i] / s];
    inv.push(row[0], row[1], row[2], -(row[0] * p.t[0] + row[1] * p.t[1] + row[2] * p.t[2]));
  }
  return inv;
}

/** Uniform size of a pose (the cube root of its volume): what a distance in the mesh's space is in the scene. */
export const sizeOf = (p: Pose): number => Math.cbrt(Math.abs(p.s[0] * p.s[1] * p.s[2])) || 1e-9;

type Mats = readonly (readonly number[] | null)[];

/** The object matrices (column-major) of every frame the node has seen, or one set that holds for every frame. */
export class ThingFrames {
  private readonly frames = new Map<number, (Pose | null)[]>();
  private readonly raw = new Map<number, string>();
  private fixed: (Pose | null)[] | null = null;
  private fixedRaw = '';

  constructor(readonly count: number) {}

  private posesOf(mats: Mats): (Pose | null)[] {
    return Array.from({ length: this.count }, (_, i) => (mats[i] ? poseOf(mats[i]!) : null));
  }
  private rawOf(mats: Mats): string {
    let s = '';
    for (let i = 0; i < this.count; i++) s += `${mats[i] ? mats[i]!.slice(0, 16).map((v) => Math.round(v * 1e5)).join(',') : '-'};`;
    return s;
  }

  /** The same set on every frame (nothing moves). Returns true when this changes what was known. */
  setStatic(mats: Mats): boolean {
    const r = this.rawOf(mats);
    if (this.fixed && this.fixedRaw === r) return false;
    this.frames.clear();
    this.raw.clear();
    this.fixed = this.posesOf(mats);
    this.fixedRaw = r;
    return true;
  }

  /** The matrices of frame `f`. Returns true when an earlier, different set was recorded for it (the run must redo it). */
  set(frame: number, mats: Mats): boolean {
    const f = Math.max(0, Math.floor(frame));
    const r = this.rawOf(mats);
    const wasFixed = this.fixed !== null;
    if (wasFixed) {
      this.fixed = null;
      this.fixedRaw = '';
    }
    const was = this.raw.get(f);
    if (was === r) return false;
    this.frames.set(f, this.posesOf(mats));
    this.raw.set(f, r);
    return was !== undefined || wasFixed;
  }

  has(frame: number): boolean {
    return this.fixed !== null || this.frames.has(Math.max(0, Math.floor(frame)));
  }

  /** The frames in 0..want that are not recorded yet. */
  missing(want: number): number[] {
    if (this.fixed) return [];
    const out: number[] = [];
    for (let f = 0; f <= want; f++) if (!this.frames.has(f)) out.push(f);
    return out;
  }

  clear(): void {
    this.frames.clear();
    this.raw.clear();
    this.fixed = null;
    this.fixedRaw = '';
  }

  /** Poses at a frame: the recorded ones, else the latest recorded before it, else the first recorded; null when nothing is known. */
  at(frame: number): (Pose | null)[] | null {
    if (this.fixed) return this.fixed;
    const f = Math.max(0, Math.floor(frame));
    const hit = this.frames.get(f);
    if (hit) return hit;
    let best = -1;
    for (const k of this.frames.keys()) if (k <= f && k > best) best = k;
    if (best >= 0) return this.frames.get(best)!;
    const first = [...this.frames.keys()].sort((a, b) => a - b)[0];
    return first === undefined ? null : this.frames.get(first)!;
  }
}

/**
 * The records of the `count` substeps that start at global step `step0` (a frame is `sub` substeps of `dt` seconds): written into `out`
 * (RECORD_V4 x 4 floats per substep). An object whose pose is unknown gets the disabled flag.
 */
export function writeRecords(out: Float32Array, frames: ThingFrames, objects: number, step0: number, count: number, sub: number, dt: number): void {
  out.fill(0, 0, count * RECORD_V4 * 4);
  const cache = new Map<number, (Pose | null)[] | null>();
  const at = (f: number) => {
    if (!cache.has(f)) cache.set(f, frames.at(f));
    return cache.get(f)!;
  };
  for (let j = 0; j < count; j++) {
    const s = step0 + j;
    const f = Math.floor(s / sub);
    const A = at(f);
    const B = at(f + 1);
    const t0 = (s % sub) / sub;
    const t1 = ((s % sub) + 1) / sub;
    const rec = j * RECORD_V4 * 4;
    for (let o = 0; o < objects; o++) {
      const a = A?.[o] ?? B?.[o];
      const b = B?.[o] ?? a;
      if (!a || !b) continue;
      const p0 = lerpPose(a, b, t0);
      const p1 = lerpPose(a, b, t1);
      const inv = inverseAffine(p1);
      const m0 = affineOf(p0);
      // D = M0 * inv: where this substep's end position of a point was at its start. v = (x - D x) / dt
      const D: number[] = [];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) D.push(m0[r * 4] * inv[c] + m0[r * 4 + 1] * inv[4 + c] + m0[r * 4 + 2] * inv[8 + c]);
        D.push(m0[r * 4] * inv[3] + m0[r * 4 + 1] * inv[7] + m0[r * 4 + 2] * inv[11] + m0[r * 4 + 3]);
      }
      const base = rec + o * THING_V4 * 4;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) out[base + r * 4 + c] = inv[r * 4 + c];
        for (let c = 0; c < 3; c++) out[base + 12 + r * 4 + c] = ((r === c ? 1 : 0) - D[r * 4 + c]) / dt;
        out[base + 12 + r * 4 + 3] = -D[r * 4 + 3] / dt;
      }
      out[base + 24] = sizeOf(p1);
      out[base + 25] = 1;
    }
  }
}
