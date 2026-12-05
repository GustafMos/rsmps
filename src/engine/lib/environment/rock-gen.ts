import { computeBounds, type ParsedModel } from '../gen-model';

/**
 * Procedural rocks (the Rock node). A rock starts as a cube-sphere (a cube whose points are pushed onto a ball, so the grid is even
 * everywhere), is pushed in and out by seeded noise, cut by a few random planes ("chips", the flat sharp facets), squashed or stretched by
 * its kind, scaled so its longest side is `size` metres, and has its bottom flattened so it sits on y = 0 with its base centred on the origin.
 *
 * Everything is a pure function of the numbers in a RockSpec: same spec = same rock, no Math.random anywhere.
 * Shape (positions, uvs, normals) and colour (vertex colours: rock colour, colour variation, moss) are built apart, so recolouring never re-shapes.
 */

export type RockKind = 'boulder' | 'pebble' | 'slab' | 'standing' | 'shard';
export const ROCK_KINDS: readonly RockKind[] = ['boulder', 'pebble', 'slab', 'standing', 'shard'];

interface KindDef {
  /** Relative width (x), height (y), depth (z) before scaling to the size. */
  stretch: [number, number, number];
  /** How strongly the noise bumps the surface. */
  bump: number;
  /** Chips a rock of this kind gets on top of those the Sharp edges setting adds. */
  chips: number;
  /** 0 = same width all the way up, 1 = comes to a point. */
  taper: number;
  /** Part of the height (from the lowest point) that is cut off flat to make the base. */
  flat: number;
}

const KINDS: Record<RockKind, KindDef> = {
  boulder: { stretch: [1, 0.78, 0.9], bump: 1, chips: 3, taper: 0, flat: 0.16 },
  pebble: { stretch: [1, 0.58, 0.8], bump: 0.45, chips: 0, taper: 0, flat: 0.1 },
  slab: { stretch: [1, 0.2, 0.72], bump: 0.7, chips: 4, taper: 0, flat: 0.2 },
  standing: { stretch: [0.42, 1, 0.32], bump: 0.8, chips: 3, taper: 0.3, flat: 0.05 },
  shard: { stretch: [0.3, 1, 0.3], bump: 0.4, chips: 8, taper: 0.9, flat: 0.04 },
};

export const rockKindOf = (v: unknown): RockKind => (ROCK_KINDS.includes(v as RockKind) ? (v as RockKind) : 'boulder');

/** Cube-sphere grid cells per cube edge for each detail level (triangles = 12 x n x n). */
export const ROCK_DETAIL: Record<string, number> = { low: 10, normal: 16, high: 22 };

/** The numbers that shape a rock. Anything not here (colour, moss) does not re-shape it. */
export interface RockShape {
  kind: RockKind;
  seed: number;
  /** Length of the longest side, metres. */
  size: number;
  /** 0..1 */
  roughness: number;
  /** 0..1: 0 smooth and worn, 1 many sharp facets. */
  sharp: number;
  detail: 'low' | 'normal' | 'high';
  /** Extra stretch multipliers (1 = the kind's own). */
  stretch: [number, number, number];
  /** Flat facets on every triangle (a faceted look), instead of smoothing across soft edges. */
  flat: boolean;
}

export const rockShapeKey = (s: RockShape): string => [s.kind, s.seed, s.size, s.roughness, s.sharp, s.detail, ...s.stretch, s.flat ? 1 : 0].join('|');

/** Seeded random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = (Math.imul(Math.floor(seed) | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise 0..1. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const wx = fx * fx * (3 - 2 * fx), wy = fy * fy * (3 - 2 * fy), wz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(ix + dx, iy + dy, iz + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), wx), l(c(0, 1, 0), c(1, 1, 0), wx), wy),
    l(l(c(0, 0, 1), c(1, 0, 1), wx), l(c(0, 1, 1), c(1, 1, 1), wx), wy),
    wz,
  );
}

/** Geometry of one rock: unwelded corners (3 per triangle) so each corner can carry its own normal and picture position. */
export interface RockGeometry {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  bounds: ParsedModel['bounds'];
  triangleCount: number;
}

