import type { ModelGroup, ParsedModel } from './gen-model';

/**
 * Pure CPU mesh helpers for the nodes that change a real 3D Model (Smooth 3D, Noise Deform 3D).
 *
 * "Welding": a model file usually has several vertices at the same spot (one per uv seam or hard edge). Smoothing and bending must treat
 * them as ONE point or the surface cracks open, so every operation here works on welded ids (same position = same id) and then writes the
 * result back to every original vertex. Nothing mutates its input: every function returns new arrays / a new ParsedModel.
 */

export interface Welded {
  /** Welded id of every vertex. */
  ids: Uint32Array;
  /** Number of distinct positions. */
  count: number;
  /** xyz of every welded id. */
  pos: Float32Array;
}

/** Same position (within a tiny fraction of the model size) = same welded id. */
export function weldByPosition(positions: ArrayLike<number>): Welded {
  const n = positions.length / 3;
  let lo = [Infinity, Infinity, Infinity];
  let hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = positions[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const diag = n ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 1;
  const inv = 1 / Math.max(diag * 1e-5, 1e-12);
  const ids = new Uint32Array(n);
  const seen = new Map<string, number>();
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const key = `${Math.round(x * inv)},${Math.round(y * inv)},${Math.round(z * inv)}`;
    let id = seen.get(key);
    if (id === undefined) { id = pos.length / 3; seen.set(key, id); pos.push(x, y, z); }
    ids[i] = id;
  }
  return { ids, count: pos.length / 3, pos: Float32Array.from(pos) };
}

/** Smooth (area weighted) normal of every welded id for the triangles `indices`, positions `wpos`. Unit length. */
export function weldedNormals(indices: ArrayLike<number>, wid: ArrayLike<number>, wpos: ArrayLike<number>, count: number): Float32Array {
  const acc = new Float64Array(count * 3);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = wid[indices[t]] * 3, b = wid[indices[t + 1]] * 3, c = wid[indices[t + 2]] * 3;
    const ux = wpos[b] - wpos[a], uy = wpos[b + 1] - wpos[a + 1], uz = wpos[b + 2] - wpos[a + 2];
    const vx = wpos[c] - wpos[a], vy = wpos[c + 1] - wpos[a + 1], vz = wpos[c + 2] - wpos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { acc[o] += nx; acc[o + 1] += ny; acc[o + 2] += nz; }
  }
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
    if (l > 1e-20) { out[i * 3] = acc[i * 3] / l; out[i * 3 + 1] = acc[i * 3 + 1] / l; out[i * 3 + 2] = acc[i * 3 + 2] / l; } else out[i * 3 + 1] = 1;
  }
  return out;
}

/** Outward normals for engine meshes: the engine's front faces wind opposite to the right-hand rule (see primitive-mesh), so the plain cross product points INTO the shape. */
function outwardNormals(indices: ArrayLike<number>, wid: ArrayLike<number>, wpos: ArrayLike<number>, count: number): Float32Array {
  const n = weldedNormals(indices, wid, wpos, count);
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return n;
}

