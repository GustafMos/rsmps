/**
 * Scatter on Terrain, the pure part: where copies stand on the land, which model each copy is, and the matrices that put them there.
 * No GPU here (the node reads the terrain / mask back first), so every function is deterministic and testable: same inputs and seed,
 * same forest.
 *
 * Placement is dart throwing with a spatial hash (a Poisson-disc-like spread: no two copies closer than `spacing`): candidates come from
 * a seeded random generator, are accepted when they are over the land, where the Where mask is white (a grey mask is a sparser forest),
 * not too steep, and far enough from every accepted copy. When the land is full the forest simply has fewer copies than asked.
 */
import type { ModelPart } from '../../types';
import { computeBounds, computeNormals, type ParsedModel } from '../gen-model';
import { landHeight, landNormal, landUV, onLand, type HeightGrid, type Land } from './terrain-mesh';

/** A small deterministic random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = (Math.floor(seed) * 2654435761 + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A mask on a square grid (row 0 = far edge, like the terrain), values 0..1. */
export interface MaskGrid {
  size: number;
  v: Float32Array;
}

/** The mask value at texture coordinates (u, v), bilinear. */
export function maskAt(m: MaskGrid, u: number, v: number): number {
  const n = m.size;
  const fx = Math.min(1, Math.max(0, u)) * (n - 1);
  const fy = Math.min(1, Math.max(0, v)) * (n - 1);
  const x0 = Math.min(Math.max(0, n - 2), Math.floor(fx));
  const y0 = Math.min(Math.max(0, n - 2), Math.floor(fy));
  if (n < 2) return m.v[0] ?? 1;
  const tx = fx - x0;
  const ty = fy - y0;
  const a = m.v[y0 * n + x0];
  const b = m.v[y0 * n + x0 + 1];
  const c = m.v[(y0 + 1) * n + x0];
  const d = m.v[(y0 + 1) * n + x0 + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** One thing that can be planted: the parts of one wire's variant (or the whole wire), measured. */
export interface Plant {
  /** Index of the wire it came from. */
  wire: number;
  /** The variant number inside the wire (null = the wire is one object). */
  variant: number | null;
  parts: ModelPart[];
  /** Middle of the footprint and the lowest point, in the model's scene space: the spot that is set on the ground. */
  base: [number, number, number];
  /** Highest point above `base`, to size things by. */
  height: number;
}

type Mat = number[];

/** a * b, column-major 4x4. */
export function mulMat(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function partBox(part: ModelPart): { min: number[]; max: number[] } {
  const m = part.matrix;
  const { min, max } = part.mesh.bounds;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    for (let r = 0; r < 3; r++) {
      const w = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      lo[r] = Math.min(lo[r], w);
      hi[r] = Math.max(hi[r], w);
    }
  }
  return { min: lo, max: hi };
}

/**
 * Cut the wired models into things that can be planted. Each wire is one source; inside a wire, parts that carry the same `variant`
 * number are one plant (a Tree with Variants: 5 gives five plants), parts without a number are one plant together.
 */
export function plantsOf(wires: readonly ({ parts: readonly ModelPart[] } | null | undefined)[]): Plant[] {
  const out: Plant[] = [];
  wires.forEach((w, wire) => {
    if (!w) return;
    const parts = w.parts.filter((q) => q.mesh.triangleCount > 0 && q.matrix.length === 16);
    if (!parts.length) return;
    const groups = new Map<number | null, ModelPart[]>();
    for (const q of parts) {
      const k = q.variant === undefined || q.variant === null ? null : q.variant;
      const list = groups.get(k) ?? [];
      list.push(q);
      groups.set(k, list);
    }
    // parts without a number go with every numbered group only when there are no numbered groups at all
    const numbered = [...groups.keys()].filter((k) => k !== null).sort((a, b) => (a as number) - (b as number));
    const keys: (number | null)[] = numbered.length ? numbered : [null];
    for (const k of keys) {
      const list = groups.get(k) ?? [];
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const q of list) {
        const b = partBox(q);
        for (let r = 0; r < 3; r++) {
          lo[r] = Math.min(lo[r], b.min[r]);
          hi[r] = Math.max(hi[r], b.max[r]);
        }
      }
      out.push({ wire, variant: k, parts: list, base: [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], height: Math.max(1e-6, hi[1] - lo[1]) });
    }
  });
  return out;
}

export interface ScatterSpec {
  /** How many copies to try to plant. */
  count: number;
  seed: number;
  /** Scale of every copy. */
  size: number;
  /** 0..1: how much copies differ in size. */
  sizeVar: number;
  /** Turn each copy to a random heading. */
  randomTurn: boolean;
  /** Minimum distance between two copies, scene units (0 = may touch). */
  spacing: number;
  /** 0..1: how far a copy tips to follow the slope (0 = always upright). */
  lean: number;
  /** Do not plant on ground steeper than this many degrees. */
  maxSlope: number;
  /** Sink the foot of every copy into the ground by this many scene units. */
  sink: number;
  /** 0..1: random brightness / colour difference between copies. */
  colorVar: number;
}

export interface Placement {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  /** Ground normal at the spot. */
  normal: [number, number, number];
  /** Index into the plants list. */
  plant: number;
  /** Colour factors (1 = unchanged) when colour variety is on. */
  tint: [number, number, number];
}

export interface PlaceResult {
  placements: Placement[];
  /** How many were asked for. */
  asked: number;
}

/**
 * Choose where the copies stand. `weights` are the chance of each WIRE (equal when omitted); within a wire every variant is equally
 * likely. `plants` must not be empty.
 */
export function placeCopies(grid: HeightGrid, land: Land, mask: MaskGrid | null, plants: readonly Plant[], spec: ScatterSpec, weights?: readonly number[]): PlaceResult {
  const asked = Math.max(0, Math.floor(spec.count));
  const placements: Placement[] = [];
  if (!asked || !plants.length) return { placements, asked };
  const rand = rng(spec.seed);
  // plants of one wire
  const wireIds = [...new Set(plants.map((p) => p.wire))];
  const byWire = new Map<number, number[]>();
  plants.forEach((p, i) => byWire.set(p.wire, [...(byWire.get(p.wire) ?? []), i]));
  const w = wireIds.map((id) => Math.max(0, weights?.[id] ?? 1));
  const wsum = w.reduce((a, b) => a + b, 0) || wireIds.length;
  const margin = Math.min(land.width * 0.02, land.width / 4);
  const cell = Math.max(spec.spacing, land.width / 256);
  const hash = new Map<string, number[]>();
  const cellOf = (x: number, z: number): [number, number] => [Math.floor((x - land.cx) / cell), Math.floor((z - land.cz) / cell)];
  const tooClose = (x: number, z: number): boolean => {
    if (spec.spacing <= 0) return false;
    const [cx, cz] = cellOf(x, z);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const list = hash.get(`${cx + dx},${cz + dz}`);
      if (!list) continue;
      for (const i of list) {
        const q = placements[i];
        if (Math.hypot(q.x - x, q.z - z) < spec.spacing) return true;
      }
    }
    return false;
  };
  const maxSlopeCos = Math.cos((Math.min(90, Math.max(0, spec.maxSlope)) * Math.PI) / 180);
  const tries = asked * 40 + 200;
  for (let n = 0; n < tries && placements.length < asked; n++) {
    // every draw is made whether or not the candidate is kept, so the stream of random numbers does not depend on the earlier outcomes
    const rx = rand(), rz = rand(), rm = rand(), rw = rand(), rv = rand(), rs = rand(), ry = rand(), rc1 = rand(), rc2 = rand(), rc3 = rand();
    const x = land.cx + (rx - 0.5) * (land.width - 2 * margin);
    const z = land.cz + (rz - 0.5) * (land.width - 2 * margin);
    if (!onLand(land, x, z)) continue;
    if (mask) {
      const [u, v] = landUV(land, x, z);
      if (rm >= maskAt(mask, u, v)) continue;
    }
    const nrm = landNormal(grid, land, x, z);
    if (nrm[1] < maxSlopeCos) continue;
    if (tooClose(x, z)) continue;
    // which wire, then which variant of it
    let pick = rw * wsum;
    let wi = 0;
    for (; wi < w.length - 1; wi++) {
      if (pick < w[wi]) break;
      pick -= w[wi];
    }
    const list = byWire.get(wireIds[wi])!;
    const plant = list[Math.min(list.length - 1, Math.floor(rv * list.length))];
    const scale = Math.max(0.02, spec.size * (1 + (rs * 2 - 1) * Math.min(1, spec.sizeVar)));
    const k = spec.colorVar;
    const tint: [number, number, number] = [1 - k * 0.5 * rc1 + k * 0.1 * (rc2 - 0.5), 1 - k * 0.5 * rc2 + k * 0.1 * (rc3 - 0.5), 1 - k * 0.5 * rc3 + k * 0.1 * (rc1 - 0.5)];
    const idx = placements.length;
    placements.push({ x, y: landHeight(grid, land, x, z) - spec.sink, z, scale, yaw: spec.randomTurn ? ry * Math.PI * 2 : 0, normal: nrm, plant, tint });
    const [cx, cz] = cellOf(x, z);
    const key = `${cx},${cz}`;
    hash.set(key, [...(hash.get(key) ?? []), idx]);
  }
  return { placements, asked };
}