export function buildRockGeometry(s: RockShape): RockGeometry {
  const kind = KINDS[s.kind];
  const n = ROCK_DETAIL[s.detail] ?? ROCK_DETAIL.normal;
  const rand = rng(s.seed * 7919 + 13);
  const nSeed = Math.floor(s.seed * 31 + 5);
  const o1 = rand() * 100, o2 = rand() * 100, o3 = rand() * 100;

  // 1. cube-sphere vertices, shared along cube edges (identified by whole-number cube coordinates)
  const side = n + 1;
  const index = new Map<number, number>();
  const pos: number[] = [];
  const vertex = (i: number, j: number, k: number): number => {
    const key = i + side * (j + side * k);
    const hit = index.get(key);
    if (hit !== undefined) return hit;
    const x = (i / n) * 2 - 1, y = (j / n) * 2 - 1, z = (k / n) * 2 - 1;
    const dx = x * Math.sqrt(1 - (y * y) / 2 - (z * z) / 2 + (y * y * z * z) / 3);
    const dy = y * Math.sqrt(1 - (z * z) / 2 - (x * x) / 2 + (z * z * x * x) / 3);
    const dz = z * Math.sqrt(1 - (x * x) / 2 - (y * y) / 2 + (x * x * y * y) / 3);
    pos.push(dx, dy, dz);
    index.set(key, pos.length / 3 - 1);
    return pos.length / 3 - 1;
  };
  const tris: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => tris.push(a, b, c, a, c, d);
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      quad(vertex(0, a, b), vertex(0, a + 1, b), vertex(0, a + 1, b + 1), vertex(0, a, b + 1));
      quad(vertex(n, a, b), vertex(n, a + 1, b), vertex(n, a + 1, b + 1), vertex(n, a, b + 1));
      quad(vertex(a, 0, b), vertex(a + 1, 0, b), vertex(a + 1, 0, b + 1), vertex(a, 0, b + 1));
      quad(vertex(a, n, b), vertex(a + 1, n, b), vertex(a + 1, n, b + 1), vertex(a, n, b + 1));
      quad(vertex(a, b, 0), vertex(a + 1, b, 0), vertex(a + 1, b + 1, 0), vertex(a, b + 1, 0));
      quad(vertex(a, b, n), vertex(a + 1, b, n), vertex(a + 1, b + 1, n), vertex(a, b + 1, n));
    }
  }
  const p = Float32Array.from(pos);
  const vc = p.length / 3;

  // 2. noise bumps along each point's direction (three sizes of bump, big to small)
  const amp = (0.05 + 0.4 * s.roughness) * kind.bump;
  for (let v = 0; v < vc; v++) {
    const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
    const d =
      (noise3(x * 1.3 + o1, y * 1.3 + o2, z * 1.3 + o3, nSeed) - 0.5) * 1.0 +
      (noise3(x * 2.9 + o2, y * 2.9 + o3, z * 2.9 + o1, nSeed + 1) - 0.5) * 0.5 +
      (noise3(x * 6.1 + o3, y * 6.1 + o1, z * 6.1 + o2, nSeed + 2) - 0.5) * 0.24;
    const r = Math.max(0.35, 1 + d * amp * 2);
    p[v * 3] = x * r; p[v * 3 + 1] = y * r; p[v * 3 + 2] = z * r;
  }

  // 3. chips: every random plane that cuts into the rock flattens what is beyond it
  const chips = Math.round(s.sharp * (12 + kind.chips * 2) + kind.chips * 0.4);
  for (let c = 0; c < chips; c++) {
    let nx = rand() * 2 - 1, ny = rand() * 2 - 1, nz = rand() * 2 - 1;
    if (s.kind === 'shard' || s.kind === 'standing') ny = ny * 0.5 + (rand() - 0.2) * 0.8; // lean the cuts toward the sides and top
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const dist = 0.52 + rand() * 0.3;
    for (let v = 0; v < vc; v++) {
      const over = p[v * 3] * nx + p[v * 3 + 1] * ny + p[v * 3 + 2] * nz - dist;
      if (over > 0) { p[v * 3] -= nx * over; p[v * 3 + 1] -= ny * over; p[v * 3 + 2] -= nz * over; }
    }
  }

  // 4. the kind's proportions, then a taper toward the top
  const sx = kind.stretch[0] * s.stretch[0], sy = kind.stretch[1] * s.stretch[1], sz = kind.stretch[2] * s.stretch[2];
  let lo = Infinity, hi = -Infinity;
  for (let v = 0; v < vc; v++) {
    p[v * 3] *= sx; p[v * 3 + 1] *= sy; p[v * 3 + 2] *= sz;
    lo = Math.min(lo, p[v * 3 + 1]); hi = Math.max(hi, p[v * 3 + 1]);
  }
  if (kind.taper > 0) {
    for (let v = 0; v < vc; v++) {
      const t = (p[v * 3 + 1] - lo) / Math.max(1e-6, hi - lo);
      const k = 1 - kind.taper * Math.pow(t, 1.4) * 0.95;
      p[v * 3] *= k; p[v * 3 + 2] *= k;
    }
  }

  // 5. scale so the longest side is `size`, then cut the base flat and stand it on y = 0 with its base centred on the origin
  const ext = computeBounds(p);
  const longest = Math.max(ext.max[0] - ext.min[0], ext.max[1] - ext.min[1], ext.max[2] - ext.min[2]) || 1;
  const k = Math.max(0.001, s.size) / longest;
  for (let i = 0; i < p.length; i++) p[i] *= k;
  const e2 = computeBounds(p);
  const floor = e2.min[1] + kind.flat * (e2.max[1] - e2.min[1]);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let v = 0; v < vc; v++) {
    if (p[v * 3 + 1] < floor) p[v * 3 + 1] = floor;
    // the base centre: where the rock touches the ground
    if (p[v * 3 + 1] <= floor + 1e-5) {
      minX = Math.min(minX, p[v * 3]); maxX = Math.max(maxX, p[v * 3]);
      minZ = Math.min(minZ, p[v * 3 + 2]); maxZ = Math.max(maxZ, p[v * 3 + 2]);
    }
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  for (let v = 0; v < vc; v++) { p[v * 3] -= cx; p[v * 3 + 1] -= floor; p[v * 3 + 2] -= cz; }
  // cutting the base shortened the rock: scale again so the longest side is exactly the size (the base stays on y = 0)
  const e3 = computeBounds(p);
  const k2 = Math.max(0.001, s.size) / (Math.max(e3.max[0] - e3.min[0], e3.max[1] - e3.min[1], e3.max[2] - e3.min[2]) || 1);
  for (let i = 0; i < p.length; i++) p[i] *= k2;

  // 6. outward winding, unwelded corners with creased normals, box-projected picture positions
  const fb = computeBounds(p);
  const cen = [(fb.min[0] + fb.max[0]) / 2, (fb.min[1] + fb.max[1]) / 2, (fb.min[2] + fb.max[2]) / 2];
  // flattening the base collapses some triangles to nothing: drop them
  const keep: number[] = [];
  for (let f = 0; f < tris.length / 3; f++) {
    const a = tris[f * 3] * 3, b = tris[f * 3 + 1] * 3, c = tris[f * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-10) keep.push(tris[f * 3], tris[f * 3 + 1], tris[f * 3 + 2]);
  }
  const faceN = new Float32Array((keep.length / 3) * 3);
  const idx = Uint32Array.from(keep);
  for (let f = 0; f < idx.length / 3; f++) {
    const a = idx[f * 3] * 3, b = idx[f * 3 + 1] * 3, c = idx[f * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (p[a] + p[b] + p[c]) / 3 - cen[0], my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3 - cen[1], mz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3 - cen[2];
    // outward = away from the middle of the rock (screen counter-clockwise seen from outside, like the other meshes)
    if (nx * mx + ny * my + nz * mz <= 0) { const t = idx[f * 3 + 1]; idx[f * 3 + 1] = idx[f * 3 + 2]; idx[f * 3 + 2] = t; nx = -nx; ny = -ny; nz = -nz; }
    faceN[f * 3] = nx; faceN[f * 3 + 1] = ny; faceN[f * 3 + 2] = nz;
  }
  return unweld(p, idx, faceN, s, computeBounds(p));
}

function unweld(p: Float32Array, idx: Uint32Array, faceN: Float32Array, s: RockShape, bounds: ParsedModel['bounds']): RockGeometry {
  const tc = idx.length / 3;
  const vc = p.length / 3;
  // faces around each welded vertex
  const around: number[][] = Array.from({ length: vc }, () => []);
  for (let f = 0; f < tc; f++) for (let c = 0; c < 3; c++) around[idx[f * 3 + c]].push(f);
  const unit = new Float32Array(tc * 3);
  for (let f = 0; f < tc; f++) {
    const l = Math.hypot(faceN[f * 3], faceN[f * 3 + 1], faceN[f * 3 + 2]) || 1;
    unit[f * 3] = faceN[f * 3] / l; unit[f * 3 + 1] = faceN[f * 3 + 1] / l; unit[f * 3 + 2] = faceN[f * 3 + 2] / l;
  }
  // soft edges (smooth across) when the angle between two faces is under this; Sharp edges narrows it, flat shading makes it 0
  const maxAngle = s.flat ? 0 : 80 - 60 * s.sharp;
  const cosLimit = s.flat ? 2 : Math.cos((maxAngle * Math.PI) / 180);
  const positions = new Float32Array(tc * 9);
  const normals = new Float32Array(tc * 9);
  const uvs = new Float32Array(tc * 6);
  const out = new Uint32Array(tc * 3);
  const ext = [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]];
  const longest = Math.max(ext[0], ext[1], ext[2]) || 1;
  for (let f = 0; f < tc; f++) {
    const fx = unit[f * 3], fy = unit[f * 3 + 1], fz = unit[f * 3 + 2];
    // the axis the face looks along most picks the picture side (box projection)
    const ax = Math.abs(fx), ay = Math.abs(fy), az = Math.abs(fz);
    for (let c = 0; c < 3; c++) {
      // the engine draws counter-clockwise faces seen from outside with z mirrored, so the corner order is reversed
      const v = idx[f * 3 + (c === 0 ? 0 : 3 - c)];
      const o = f * 9 + c * 3;
      positions[o] = p[v * 3]; positions[o + 1] = p[v * 3 + 1]; positions[o + 2] = p[v * 3 + 2];
      let nx = 0, ny = 0, nz = 0;
      for (const g of around[v]) {
        const gx = unit[g * 3], gy = unit[g * 3 + 1], gz = unit[g * 3 + 2];
        if (g === f || gx * fx + gy * fy + gz * fz >= cosLimit) { nx += gx; ny += gy; nz += gz; }
      }
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-9) { nx = fx; ny = fy; nz = fz; } else { nx /= l; ny /= l; nz /= l; }
      normals[o] = nx; normals[o + 1] = ny; normals[o + 2] = nz;
      const x = (p[v * 3] - bounds.min[0]) / longest, y = (p[v * 3 + 1] - bounds.min[1]) / longest, z = (p[v * 3 + 2] - bounds.min[2]) / longest;
      const uo = f * 6 + c * 2;
      if (ay >= ax && ay >= az) { uvs[uo] = x; uvs[uo + 1] = 1 - z; }
      else if (ax >= az) { uvs[uo] = z; uvs[uo + 1] = 1 - y; }
      else { uvs[uo] = x; uvs[uo + 1] = 1 - y; }
      out[f * 3 + c] = f * 3 + c;
    }
  }
  return { positions, normals, uvs, indices: out, bounds, triangleCount: tc };
}