function boundsOf(p: Float32Array): ParsedModel['bounds'] {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { if (p[i + k] < min[k]) min[k] = p[i + k]; if (p[i + k] > max[k]) max[k] = p[i + k]; }
  if (!p.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/** A new model with the geometry given; materials stay shared, the rig / animation extras are dropped (the shape no longer matches them). */
export function rebuilt(src: ParsedModel, g: { positions: Float32Array; normals: Float32Array; uvs: Float32Array; colors: Uint8Array; indices: Uint32Array; groups: ModelGroup[] }, notes: string[]): ParsedModel {
  return {
    positions: g.positions, normals: g.normals, uvs: g.uvs, colors: g.colors, indices: g.indices, groups: g.groups,
    materials: src.materials,
    bounds: boundsOf(g.positions),
    vertexCount: g.positions.length / 3,
    triangleCount: g.indices.length / 3,
    hasUVs: src.hasUVs,
    hasColors: src.hasColors,
    notes: [...src.notes, ...notes],
  };
}

/** The groups of a model, or one group over all indices when it has none. */
const groupsOf = (m: ParsedModel): ModelGroup[] => (m.groups.length ? m.groups : [{ start: 0, count: m.indices.length, material: 0 }]);

/** Triangles with two corners at the same spot have no area and no neighbours worth keeping: dropped before smoothing. */
function cleanGroups(m: ParsedModel, wid: Uint32Array): { material: number; idx: Uint32Array }[] {
  return groupsOf(m).map((g) => {
    const keep: number[] = [];
    for (let t = g.start; t < g.start + g.count; t += 3) {
      const a = m.indices[t], b = m.indices[t + 1], c = m.indices[t + 2];
      if (wid[a] !== wid[b] && wid[b] !== wid[c] && wid[a] !== wid[c]) keep.push(a, b, c);
    }
    return { material: g.material, idx: Uint32Array.from(keep) };
  });
}

interface Level {
  pos: Float32Array;
  uv: Float32Array;
  col: Uint8Array;
  wid: Uint32Array;
  wpos: Float32Array;
  wcount: number;
  groups: { material: number; idx: Uint32Array }[];
}

const triCount = (l: Level): number => l.groups.reduce((s, g) => s + g.idx.length / 3, 0);

/** One step of Loop subdivision: every triangle becomes 4, old points move toward their neighbours, new points sit on the edges. Open borders stay put. */
function loopStep(L: Level): Level {
  const nv = L.pos.length / 3;
  const WN = L.wcount;
  // edges between welded points
  const edgeOf = new Map<number, number>();
  const ea: number[] = [], eb: number[] = [], faces: number[] = [], opp1: number[] = [], opp2: number[] = [];
  const edgeId = (wa: number, wb: number, opp: number): number => {
    const lo = Math.min(wa, wb), hi = Math.max(wa, wb);
    const key = lo * WN + hi;
    let id = edgeOf.get(key);
    if (id === undefined) { id = ea.length; edgeOf.set(key, id); ea.push(lo); eb.push(hi); faces.push(0); opp1.push(-1); opp2.push(-1); }
    if (faces[id] === 0) opp1[id] = opp; else if (faces[id] === 1) opp2[id] = opp;
    faces[id]++;
    return id;
  };
  for (const g of L.groups) {
    for (let t = 0; t < g.idx.length; t += 3) {
      const a = L.wid[g.idx[t]], b = L.wid[g.idx[t + 1]], c = L.wid[g.idx[t + 2]];
      edgeId(a, b, c); edgeId(b, c, a); edgeId(c, a, b);
    }
  }
  const W = L.wpos;
  // per welded point: neighbour sum / count, and its border edges
  const sum = new Float64Array(WN * 3);
  const val = new Uint32Array(WN);
  const bsum = new Float64Array(WN * 3);
  const bcnt = new Uint32Array(WN);
  const addNeighbour = (v: number, o: number, border: boolean) => {
    val[v]++;
    for (let k = 0; k < 3; k++) sum[v * 3 + k] += W[o * 3 + k];
    if (border) { bcnt[v]++; for (let k = 0; k < 3; k++) bsum[v * 3 + k] += W[o * 3 + k]; }
  };
  for (let e = 0; e < ea.length; e++) {
    const border = faces[e] !== 2;
    addNeighbour(ea[e], eb[e], border);
    addNeighbour(eb[e], ea[e], border);
  }
  const nW = new Float32Array((WN + ea.length) * 3);
  for (let v = 0; v < WN; v++) {
    const n = val[v];
    for (let k = 0; k < 3; k++) {
      const p = W[v * 3 + k];
      let r = p;
      if (bcnt[v] === 2) r = 0.75 * p + 0.125 * bsum[v * 3 + k];
      else if (bcnt[v] === 0 && n >= 3) {
        const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
        r = (1 - n * beta) * p + beta * sum[v * 3 + k];
      }
      nW[v * 3 + k] = r;
    }
  }
  for (let e = 0; e < ea.length; e++) {
    for (let k = 0; k < 3; k++) {
      const a = W[ea[e] * 3 + k], b = W[eb[e] * 3 + k];
      nW[(WN + e) * 3 + k] = faces[e] === 2 ? 0.375 * (a + b) + 0.125 * (W[opp1[e] * 3 + k] + W[opp2[e] * 3 + k]) : 0.5 * (a + b);
    }
  }
  // output vertices: every old one (own uv / colour), plus one new one per (old vertex pair) so uv seams stay seams
  const mid = new Map<number, number>();
  const mp: number[] = [], mu: number[] = [], mc: number[] = [], mw: number[] = [];
  const midpoint = (a: number, b: number): number => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = lo * nv + hi;
    let id = mid.get(key);
    if (id === undefined) {
      id = nv + mw.length;
      mid.set(key, id);
      const wa = L.wid[a], wb = L.wid[b];
      const e = edgeOf.get(Math.min(wa, wb) * WN + Math.max(wa, wb)) as number;
      mw.push(WN + e);
      mu.push((L.uv[a * 2] + L.uv[b * 2]) / 2, (L.uv[a * 2 + 1] + L.uv[b * 2 + 1]) / 2);
      for (let k = 0; k < 4; k++) mc.push(Math.round((L.col[a * 4 + k] + L.col[b * 4 + k]) / 2));
    }
    return id;
  };
  const groups = L.groups.map((g) => {
    const out = new Uint32Array(g.idx.length * 4);
    let o = 0;
    for (let t = 0; t < g.idx.length; t += 3) {
      const a = g.idx[t], b = g.idx[t + 1], c = g.idx[t + 2];
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      out.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], o);
      o += 12;
    }
    return { material: g.material, idx: out };
  });
  const total = nv + mw.length;
  const wid = new Uint32Array(total);
  wid.set(L.wid);
  wid.set(mw, nv);
  const uv = new Float32Array(total * 2);
  uv.set(L.uv);
  uv.set(mu, nv * 2);
  const col = new Uint8Array(total * 4);
  col.set(L.col);
  col.set(mc, nv * 4);
  const pos = new Float32Array(total * 3);
  for (let i = 0; i < total; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = nW[wid[i] * 3 + k];
  return { pos, uv, col, wid, wpos: nW, wcount: WN + ea.length, groups };
}

