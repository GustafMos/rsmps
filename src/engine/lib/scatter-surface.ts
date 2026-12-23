import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import type { ModelPart, ModelValue, PaletteValue, SurfaceMaskTerm, SurfaceMaskValue } from '../types';
import { maskAmount, termNumbers, type V3 as MaskV3 } from './surface-mask';
import { surfaceReach, type PictureData } from './surface-reach';
import { smoothstep } from './num';
import { mulberry32 } from './prng';
import { getCore, scratch, view } from '../../wasm/core';

/**
 * Scatter on Surface: many copies of a small thing placed on the SURFACE of a 3D model. Pure CPU, deterministic by seed.
 *
 * Steps: (1) every triangle of the surface goes to world space (part matrix applied to positions and normals) with its area;
 * (2) random points are drawn area-weighted, each with the interpolated surface normal; (3) points are thinned by "Only on top"
 * (smooth falloff with the normal's up part) and "Spacing" (dart throwing with a grid; gives up quietly when the surface is full);
 * (4) each point gets a copy of the thing, turned to the surface and merged into ONE ParsedModel with per-vertex colours.
 */

export const MAX_SCATTER_TRIANGLES = 2_000_000;
export const MAX_SCATTER_COPIES = 20_000;

export type Lie = 'flat' | 'stand' | 'any';
export type V3 = [number, number, number];

export interface ScatterParams {
  count: number;
  /** Size of each copy: its longest side is this fraction-of-25 of the surface size (1 = a 25th). */
  size: number;
  sizeVariety: number;
  lie: Lie;
  onlyOnTop: number;
  spacing: number;
  seed: number;
  /** Offset along the normal in copy lengths: positive sinks into the surface. */
  sink: number;
  turnVariety: number;
}

export const SCATTER_DEFAULTS: ScatterParams = { count: 400, size: 1, sizeVariety: 0.3, lie: 'flat', onlyOnTop: 0, spacing: 0, seed: 1, sink: 0, turnVariety: 0.2 };

export const SPRINKLE_COLORS: [number, number, number][] = [
  [1, 0.45, 0.65], // pink
  [1, 1, 1], // white
  [1, 0.9, 0.3], // yellow
  [0.5, 0.78, 1], // light blue
  [0.4, 0.85, 0.45], // green
  [1, 0.6, 0.2], // orange
];

export { mulberry32 } from './prng';

/** World-space triangle soup of a surface. */
export interface SurfaceTris {
  /** 9 numbers per triangle. */
  pos: Float32Array;
  /** 9 numbers per triangle (unit normals of its 3 corners). */
  nrm: Float32Array;
  /** Cumulative area, one per triangle. */
  cum: Float64Array;
  total: number;
  count: number;
  min: V3;
  max: V3;
}

const norm3 = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z);
  return l > 1e-12 ? [x / l, y / l, z / l] : [0, 1, 0];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The normal matrix (inverse transpose of the upper 3x3 of a column-major 4x4), row-major 9 numbers. Falls back to the 3x3 itself. */
function normalMat3(m: readonly number[]): number[] {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return [a, b, c, d, e, f, g, h, i];
  const k = 1 / det;
  // inverse (row-major), then transposed
  const inv = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k];
  return [inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]];
}

/**
 * One part of `surfaceTriangles` on the Rust core (rust/core/src/surface.rs). Returns the new running area, or null when the core is off
 * or the mesh is not what it expects (the JavaScript loop then does the part).
 */