/** Rotation (3x3, row-major) that turns +y toward `to` (unit vectors), by Rodrigues. */
function tilt(to: [number, number, number]): number[] {
  const [x, y, z] = to;
  // axis = up x to = (z, 0, -x); angle = acos(y)
  const s = Math.hypot(x, z);
  if (s < 1e-9) return y >= 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const ax = z / s, az = -x / s;
  const c = y, sn = s, t = 1 - c;
  return [
    c + ax * ax * t, -az * sn, ax * az * t,
    az * sn, c, -ax * sn,
    ax * az * t, ax * sn, c + az * az * t,
  ];
}

/** The matrix that stands a plant at a placement: foot on the spot, scaled, turned, tipped with the slope by `lean`. Column-major. */
export function placementMatrix(pl: Placement, plant: Plant, lean: number): Mat {
  const l = Math.min(1, Math.max(0, lean));
  const u: [number, number, number] = [pl.normal[0] * l, 1 - l + pl.normal[1] * l, pl.normal[2] * l];
  const len = Math.hypot(u[0], u[1], u[2]) || 1;
  const R = tilt([u[0] / len, u[1] / len, u[2] / len]);
  const c = Math.cos(pl.yaw), s = Math.sin(pl.yaw);
  // yaw about +y first, then tilt: M = R * Ry
  const Ry = [c, 0, s, 0, 1, 0, -s, 0, c];
  const A = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) A[r * 3 + q] += R[r * 3 + k] * Ry[k * 3 + q];
  const sc = pl.scale;
  const b = plant.base;
  const t = [0, 1, 2].map((r) => [pl.x, pl.y, pl.z][r] - sc * (A[r * 3] * b[0] + A[r * 3 + 1] * b[1] + A[r * 3 + 2] * b[2]));
  // column-major
  return [A[0] * sc, A[3] * sc, A[6] * sc, 0, A[1] * sc, A[4] * sc, A[7] * sc, 0, A[2] * sc, A[5] * sc, A[8] * sc, 0, t[0], t[1], t[2], 1];
}