export interface SmoothResult {
  model: ParsedModel;
  /** Steps actually done (fewer than asked when the triangle cap was reached). */
  steps: number;
  /** True when fewer steps than asked were done because of the cap. */
  capped: boolean;
}

/** The most triangles Smooth 3D will make. */
export const MAX_SMOOTH_TRIANGLES = 1_500_000;

/** Loop subdivision of a whole model (`steps` 1..3), staying under `maxTriangles`. Normals are smooth; uv, colour and materials are kept. */
export function subdivideModel(m: ParsedModel, steps: number, maxTriangles = MAX_SMOOTH_TRIANGLES): SmoothResult {
  const w = weldByPosition(m.positions);
  let L: Level = { pos: m.positions, uv: m.uvs, col: m.colors, wid: w.ids, wpos: w.pos, wcount: w.count, groups: cleanGroups(m, w.ids) };
  let done = 0;
  while (done < steps && triCount(L) * 4 <= maxTriangles) { L = loopStep(L); done++; }
  const { indices, groups } = packed(L.groups);
  const wn = outwardNormals(indices, L.wid, L.wpos, L.wcount);
  const normals = new Float32Array(L.pos.length);
  for (let i = 0; i < L.wid.length; i++) for (let k = 0; k < 3; k++) normals[i * 3 + k] = wn[L.wid[i] * 3 + k];
  const model = rebuilt(m, { positions: L.pos, normals, uvs: L.uv, colors: L.col, indices, groups }, []);
  return { model, steps: done, capped: done < steps };
}

export function packed(lists: { material: number; idx: Uint32Array }[]): { indices: Uint32Array; groups: ModelGroup[] } {
  let total = 0;
  for (const l of lists) total += l.idx.length;
  const indices = new Uint32Array(total);
  const groups: ModelGroup[] = [];
  let at = 0;
  for (const l of lists) {
    if (!l.idx.length) continue;
    indices.set(l.idx, at);
    groups.push({ start: at, count: l.idx.length, material: l.material });
    at += l.idx.length;
  }
  return { indices, groups };
}

// ---------------------------------------------------------------------------------------------------------------- noise

const hash3 = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
};
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth 3D value noise, -1..1, continuous. Same input and seed always give the same number. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = fade(x - xi), fy = fade(y - yi), fz = fade(z - zi);
  const s = seed | 0;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, s);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