function surfacePartCore(part: ModelPart, m: readonly number[], nm: readonly number[], t: number, total: number, out: { pos: Float32Array; nrm: Float32Array; cum: Float64Array; min: V3; max: V3 }): number | null {
  const c = getCore();
  const mesh = part.mesh;
  const vc = mesh.vertexCount, tc = mesh.triangleCount;
  if (!c || tc === 0 || vc === 0 || mesh.positions.length < vc * 3 || mesh.normals.length < vc * 3 || mesh.indices.length < tc * 3 || m.length !== 16) return null;
  try {
    const pP = scratch(c, 'surf.p', vc * 12);
    const pN = scratch(c, 'surf.n', vc * 12);
    const pI = scratch(c, 'surf.i', tc * 12);
    const pM = scratch(c, 'surf.m', 31 * 8); // matrix 16, normal matrix 9, bounds 6
    const pWp = scratch(c, 'surf.wp', vc * 12);
    const pWn = scratch(c, 'surf.wn', vc * 12);
    const pPos = scratch(c, 'surf.pos', tc * 36);
    const pNrm = scratch(c, 'surf.nrm', tc * 36);
    const pCum = scratch(c, 'surf.cum', tc * 8);
    view(c, Float32Array, pP, vc * 3).set(mesh.positions.subarray(0, vc * 3));
    view(c, Float32Array, pN, vc * 3).set(mesh.normals.subarray(0, vc * 3));
    view(c, Uint32Array, pI, tc * 3).set(mesh.indices.subarray(0, tc * 3));
    const small = view(c, Float64Array, pM, 31);
    small.set(m, 0);
    small.set(nm, 16);
    small.set(out.min, 25);
    small.set(out.max, 28);
    const next = c.rs_surface_part(pP, pN, pI, vc, tc, pM, pM + 16 * 8, pWp, pWn, pPos, pNrm, pCum, pM + 25 * 8, total);
    if (next < 0) return null; // an index points past the vertices: leave it to the JavaScript loop
    // all views first: the output arrays are only written once nothing can throw any more
    const vPos = view(c, Float32Array, pPos, tc * 9), vNrm = view(c, Float32Array, pNrm, tc * 9), vCum = view(c, Float64Array, pCum, tc);
    const b = view(c, Float64Array, pM + 25 * 8, 6);
    out.pos.set(vPos, t * 9);
    out.nrm.set(vNrm, t * 9);
    out.cum.set(vCum, t);
    out.min[0] = b[0]; out.min[1] = b[1]; out.min[2] = b[2];
    out.max[0] = b[3]; out.max[1] = b[4]; out.max[2] = b[5];
    return next;
  } catch {
    return null; // out of memory in the core (or a trap): the JavaScript loop does this part
  }
}