export type DetailMode = 'full' | 'balanced' | 'fast';

/** How the copies are drawn: 0 = the full model, 1 = the lighter version, 2 = the lightest. */
export type DetailLevel = 0 | 1 | 2;

/** The camera facts that decide how big a copy is on screen: where it is, how it sees, and the height of the picture in pixels. */
export interface DetailView {
  projection: 'orthographic' | 'perspective';
  position: readonly [number, number, number];
  fov: number;
  orthoSize: number;
  pixelsHigh: number;
}

/** Thresholds per mode: a copy taller than `full` pixels keeps all its detail, taller than `medium` gets the lighter one; and the same by copy count. */
const DETAIL_RULES: Record<Exclude<DetailMode, 'full'>, { full: number; medium: number; fullCount: number; mediumCount: number }> = {
  balanced: { full: 120, medium: 35, fullCount: 20, mediumCount: 150 },
  fast: { full: 250, medium: 70, fullCount: 8, mediumCount: 60 },
};

/**
 * Which version every copy is drawn with. With a camera that can be measured (perspective or orthographic) it goes by how tall the copy is
 * in the picture; otherwise by how many copies there are. Deterministic: the same forest and camera give the same answer.
 */
export function detailLevels(mode: DetailMode, placements: readonly Placement[], plants: readonly Plant[], view?: DetailView | null): DetailLevel[] {
  if (mode === 'full') return placements.map(() => 0);
  const r = DETAIL_RULES[mode] ?? DETAIL_RULES.balanced;
  if (!view || !(view.pixelsHigh > 0)) {
    const level: DetailLevel = placements.length <= r.fullCount ? 0 : placements.length <= r.mediumCount ? 1 : 2;
    return placements.map(() => level);
  }
  return placements.map((pl) => {
    const h = plants[pl.plant].height * pl.scale;
    let px: number;
    if (view.projection === 'orthographic') px = (h / Math.max(1e-6, view.orthoSize)) * view.pixelsHigh;
    else {
      const d = Math.hypot(pl.x - view.position[0], pl.y - view.position[1], pl.z - view.position[2]);
      px = (h / Math.max(1e-6, 2 * d * Math.tan((Math.min(179, Math.max(1, view.fov)) * Math.PI) / 360))) * view.pixelsHigh;
    }
    return px > r.full ? 0 : px > r.medium ? 1 : 2;
  });
}