/** Colour settings: they never change the shape. */
export interface RockColor {
  /** Straight sRGB 0..1; used as-is, or (a picture is wired) left out so the picture shows through. */
  color: readonly number[];
  pictured: boolean;
  /** 0..1 */
  moss: number;
  mossColor: readonly number[];
  /** 0..1 */
  variation: number;
  seed: number;
}

export const rockColorKey = (c: RockColor): string => [...c.color.slice(0, 3), c.pictured ? 1 : 0, c.moss, ...c.mossColor.slice(0, 3), c.variation, c.seed].join('|');

/** Vertex colours (rgba8, sRGB): rock colour with patchy variation, moss on the faces that look up. */
export function rockColors(g: RockGeometry, c: RockColor): Uint8Array {
  const vc = g.positions.length / 3;
  const out = new Uint8Array(vc * 4);
  const base = c.pictured ? [1, 1, 1] : [c.color[0] ?? 0.5, c.color[1] ?? 0.5, c.color[2] ?? 0.5];
  const nSeed = Math.floor(c.seed * 31 + 77);
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let v = 0; v < vc; v++) {
    const x = g.positions[v * 3], y = g.positions[v * 3 + 1], z = g.positions[v * 3 + 2];
    const patch = noise3(x * 3 + 11, y * 3 + 3, z * 3 + 7, nSeed) - 0.5;
    const fine = noise3(x * 11, y * 11, z * 11, nSeed + 1) - 0.5;
    const shade = 1 + c.variation * (patch * 0.9 + fine * 0.5);
    const warm = c.variation * patch * 0.12;
    let r = base[0] * shade + warm, gg = base[1] * shade, b = base[2] * shade - warm;
    if (c.moss > 0) {
      const up = g.normals[v * 3 + 1] + (noise3(x * 5 + 2, y * 5, z * 5 + 9, nSeed + 2) - 0.5) * 0.5;
      const t = Math.min(1, Math.max(0, (up - 0.55 + (c.moss - 0.5) * 0.9) / 0.3));
      const m = t * t * (3 - 2 * t) * Math.min(1, c.moss * 1.4);
      const mc = c.mossColor;
      const mshade = 0.85 + (fine + 0.5) * 0.3;
      r += (mc[0] * mshade - r) * m; gg += (mc[1] * mshade - gg) * m; b += (mc[2] * mshade - b) * m;
    }
    out[v * 4] = q(r); out[v * 4 + 1] = q(gg); out[v * 4 + 2] = q(b); out[v * 4 + 3] = 255;
  }
  return out;
}