export function surfaceTriangles(parts: readonly ModelPart[]): SurfaceTris {
  let n = 0;
  for (const p of parts) n += p.mesh.triangleCount;
  const pos = new Float32Array(n * 9);
  const nrm = new Float32Array(n * 9);
  const cum = new Float64Array(n);
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  let t = 0;
  let total = 0;
  for (const part of parts) {
    const m = part.matrix.length === 16 ? part.matrix : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const nm = normalMat3(m);
    const fast = surfacePartCore(part, m, nm, t, total, { pos, nrm, cum, min, max });
    if (fast !== null) {
      total = fast;
      t += part.mesh.triangleCount;
      continue;
    }
    const mesh = part.mesh;
    const P = mesh.positions, N = mesh.normals, I = mesh.indices;
    const wp = new Float32Array(mesh.vertexCount * 3);
    const wn = new Float32Array(mesh.vertexCount * 3);
    for (let v = 0; v < mesh.vertexCount; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      wp[v * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      wp[v * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      wp[v * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
      const q = norm3(nm[0] * nx + nm[1] * ny + nm[2] * nz, nm[3] * nx + nm[4] * ny + nm[5] * nz, nm[6] * nx + nm[7] * ny + nm[8] * nz);
      wn[v * 3] = q[0];
      wn[v * 3 + 1] = q[1];
      wn[v * 3 + 2] = q[2];
      for (let r = 0; r < 3; r++) {
        min[r] = Math.min(min[r], wp[v * 3 + r]);
        max[r] = Math.max(max[r], wp[v * 3 + r]);
      }
    }
    for (let k = 0; k < mesh.triangleCount; k++) {
      const a = I[k * 3], b = I[k * 3 + 1], c = I[k * 3 + 2];
      for (let r = 0; r < 3; r++) {
        pos[t * 9 + r] = wp[a * 3 + r];
        pos[t * 9 + 3 + r] = wp[b * 3 + r];
        pos[t * 9 + 6 + r] = wp[c * 3 + r];
        nrm[t * 9 + r] = wn[a * 3 + r];
        nrm[t * 9 + 3 + r] = wn[b * 3 + r];
        nrm[t * 9 + 6 + r] = wn[c * 3 + r];
      }
      const ux = pos[t * 9 + 3] - pos[t * 9], uy = pos[t * 9 + 4] - pos[t * 9 + 1], uz = pos[t * 9 + 5] - pos[t * 9 + 2];
      const vx = pos[t * 9 + 6] - pos[t * 9], vy = pos[t * 9 + 7] - pos[t * 9 + 1], vz = pos[t * 9 + 8] - pos[t * 9 + 2];
      total += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      cum[t] = total;
      t++;
    }
  }
  return { pos, nrm, cum, total, count: n, min, max };
}

/** The chance (0..1) that a copy may sit at a point of `surfaceTriangles`: triangle number and the weights of its 2nd, 3rd and 1st corner. */
export type PointMask = (tri: number, u: number, v: number, w: number) => number;

/** Which way is up for a term, in the part's frame: the model's own y, or the scene's turned into that frame (as the 3D Scene does it). */
const upOf = (t: SurfaceMaskTerm, m: readonly number[], size: MaskV3): MaskV3 => (t.up !== 'world' ? [0, 1, 0] : [m[1] / size[0], m[5] / size[1], m[9] / size[2]]);

/**
 * A surface mask read at any point of the flattened surface. `parts` are the parts given to `surfaceTriangles`, in the same order;
 * `placed` are the same parts where they stand in the scene, which is what decides their size in scene units and which way is up.
 * `pictures` holds, per term, the read back picture of a painted one.
 */
export function maskOnSurface(parts: readonly ModelPart[], placed: readonly ModelPart[], mask: SurfaceMaskValue, pictures: readonly (PictureData | undefined)[]): PointMask {
  let start = 0;
  const ranges = parts.map((part, i) => {
    const mesh = part.mesh;
    const m = placed[i].matrix.length === 16 ? placed[i].matrix : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const size: MaskV3 = [Math.hypot(m[0], m[1], m[2]) || 1e-6, Math.hypot(m[4], m[5], m[6]) || 1e-6, Math.hypot(m[8], m[9], m[10]) || 1e-6];
    const terms = mesh.triangleCount
      ? mask.terms.map((t, k) => {
          const up = upOf(t, m, size);
          return { reach: surfaceReach(mesh, size, t, up, pictures[k]), numbers: termNumbers(t, up) };
        })
      : [];
    const range = { mesh, size, terms, start, end: start + mesh.triangleCount };
    start = range.end;
    return range;
  });
  return (tri, u, v, w) => {
    const r = ranges.find((x) => tri < x.end)!;
    const { positions: P, normals: N, uvs: T, indices: I } = r.mesh;
    const k = (tri - r.start) * 3;
    const a = I[k], b = I[k + 1], c = I[k + 2];
    const mix = (data: Float32Array, step: number, axis: number) => data[a * step + axis] * w + data[b * step + axis] * u + data[c * step + axis] * v;
    const x = mix(P, 3, 0), y = mix(P, 3, 1), z = mix(P, 3, 2);
    const n = norm3(mix(N, 3, 0), mix(N, 3, 1), mix(N, 3, 2));
    const s = r.mesh.hasUVs ? mix(T, 2, 0) : 0, t = r.mesh.hasUVs ? mix(T, 2, 1) : 0;
    const at: MaskV3 = [x * r.size[0], y * r.size[1], z * r.size[2]];
    let amount = 1;
    for (const term of r.terms) {
      amount *= maskAmount(term.reach.at(x, y, z, n[0], n[1], n[2], s, t), term.numbers, at);
      if (amount <= 0) return 0;
    }
    return amount;
  };
}

/** Longest side of the box around the surface. */
export const surfaceSize = (s: SurfaceTris): number => (s.count ? Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]) : 0);

export interface SurfacePoint {
  p: V3;
  n: V3;
}


/** Chance (0..1) that a point whose normal has up part `ny` is kept. 0 = everywhere; 1 = only where the surface faces straight up. */
export function topWeight(onlyOnTop: number, ny: number): number {
  if (onlyOnTop <= 0) return 1;
  const lo = 0.97 - (1 - onlyOnTop) * 1.97 * 1.5;
  return 1 + Math.min(1, onlyOnTop * 5) * (smoothstep(lo, 1, ny) - 1);
}

/**
 * Random points on the surface, area weighted, with their (interpolated) normals. `minDist` > 0 rejects a point that is closer than that
 * to an accepted one. Stops after a limited number of throws, so it may return fewer than `count`. With a `mask` a point is kept with
 * the mask's amount as its chance, and more are thrown (up to 400 per copy) because the mask may leave little room.
 */
export function scatterPoints(s: SurfaceTris, count: number, o: { seed: number; onlyOnTop: number; minDist: number; mask?: PointMask }): SurfacePoint[] {
  const out: SurfacePoint[] = [];
  if (!s.count || s.total <= 0 || count <= 0) return out;
  const rnd = mulberry32(o.seed * 7919 + 13);
  const grid = o.minDist > 0 ? new Map<number, number[]>() : null;
  const cell = o.minDist;
  const d2 = o.minDist * o.minDist;
  const key = (i: number, j: number, k: number) => ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);
  // (the ceiling keeps the longest wait short when thousands of copies are asked for)
  const maxThrows = o.mask ? Math.max(count * 40 + 1000, Math.min(count * 400 + 1000, 1_500_000)) : count * 40 + 1000;
  for (let throws = 0; throws < maxThrows && out.length < count; throws++) {
    if (o.mask && throws === 100_000 && !out.length) break; // nowhere at all
    // pick a triangle by area (binary search on the cumulative areas)
    const target = rnd() * s.total;
    let lo = 0, hi = s.count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s.cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    let u = rnd(), v = rnd();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    const b = lo * 9;
    const P = s.pos, N = s.nrm;
    const p: V3 = [0, 0, 0];
    const nn: V3 = [0, 0, 0];
    for (let r = 0; r < 3; r++) {
      p[r] = P[b + r] * w + P[b + 3 + r] * u + P[b + 6 + r] * v;
      nn[r] = N[b + r] * w + N[b + 3 + r] * u + N[b + 6 + r] * v;
    }
    const n = norm3(nn[0], nn[1], nn[2]);
    const keep = topWeight(o.onlyOnTop, n[1]);
    const roll = rnd(); // always drawn, so a setting that keeps everything does not shift the stream
    if (keep < 1 && roll >= keep) continue;
    // the same roll: below `keep` it is evenly spread, so this keeps with the chance keep * mask
    if (o.mask && roll >= keep * o.mask(lo, u, v, w)) continue;
    if (grid) {
      const ci = Math.floor(p[0] / cell), cj = Math.floor(p[1] / cell), ck = Math.floor(p[2] / cell);
      let clash = false;
      for (let i = ci - 1; i <= ci + 1 && !clash; i++)
        for (let j = cj - 1; j <= cj + 1 && !clash; j++)
          for (let k = ck - 1; k <= ck + 1 && !clash; k++) {
            const list = grid.get(key(i, j, k));
            if (!list) continue;
            for (const q of list) {
              const o2 = out[q].p;
              const dx = o2[0] - p[0], dy = o2[1] - p[1], dz = o2[2] - p[2];
              if (dx * dx + dy * dy + dz * dz < d2) {
                clash = true;
                break;
              }
            }
          }
      if (clash) continue;
      const kk = key(ci, cj, ck);
      const l = grid.get(kk);
      if (l) l.push(out.length);
      else grid.set(kk, [out.length]);
    }
    out.push({ p, n });
  }
  return out;
}