/**
 * The model parts of every placement: the SAME mesh objects as the sources (cheap to keep and to draw), only the matrix differs.
 * `levels` (see `detailLevels`) picks a lighter `lod` mesh of a part that has one; copies with the same version share the mesh, so
 * drawing still groups them. The output parts carry no `lod`.
 */
export function copiesOf(placements: readonly Placement[], plants: readonly Plant[], lean: number, colorVar: number, levels?: readonly DetailLevel[]): ModelPart[] {
  const out: ModelPart[] = [];
  placements.forEach((pl, n) => {
    const plant = plants[pl.plant];
    const M = placementMatrix(pl, plant, lean);
    const level = levels?.[n] ?? 0;
    for (const q of plant.parts) {
      const mesh = level > 0 && q.lod?.length ? q.lod[Math.min(level, q.lod.length) - 1] : q.mesh;
      const part: ModelPart = { mesh, matrix: mulMat(M, q.matrix) };
      if (q.material !== undefined) part.material = q.material;
      if (q.shading) part.shading = q.shading;
      let tint = q.tint;
      if (colorVar > 0 && (!tint || tint.mode !== 'override')) {
        const base = tint?.mode === 'tint' ? tint.color : [1, 1, 1, 1];
        tint = { mode: 'tint', color: [base[0] * pl.tint[0], base[1] * pl.tint[1], base[2] * pl.tint[2], base[3]] };
      }
      if (tint) part.tint = tint;
      out.push(part);
    }
  });
  return out;
}

/**
 * A simple stand-in tree (a trunk and a green cone, 1 unit tall, foot at y = 0) planted when no model is wired, so the node shows a
 * forest the moment it is added.
 */
let cone: ModelPart | null = null;
export function placeholderTree(): ModelPart {
  if (cone) return cone;
  const SIDES = 10;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const ring = (y: number, r: number, c: number[]): number => {
    const start = pos.length / 3;
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      col.push(c[0], c[1], c[2], 255);
    }
    return start;
  };
  const tip = (y: number, c: number[]): number => {
    pos.push(0, y, 0);
    col.push(c[0], c[1], c[2], 255);
    return pos.length / 3 - 1;
  };
  const wall = (a: number, b: number): void => {
    for (let i = 0; i < SIDES; i++) {
      const n = (i + 1) % SIDES;
      idx.push(a + i, b + i, a + n, a + n, b + i, b + n);
    }
  };
  const fan = (ringStart: number, apex: number): void => {
    for (let i = 0; i < SIDES; i++) idx.push(ringStart + i, apex, ringStart + ((i + 1) % SIDES));
  };
  const bark = [92, 64, 42];
  const leaf = [52, 120, 52];
  const t0 = ring(0, 0.045, bark);
  const t1 = ring(0.25, 0.045, bark);
  wall(t0, t1);
  const c0 = ring(0.18, 0.26, leaf);
  fan(c0, tip(1, leaf));
  // underside of the cone
  const under = tip(0.18, leaf);
  for (let i = 0; i < SIDES; i++) idx.push(c0 + ((i + 1) % SIDES), under, c0 + i);
  const positions = Float32Array.from(pos);
  const indices = Uint32Array.from(idx);
  const mesh: ParsedModel = {
    positions,
    normals: computeNormals(positions, indices),
    uvs: new Float32Array((positions.length / 3) * 2),
    colors: Uint8Array.from(col),
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null }],
    bounds: computeBounds(positions),
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: true,
    notes: [],
  };
  cone = { mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } };
  return cone;
}