/** A finished rock mesh. */
export function rockMesh(g: RockGeometry, c: RockColor): ParsedModel {
  const vc = g.positions.length / 3;
  return {
    positions: g.positions,
    normals: g.normals,
    uvs: g.uvs,
    colors: rockColors(g, c),
    indices: g.indices,
    groups: [{ start: 0, count: g.indices.length, material: 0 }],
    materials: [{ baseColor: [1, 1, 1, 1], doubleSided: false, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null }],
    bounds: g.bounds,
    vertexCount: vc,
    triangleCount: g.triangleCount,
    hasUVs: true,
    hasColors: true,
    notes: [],
  };
}

const geoCache = new Map<string, RockGeometry>();
const meshCache = new Map<string, ParsedModel>();
const lru = <V>(m: Map<string, V>, key: string, make: () => V, max: number): V => {
  const hit = m.get(key);
  if (hit) { m.delete(key); m.set(key, hit); return hit; }
  const v = make();
  m.set(key, v);
  if (m.size > max) m.delete(m.keys().next().value as string);
  return v;
};

/** The geometry of a rock, built once per shape. */
export const cachedRockGeometry = (s: RockShape): RockGeometry => lru(geoCache, rockShapeKey(s), () => buildRockGeometry(s), 40);
/** The finished mesh, built once per shape and colour (the SAME object every frame, so the GPU keeps its upload). */
export const cachedRockMesh = (s: RockShape, c: RockColor): ParsedModel =>
  lru(meshCache, rockShapeKey(s) + '#' + rockColorKey(c), () => rockMesh(cachedRockGeometry(s), c), 40);