/** The built-in sprinkle: a small rounded rod along X, 1 long, 0.28 thick, flat white (colour comes from the vertex colours). */
let sprinkle: ParsedModel | null = null;
export function sprinkleMesh(): ParsedModel {
  if (sprinkle) return sprinkle;
  const L = 1, r = 0.14, h = L / 2 - r;
  const RAD = 6, STEPS = 2;
  const rings: { x: number; rad: number; nx: number; nr: number }[] = [];
  for (let s = 0; s <= STEPS; s++) {
    const a = (s / STEPS) * (Math.PI / 2);
    rings.push({ x: -h - r * Math.cos(a), rad: r * Math.sin(a), nx: -Math.cos(a), nr: Math.sin(a) });
  }
  for (let s = STEPS; s >= 0; s--) {
    const a = (s / STEPS) * (Math.PI / 2);
    rings.push({ x: h + r * Math.cos(a), rad: r * Math.sin(a), nx: Math.cos(a), nr: Math.sin(a) });
  }
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (const ring of rings) {
    for (let k = 0; k < RAD; k++) {
      const t = (k / RAD) * Math.PI * 2;
      positions.push(ring.x, ring.rad * Math.cos(t), ring.rad * Math.sin(t));
      normals.push(ring.nx, ring.nr * Math.cos(t), ring.nr * Math.sin(t));
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < RAD; k++) {
      const a = i * RAD + k, b = i * RAD + ((k + 1) % RAD), c = (i + 1) * RAD + k, d = (i + 1) * RAD + ((k + 1) % RAD);
      // skip the degenerate tip ring triangles' zero-area half
      if (rings[i].rad > 1e-9) indices.push(a, c, b);
      if (rings[i + 1].rad > 1e-9) indices.push(b, c, d);
    }
  }
  sprinkle = buildModel(new Float32Array(positions), new Float32Array(normals), new Uint8Array((positions.length / 3) * 4).fill(255), Uint32Array.from(indices));
  return sprinkle;
}