/** Layered noise (octaves, each twice as fine and half as strong), scaled to about -1..1. */
export function fbm3(x: number, y: number, z: number, seed: number, octaves: number): number {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(x * f, y * f, z * f, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------------------------------------------- lumps

export interface LumpOptions {
  /** How far points move, as a fraction of half the model's diagonal. */
  amount: number;
  /** Width of a lump as a fraction of the model's diagonal. */
  size: number;
  seed: number;
  /** Layers of finer lumps (1..5). */
  octaves: number;
  /** Animation angle in radians (0 = the still lumps). The lumps change smoothly and are the same again after a full turn. */
  theta: number;
}

interface LumpBase { w: Welded; normals: Float32Array; centre: number[]; diag: number }
const lumpBases = new WeakMap<ParsedModel, LumpBase>();

function lumpBase(m: ParsedModel): LumpBase {
  let b = lumpBases.get(m);
  if (!b) {
    const w = weldByPosition(m.positions);
    const bb = m.bounds;
    b = {
      w,
      normals: outwardNormals(m.indices, w.ids, w.pos, w.count),
      centre: [0, 1, 2].map((k) => (bb.min[k] + bb.max[k]) / 2),
      diag: Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]) || 1,
    };
    lumpBases.set(m, b);
  }
  return b;
}

/** Moves every point along its smooth normal by 3D noise (worked out in the model's own space), then recomputes the normals. Amount 0 returns the same positions. */
export function lumpModel(m: ParsedModel, o: LumpOptions): ParsedModel {
  if (o.amount === 0) return m;
  const { w, normals, centre, diag } = lumpBase(m);
  const reach = o.amount * diag * 0.5;
  const freq = 1 / Math.max(o.size * diag, 1e-9);
  const oct = Math.min(5, Math.max(1, Math.round(o.octaves)));
  const c = Math.cos(o.theta), s = Math.sin(o.theta);
  const moved = new Float32Array(w.pos.length);
  for (let i = 0; i < w.count; i++) {
    const x = (w.pos[i * 3] - centre[0]) * freq + 0.37, y = (w.pos[i * 3 + 1] - centre[1]) * freq + 0.71, z = (w.pos[i * 3 + 2] - centre[2]) * freq + 0.13;
    let n = c * fbm3(x, y, z, o.seed, oct);
    if (s !== 0) n += s * fbm3(x, y, z, o.seed + 7919, oct);
    const d = reach * n;
    for (let k = 0; k < 3; k++) moved[i * 3 + k] = w.pos[i * 3 + k] + normals[i * 3 + k] * d;
  }
  const wn = outwardNormals(m.indices, w.ids, moved, w.count);
  const positions = new Float32Array(m.positions.length);
  const nrm = new Float32Array(m.positions.length);
  for (let i = 0; i < w.ids.length; i++) {
    const id = w.ids[i];
    for (let k = 0; k < 3; k++) { positions[i * 3 + k] = moved[id * 3 + k]; nrm[i * 3 + k] = wn[id * 3 + k]; }
  }
  return rebuilt(m, { positions, normals: nrm, uvs: m.uvs, colors: m.colors, indices: m.indices, groups: m.groups }, []);
}

// ---------------------------------------------------------------------------------------------------------------- caches

/** Remembers results per input mesh object and a settings key (a few per mesh), so a still graph never rebuilds. Weak: gone with the mesh. */
export class MeshCache<T> {
  private map = new WeakMap<object, Map<string, T>>();
  constructor(private readonly perMesh = 3) {}
  get(mesh: object, key: string, make: () => T): T {
    let m = this.map.get(mesh);
    if (!m) this.map.set(mesh, (m = new Map()));
    let v = m.get(key);
    if (v !== undefined) { m.delete(key); m.set(key, v); return v; }
    v = make();
    m.set(key, v);
    while (m.size > this.perMesh) m.delete(m.keys().next().value as string);
    return v;
  }
}

let nextId = 1;
const ids = new WeakMap<object, number>();
/** A small number that stands for a mesh object (for naming a GPU buffer that follows it). */
export const meshId = (m: object): number => { let i = ids.get(m); if (!i) ids.set(m, (i = nextId++)); return i; };