function buildModel(positions: Float32Array, normals: Float32Array, colors: Uint8Array, indices: Uint32Array, hasColors = true): ParsedModel {
  const vertexCount = positions.length / 3;
  return {
    positions,
    normals,
    uvs: new Float32Array(vertexCount * 2),
    colors,
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
    bounds: computeBounds(positions),
    vertexCount,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors,
    notes: [],
  };
}

/** One small mesh: the wired thing (all parts merged, colours baked in) or the sprinkle. Its own coordinates, not yet placed. */
export interface Thing {
  positions: Float32Array;
  normals: Float32Array;
  /** rgba8 straight sRGB per vertex. */
  colors: Uint8Array;
  indices: Uint32Array;
  center: V3;
  /** Box side lengths. */
  extent: V3;
  /** Axis (0..2) of the longest side, and the thinnest of the other two. */
  longAxis: number;
  upAxis: number;
  /** True for the built-in sprinkle (its own colours are plain white). */
  builtIn: boolean;
}

const to255 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

function describe(positions: Float32Array, normals: Float32Array, colors: Uint8Array, indices: Uint32Array, builtIn: boolean): Thing {
  const b = computeBounds(positions);
  const extent: V3 = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
  const center: V3 = [(b.max[0] + b.min[0]) / 2, (b.max[1] + b.min[1]) / 2, (b.max[2] + b.min[2]) / 2];
  let longAxis = 0;
  for (let a = 1; a < 3; a++) if (extent[a] > extent[longAxis] + 1e-9) longAxis = a;
  const others = [0, 1, 2].filter((a) => a !== longAxis);
  // thinnest of the other two; a tie goes to Y (up), the usual "top" of a model
  const upAxis = others.reduce((best, a) => (extent[a] < extent[best] - 1e-9 || (Math.abs(extent[a] - extent[best]) <= 1e-9 && a === 1) ? a : best));
  return { positions, normals, colors, indices, center, extent, longAxis, upAxis, builtIn };
}

export function sprinkleThing(): Thing {
  const m = sprinkleMesh();
  return describe(m.positions, m.normals, m.colors, m.indices, true);
}

/** Merge the parts of a wired model into one Thing (world space of the wire), baking material and tint colours into vertex colours. */
export function thingFromModel(model: ModelValue): Thing | null {
  return thingFromParts(model.parts);
}

/**
 * The things one wired model offers: one per variant number (parts without a number go into every variant), or a single thing when no
 * part carries a number. Each Thing is measured from its own parts, so a copy's base sits on the surface whatever its variant.
 */
export function thingsFromModel(model: ModelValue): Thing[] {
  const parts = model.parts.filter((p) => p.mesh.triangleCount > 0);
  const numbered = [...new Set(parts.map((p) => p.variant).filter((v): v is number => typeof v === 'number'))].sort((a, b) => a - b);
  if (!numbered.length) {
    const t = thingFromParts(parts);
    return t ? [t] : [];
  }
  const out: Thing[] = [];
  for (const k of numbered) {
    const t = thingFromParts(parts.filter((p) => p.variant === undefined || p.variant === null || p.variant === k));
    if (t) out.push(t);
  }
  return out;
}

function thingFromParts(all: readonly ModelPart[]): Thing | null {
  const parts = all.filter((p) => p.mesh.triangleCount > 0);
  if (!parts.length) return null;
  let nv = 0, ni = 0;
  for (const p of parts) {
    nv += p.mesh.vertexCount;
    ni += p.mesh.indices.length;
  }
  const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), colors = new Uint8Array(nv * 4), indices = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const part of parts) {
    const m = part.matrix.length === 16 ? part.matrix : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const nm = normalMat3(m);
    const mesh = part.mesh;
    // material colour per vertex, from the triangle groups
    const mat = new Uint16Array(mesh.vertexCount);
    for (const g of mesh.groups) for (let k = g.start; k < g.start + g.count; k++) mat[mesh.indices[k]] = g.material;
    const tint = part.tint;
    for (let v = 0; v < mesh.vertexCount; v++) {
      const x = mesh.positions[v * 3], y = mesh.positions[v * 3 + 1], z = mesh.positions[v * 3 + 2];
      const o = vo + v;
      positions[o * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      positions[o * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      positions[o * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const nx = mesh.normals[v * 3], ny = mesh.normals[v * 3 + 1], nz = mesh.normals[v * 3 + 2];
      const q = norm3(nm[0] * nx + nm[1] * ny + nm[2] * nz, nm[3] * nx + nm[4] * ny + nm[5] * nz, nm[6] * nx + nm[7] * ny + nm[8] * nz);
      normals.set(q, o * 3);
      const base = (mesh.materials[mat[v]] ?? mesh.materials[0])?.baseColor ?? [1, 1, 1, 1];
      const vc = mesh.hasColors ? [mesh.colors[v * 4] / 255, mesh.colors[v * 4 + 1] / 255, mesh.colors[v * 4 + 2] / 255, mesh.colors[v * 4 + 3] / 255] : [1, 1, 1, 1];
      let c = [base[0] * vc[0], base[1] * vc[1], base[2] * vc[2], base[3] * vc[3]];
      if (tint?.mode === 'tint') c = [c[0] * tint.color[0], c[1] * tint.color[1], c[2] * tint.color[2], c[3] * tint.color[3]];
      else if (tint?.mode === 'override') c = [tint.color[0], tint.color[1], tint.color[2], c[3] * tint.color[3]];
      for (let r = 0; r < 4; r++) colors[o * 4 + r] = to255(c[r]);
    }
    for (let k = 0; k < mesh.indices.length; k++) indices[io + k] = mesh.indices[k] + vo;
    vo += mesh.vertexCount;
    io += mesh.indices.length;
  }
  return describe(positions, normals, colors, indices, false);
}

export interface ScatterResult {
  model: ParsedModel | null;
  /** How many copies were placed. */
  placed: number;
  /** Asked for more than fits (triangle cap) or than the surface had room for. */
  cappedByTriangles: boolean;
  /** Fewer copies than asked for because Spacing / Only on top left no room. */
  noRoom: boolean;
}

/** Rotation with the given long and up axes of the thing going to world directions `wl` and `wu` (right handed). */
function frame(long: number, up: number, wl: V3, wu: V3): number[] {
  const third = 3 - long - up;
  const cyc = (up - long + 3) % 3 === 1; // (long, up, third) is a cyclic permutation of (x, y, z)
  const c = cross(wl, wu);
  const cols: V3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  cols[long] = wl;
  cols[up] = wu;
  cols[third] = cyc ? c : [-c[0], -c[1], -c[2]];
  return [cols[0][0], cols[0][1], cols[0][2], cols[1][0], cols[1][1], cols[1][2], cols[2][0], cols[2][1], cols[2][2]];
}

/**
 * `things` is one Thing, or a list of wires, each a list of variants. Every copy picks one wire at random, then one variant of it
 * (seeded, from its own random stream, so a single thing gives exactly the same result as before).
 */
export function scatterOnSurface(surface: SurfaceTris, things: Thing | readonly (readonly Thing[])[], palette: PaletteValue | null, p: ScatterParams, mask?: PointMask): ScatterResult {
  const wires: readonly (readonly Thing[])[] = Array.isArray(things) ? (things as readonly (readonly Thing[])[]).filter((w) => w.length) : [[things as Thing]];
  if (!wires.length) return { model: null, placed: 0, cappedByTriangles: false, noRoom: false };
  const all = wires.flat();
  const sSize = surfaceSize(surface);
  const scaleOf = (t: Thing) => (sSize / 25 / (t.extent[t.longAxis] || 1)) * p.size; // longest side of a copy = a 25th of the surface * Size
  const copyLen = Math.max(...all.map((t) => (t.extent[t.longAxis] || 1) * scaleOf(t)));
  const trisPer = Math.max(...all.map((t) => t.indices.length / 3));
  let want = Math.max(0, Math.min(MAX_SCATTER_COPIES, Math.round(p.count)));
  const cap = Math.max(1, Math.floor(MAX_SCATTER_TRIANGLES / Math.max(1, trisPer)));
  const cappedByTriangles = want > cap;
  if (cappedByTriangles) want = cap;
  const pts = scatterPoints(surface, want, { seed: p.seed, onlyOnTop: p.onlyOnTop, minDist: p.spacing > 0 ? p.spacing * copyLen : 0, mask });
  const noRoom = pts.length < want;
  if (!pts.length) return { model: null, placed: 0, cappedByTriangles, noRoom };

  // which thing each copy is (own random stream; nothing is drawn when there is only one choice)
  const pick = mulberry32(p.seed * 15485863 + 3);
  const chosen: Thing[] = pts.map(() => {
    if (all.length === 1) return all[0];
    const w = wires[Math.min(wires.length - 1, Math.floor(pick() * wires.length))];
    return w[Math.min(w.length - 1, Math.floor(pick() * w.length))];
  });
  let totV = 0, totI = 0;
  for (const t of chosen) {
    totV += t.positions.length / 3;
    totI += t.indices.length;
  }
  const positions = new Float32Array(totV * 3), normals = new Float32Array(totV * 3), colors = new Uint8Array(totV * 4);
  const indices = new Uint32Array(totI);
  let vo = 0, io = 0;
  const rnd = mulberry32(p.seed * 104729 + 7);
  const lieStand = p.lie !== 'any';
  const jitter = Math.max(0, p.turnVariety);

  for (let c = 0; c < pts.length; c++) {
    const thing = chosen[c];
    const nv = thing.positions.length / 3;
    const useColors = palette && palette.colors.length ? palette.colors : thing.builtIn ? SPRINKLE_COLORS : null;
    const baseScale = scaleOf(thing);
    const copyLenC = (thing.extent[thing.longAxis] || 1) * baseScale;
    const { p: P } = pts[c];
    let n = pts[c].n;
    // fixed number of random draws per copy, so changing one setting does not reshuffle the others
    const rScale = rnd(), rSpin = rnd(), rColor = rnd();
    const rj = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const ra = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const s = baseScale * Math.max(0.05, 1 + (rScale * 2 - 1) * p.sizeVariety);
    let wl: V3, wu: V3;
    if (lieStand) {
      if (jitter > 0) n = norm3(n[0] + rj[0] * jitter * 0.8, n[1] + rj[1] * jitter * 0.8, n[2] + rj[2] * jitter * 0.8);
      // a tangent: any direction not parallel to n, turned randomly around n
      const ref: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const t1 = norm3(...cross(n, ref));
      const t2 = cross(n, t1);
      const ang = rSpin * Math.PI * 2;
      const t: V3 = [t1[0] * Math.cos(ang) + t2[0] * Math.sin(ang), t1[1] * Math.cos(ang) + t2[1] * Math.sin(ang), t1[2] * Math.cos(ang) + t2[2] * Math.sin(ang)];
      if (p.lie === 'flat') {
        wl = t;
        wu = n;
      } else {
        wl = n;
        wu = t;
      }
    } else {
      wl = norm3(ra[0], ra[1], ra[2]);
      const ref: V3 = Math.abs(wl[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const t1 = norm3(...cross(wl, ref));
      const t2 = cross(wl, t1);
      const ang = rSpin * Math.PI * 2;
      wu = [t1[0] * Math.cos(ang) + t2[0] * Math.sin(ang), t1[1] * Math.cos(ang) + t2[1] * Math.sin(ang), t1[2] * Math.cos(ang) + t2[2] * Math.sin(ang)];
    }
    const R = frame(thing.longAxis, thing.upAxis, wl, wu);
    // rest on the surface: lift by half the copy's height along the normal (centre on the surface when turned any way), minus Sink
    const half = (p.lie === 'flat' ? thing.extent[thing.upAxis] : p.lie === 'stand' ? thing.extent[thing.longAxis] : 0) * s * 0.5;
    const lift = half - p.sink * copyLenC;
    const base: V3 = [P[0] + n[0] * lift, P[1] + n[1] * lift, P[2] + n[2] * lift];
    let col: number[] | null = null;
    if (useColors) {
      const pc = useColors[Math.min(useColors.length - 1, Math.floor(rColor * useColors.length))];
      col = [to255(pc[0]), to255(pc[1]), to255(pc[2])];
    }
    for (let v = 0; v < nv; v++) {
      const x = (thing.positions[v * 3] - thing.center[0]) * s;
      const y = (thing.positions[v * 3 + 1] - thing.center[1]) * s;
      const z = (thing.positions[v * 3 + 2] - thing.center[2]) * s;
      const o = (vo + v) * 3;
      positions[o] = base[0] + R[0] * x + R[3] * y + R[6] * z;
      positions[o + 1] = base[1] + R[1] * x + R[4] * y + R[7] * z;
      positions[o + 2] = base[2] + R[2] * x + R[5] * y + R[8] * z;
      const nx = thing.normals[v * 3], ny = thing.normals[v * 3 + 1], nz = thing.normals[v * 3 + 2];
      normals[o] = R[0] * nx + R[3] * ny + R[6] * nz;
      normals[o + 1] = R[1] * nx + R[4] * ny + R[7] * nz;
      normals[o + 2] = R[2] * nx + R[5] * ny + R[8] * nz;
      const co = (vo + v) * 4;
      if (col) {
        // built-in sprinkle and palette colours replace the thing's colour; a wired thing with a palette is recoloured the same way
        colors[co] = col[0];
        colors[co + 1] = col[1];
        colors[co + 2] = col[2];
        colors[co + 3] = thing.colors[v * 4 + 3];
      } else {
        colors[co] = thing.colors[v * 4];
        colors[co + 1] = thing.colors[v * 4 + 1];
        colors[co + 2] = thing.colors[v * 4 + 2];
        colors[co + 3] = thing.colors[v * 4 + 3];
      }
    }
    for (let k = 0; k < thing.indices.length; k++) indices[io + k] = thing.indices[k] + vo;
    vo += nv;
    io += thing.indices.length;
  }
  return { model: buildModel(positions, normals, colors, indices), placed: pts.length, cappedByTriangles, noRoom };
}
