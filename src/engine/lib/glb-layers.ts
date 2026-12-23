/**
 * Layered materials in a saved .glb (lib/model-glb.ts): glTF has one material per triangle, so all layers are baked into one set of
 * pictures on UVs of their own (an atlas). Processor only; the pictures arrive as pixels.
 *
 * What a texel holds follows the draw: the reach comes from the finer mesh of lib/surface-mask-parts.ts, the amount from
 * `maskAmount`, the pictures lie where `placement` puts them, a normal picture bends the normal per projection (`phReadNormal`), and
 * the layers go over each other bottom to top in display (sRGB) numbers, as the renderer blends them.
 */
import type { MaterialValue, SurfaceMaskTerm } from '../types';
import type { ModelMaterial, ParsedModel } from './gen-model';
import { wrapBounds } from './gen-phys-maps';
import { physLinear } from './gen-physical';
import { placement, type DisplaceSettings } from './mesh-displace';
import { maskAmount, maskValue, type V3 } from './surface-mask';
import { Pairs, weldPoints, type SurfaceReach } from './surface-reach';

/** A picture's straight RGBA8. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export const ATLAS_MIN = 256;
export const ATLAS_MAX = 2048;
/** Texels all baked parts of one file share. */
export const ATLAS_BUDGET = 16_000_000;
/** A picture's copy gets this many texels at most: more would be spent on repeats of the same grain. */
const COPY_TEXELS = 384;
const COS_SEED = Math.cos((50 * Math.PI) / 180);

/** Gives the event loop a turn now and then, and lets `check` throw to give up. */
export function pacer(check?: () => void): () => Promise<void> | null {
  let last = performance.now();
  return () => {
    if (performance.now() - last < 50) return null;
    return new Promise<void>((r) => setTimeout(r, 0)).then(() => {
      check?.();
      last = performance.now();
    });
  };
}
type Pace = ReturnType<typeof pacer>;

// ---------------------------------------------------------------- how fine

/** The smallest thing a mask term draws, scene units (a few texels of it). */
function featureOf(t: SurfaceMaskTerm): number {
  const size = Math.max(1e-3, t.breakupSize);
  let f = Infinity;
  if (t.where !== 'top' && t.where !== 'picture' && t.width > 0) f = t.width / 8;
  // chips and hairlines are far finer than the breakup's own size
  if (t.breakup > 0 || t.where === 'edges') f = Math.min(f, size / (t.where === 'edges' ? 24 : 8));
  return Math.max(f, 0.002);
}

/** The texel (scene units) a layered material asks for: the finest wear, or the finest picture's grain. */
export function texelFor(terms: readonly SurfaceMaskTerm[], materials: readonly MaterialValue[], size: V3): number {
  let t = Math.min(1 / 64, ...terms.map(featureOf));
  for (const m of materials) {
    const pictures = [m.maps.colorMap, m.maps.normalMap, m.maps.roughnessMap, m.maps.packA, m.maps.emissionMap].filter((p) => !!p);
    if (!pictures.length) continue;
    const wide = Math.min(COPY_TEXELS, Math.max(...pictures.map((p) => p.width)));
    const unit = m.phys?.mapFrame === 'object' ? (size[0] + size[1] + size[2]) / 3 : 1;
    t = Math.min(t, unit / Math.max(1e-3, Math.abs(m.d[0]) * wide));
  }
  return Math.max(t, 0.001);
}

// ---------------------------------------------------------------- the atlas

export interface Unwrap {
  /** The mesh with its vertices split at chart borders (and, for flat shading, per face); `uvs` = the atlas. Triangles keep their order. */
  mesh: ParsedModel;
  /** Per vertex: the vertex of the mesh it came from, and its chart. */
  from: Int32Array;
  chart: Int32Array;
  /** Per chart, 3 numbers each: the way u and v run, unit vectors in the part's frame (positions times size). */
  axisU: Float32Array;
  axisV: Float32Array;
  /** The atlas side in texels, and texels per scene unit. */
  side: number;
  density: number;
  /** Per triangle: its chart. */
  triChart: Int32Array;
}

interface Packed {
  x: Int32Array;
  y: Int32Array;
  used: number;
}

/** Shelf packing, tallest first; null when the charts do not fit in `side`. */
function shelves(w: Int32Array, h: Int32Array, order: Int32Array, side: number): Packed | null {
  const x = new Int32Array(w.length), y = new Int32Array(w.length);
  let px = 0, py = 0, row = 0;
  for (const c of order) {
    if (w[c] > side || h[c] > side) return null;
    if (px + w[c] > side) {
      py += row;
      px = 0;
      row = 0;
    }
    if (py + h[c] > side) return null;
    x[c] = px;
    y[c] = py;
    px += w[c];
    row = Math.max(row, h[c]);
  }
  return { x, y, used: py + row };
}

/**
 * Texel centres in the triangles of a flat layout. `uv` = xy per corner vertex in texels. `hit` gets the barycentrics of the second and
 * third corner. Returns nothing: `owner` holds the triangle per texel (-1 = none).
 */
interface Raster {
  owner: Int32Array;
  b1: Float32Array;
  b2: Float32Array;
}

async function raster(uv: Float32Array, indices: Uint32Array, side: number, pace: Pace): Promise<Raster> {
  const owner = new Int32Array(side * side).fill(-1);
  const b1 = new Float32Array(side * side), b2 = new Float32Array(side * side);
  const near = new Float32Array(side * side).fill(Infinity);
  const nt = indices.length / 3;
  // first the texel centres inside a triangle, then those that a triangle only touches (thin ones would get nothing)
  for (let pass = 0; pass < 2; pass++) {
    const reach = pass ? 0.75 : 0;
    for (let t = 0; t < nt; t++) {
      if (!(t & 255)) await pace();
      const a = indices[t * 3] * 2, b = indices[t * 3 + 1] * 2, c = indices[t * 3 + 2] * 2;
      const ax = uv[a], ay = uv[a + 1], bx = uv[b], by = uv[b + 1], cx = uv[c], cy = uv[c + 1];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!(Math.abs(area) > 1e-9)) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - reach - 0.5)), x1 = Math.min(side - 1, Math.ceil(Math.max(ax, bx, cx) + reach - 0.5));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - reach - 0.5)), y1 = Math.min(side - 1, Math.ceil(Math.max(ay, by, cy) + reach - 0.5));
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5;
        for (let x = x0; x <= x1; x++) {
          const i = y * side + x, px = x + 0.5;
          if (pass && owner[i] >= 0 && near[i] === 0) continue;
          let v = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area;
          let w = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
          if (v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6) {
            owner[i] = t;
            b1[i] = v;
            b2[i] = w;
            near[i] = 0;
            continue;
          }
          if (!pass) continue;
          // the nearest point of the triangle's border
          let best = Infinity;
          for (let e = 0; e < 3; e++) {
            const sx = e === 0 ? ax : e === 1 ? bx : cx, sy = e === 0 ? ay : e === 1 ? by : cy;
            const dx = (e === 0 ? bx : e === 1 ? cx : ax) - sx, dy = (e === 0 ? by : e === 1 ? cy : ay) - sy;
            const k = Math.min(1, Math.max(0, ((px - sx) * dx + (py - sy) * dy) / (dx * dx + dy * dy || 1)));
            const d = Math.hypot(sx + dx * k - px, sy + dy * k - py);
            if (d < best) {
              best = d;
              v = e === 0 ? k : e === 1 ? 1 - k : 0;
              w = e === 0 ? 0 : e === 1 ? k : 1 - k;
            }
          }
          if (best <= reach && best < near[i]) {
            owner[i] = t;
            b1[i] = v;
            b2[i] = w;
            near[i] = best;
          }
        }
      }
    }
  }
  return { owner, b1, b2 };
}

/**
 * Atlas UVs for a mesh. Charts are triangles joined over (welded) edges that face about the same way, laid flat onto the plane of their
 * average normal in scene units (positions times `size`), all at one texel density. A chart that would lie over itself is taken apart.
 * `texel` = the finest wanted, scene units; the side comes from it (ATLAS_MIN..`maxSide`) and the density fills the side.
 */
export async function unwrap(mesh: ParsedModel, size: V3, opts: { texel?: number; flat?: boolean; maxSide?: number; pace?: Pace } = {}): Promise<Unwrap> {
  const pace = opts.pace ?? pacer();
  const P = mesh.positions, N = mesh.normals, I = mesh.indices;
  const nt = I.length / 3;
  const { weld, wp } = weldPoints(mesh);
  const [sx, sy, sz] = size;

  // ---- face normals in the part's scaled frame, turned to the side the vertex normals face; length = twice the area
  const face = new Float32Array(nt * 3), twice = new Float32Array(nt);
  const code = new Int8Array(nt).fill(-1);
  for (let t = 0; t < nt; t++) {
    const a = weld[I[t * 3]] * 3, b = weld[I[t * 3 + 1]] * 3, c = weld[I[t * 3 + 2]] * 3;
    const ux = (wp[b] - wp[a]) * sx, uy = (wp[b + 1] - wp[a + 1]) * sy, uz = (wp[b + 2] - wp[a + 2]) * sz;
    const vx = (wp[c] - wp[a]) * sx, vy = (wp[c + 1] - wp[a + 1]) * sy, vz = (wp[c + 2] - wp[a + 2]) * sz;
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.sqrt(x * x + y * y + z * z);
    if (!(l > 1e-14)) continue;
    let facing = 0;
    for (let k = 0; k < 3; k++) {
      const v = I[t * 3 + k] * 3;
      facing += (x * N[v]) / sx + (y * N[v + 1]) / sy + (z * N[v + 2]) / sz;
    }
    const f = (facing < 0 ? -1 : 1) / l;
    x *= f; y *= f; z *= f;
    face[t * 3] = x; face[t * 3 + 1] = y; face[t * 3 + 2] = z;
    twice[t] = l;
    const axis = Math.abs(x) >= Math.abs(y) && Math.abs(x) >= Math.abs(z) ? 0 : Math.abs(y) >= Math.abs(z) ? 1 : 2;
    code[t] = axis * 2 + (face[t * 3 + axis] < 0 ? 1 : 0);
  }

  let area = 0;
  for (let t = 0; t < nt; t++) area += twice[t] / 2;
  area = Math.max(area, 1e-9);
  const texel = opts.texel ?? Math.sqrt(area) / 512;

  // ---- neighbours over welded edges
  const next = new Int32Array(nt * 3).fill(-1);
  {
    const edges = new Pairs(nt * 3);
    const first = new Int32Array(nt * 3).fill(-1);
    for (let k = 0; k < nt * 3; k++) {
      const t = (k / 3) | 0;
      const a = weld[I[k]], b = weld[I[t * 3 + ((k + 1) % 3)]];
      const e = edges.of(Math.min(a, b), Math.max(a, b));
      if (first[e] < 0) first[e] = k;
      else if (next[first[e]] < 0) {
        next[first[e]] = t;
        next[k] = (first[e] / 3) | 0;
      }
    }
  }
  await pace();

  // ---- charts
  const triChart = new Int32Array(nt).fill(-1);
  const stack = new Int32Array(nt);
  let charts = 0;
  const flood = (seed: number, joins: (t: number) => boolean): void => {
    let top = 0;
    stack[top++] = seed;
    triChart[seed] = charts;
    while (top) {
      const t = stack[--top];
      for (let k = 0; k < 3; k++) {
        const o = next[t * 3 + k];
        if (o < 0 || triChart[o] >= 0 || !joins(o)) continue;
        triChart[o] = charts;
        stack[top++] = o;
      }
    }
    charts++;
  };
  for (let seed = 0; seed < nt; seed++) {
    if (triChart[seed] >= 0 || code[seed] < 0) continue;
    const s = seed * 3;
    // (triangles without area go with whoever they touch)
    flood(seed, (o) => code[o] < 0 || (code[o] === code[seed] && face[o * 3] * face[s] + face[o * 3 + 1] * face[s + 1] + face[o * 3 + 2] * face[s + 2] > COS_SEED));
  }
  for (let t = 0; t < nt; t++) if (triChart[t] < 0) flood(t, () => true);
  await pace();
  // a bumpy surface breaks into thousands of scraps, and the gaps round them would take the atlas: small ones join a neighbour
  charts = joinScraps(triChart, charts, next, face, twice, (16 * texel) ** 2);

  const maxSide = opts.maxSide ?? ATLAS_MAX;
  // (about two thirds of an atlas end up covered)
  const wantSide = Math.sqrt(area / 0.65) / texel;
  let side = Math.min(maxSide, Math.max(ATLAS_MIN, 2 ** Math.round(Math.log2(Math.max(1, wantSide)))));

  for (let round = 0; ; round++) {
    // ---- each chart's plane
    const sum = new Float64Array(charts * 3);
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) sum[triChart[t] * 3 + k] += face[t * 3 + k] * twice[t];
    const axisU = new Float32Array(charts * 3), axisV = new Float32Array(charts * 3);
    for (let c = 0; c < charts; c++) {
      let x = sum[c * 3], y = sum[c * 3 + 1], z = sum[c * 3 + 2];
      const l = Math.hypot(x, y, z);
      if (l > 1e-12) (x /= l), (y /= l), (z /= l);
      else (x = 0), (y = 0), (z = 1);
      // a box's faces come out upright
      const [hx, hy, hz] = Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let ux = hy * z - hz * y, uy = hz * x - hx * z, uz = hx * y - hy * x;
      const ul = Math.hypot(ux, uy, uz);
      ux /= ul; uy /= ul; uz /= ul;
      axisU.set([ux, uy, uz], c * 3);
      axisV.set([y * uz - z * uy, z * ux - x * uz, x * uy - y * ux], c * 3);
    }

    // ---- vertices split per chart (and per face where the shading is flat)
    const from: number[] = [], chartOf: number[] = [];
    const indices = new Uint32Array(nt * 3);
    {
      const ids = new Pairs(nt * 3);
      const flats = opts.flat ? new Map<string, number>() : null;
      for (let k = 0; k < nt * 3; k++) {
        const t = (k / 3) | 0, v = I[k], c = triChart[t];
        let id: number;
        if (flats) {
          const key = `${v},${c},${Math.round(face[t * 3] * 1e4)},${Math.round(face[t * 3 + 1] * 1e4)},${Math.round(face[t * 3 + 2] * 1e4)}`;
          let had = flats.get(key);
          if (had === undefined) flats.set(key, (had = from.length));
          id = had;
        } else id = ids.of(v, c);
        if (id === from.length) {
          from.push(v);
          chartOf.push(c);
        }
        indices[k] = id;
      }
    }
    const nv = from.length;

    // ---- flat coordinates and each chart's box
    const flatUv = new Float32Array(nv * 2);
    const lo = new Float64Array(charts * 2).fill(Infinity), hi = new Float64Array(charts * 2).fill(-Infinity);
    for (let v = 0; v < nv; v++) {
      const c = chartOf[v], i = from[v] * 3;
      const x = P[i] * sx, y = P[i + 1] * sy, z = P[i + 2] * sz;
      for (let k = 0; k < 2; k++) {
        const a = k ? axisV : axisU;
        const d = x * a[c * 3] + y * a[c * 3 + 1] + z * a[c * 3 + 2];
        flatUv[v * 2 + k] = d;
        if (d < lo[c * 2 + k]) lo[c * 2 + k] = d;
        if (d > hi[c * 2 + k]) hi[c * 2 + k] = d;
      }
    }

    // ---- packed: one density for all, as fine as fits
    let pad = 0;
    const w = new Int32Array(charts), h = new Int32Array(charts), order = new Int32Array(charts);
    const tryAt = (density: number): Packed | null => {
      for (let c = 0; c < charts; c++) {
        w[c] = Math.ceil((hi[c * 2] - lo[c * 2]) * density) + 2 * pad + 1;
        h[c] = Math.ceil((hi[c * 2 + 1] - lo[c * 2 + 1]) * density) + 2 * pad + 1;
        order[c] = c;
      }
      order.sort((a, b) => h[b] - h[a] || w[b] - w[a] || a - b);
      return shelves(w, h, order, side);
    };
    // the densest that fits, by halves
    let low = 0;
    // (much coarser than wanted, most of it lost to gaps: one size up)
    for (;;) {
      pad = Math.max(2, Math.round(side / 341));
      while (pad > 0 && !tryAt(1e-9)) pad--;
      low = 0;
      let high = (side / Math.sqrt(area)) * 1.5;
      for (let i = 0; i < 14; i++) {
        const mid = (low + high) / 2;
        if (tryAt(mid)) low = mid;
        else high = mid;
        await pace();
      }
      if (side >= maxSide || low * texel >= 0.6) break;
      side *= 2;
    }
    const packed = tryAt(low);
    if (!packed) throw new Error('This model has too many separate pieces to lay out its worn layers. Make it simpler first.');
    const density = low;

    const uvs = new Float32Array(nv * 2);
    for (let v = 0; v < nv; v++) {
      const c = chartOf[v];
      uvs[v * 2] = packed.x[c] + pad + 0.5 + (flatUv[v * 2] - lo[c * 2]) * density;
      uvs[v * 2 + 1] = packed.y[c] + pad + 0.5 + (flatUv[v * 2 + 1] - lo[c * 2 + 1]) * density;
    }

    // ---- a chart that lies over itself: the later triangles get charts of their own
    if (round < 3) {
      const over = new Uint8Array(nt);
      const owner = new Int32Array(side * side).fill(-1);
      let count = 0;
      for (let t = 0; t < nt; t++) {
        if (!(t & 255)) await pace();
        const a = indices[t * 3] * 2, b = indices[t * 3 + 1] * 2, c = indices[t * 3 + 2] * 2;
        const ax = uvs[a], ay = uvs[a + 1], bx = uvs[b], by = uvs[b + 1], cx = uvs[c], cy = uvs[c + 1];
        const flat = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (!(Math.abs(flat) > 1e-9)) continue;
        const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.min(side - 1, Math.ceil(Math.max(ax, bx, cx)));
        const y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.min(side - 1, Math.ceil(Math.max(ay, by, cy)));
        for (let y = y0; y <= y1 && !over[t]; y++) {
          for (let x = x0; x <= x1; x++) {
            const v = ((x + 0.5 - ax) * (cy - ay) - (y + 0.5 - ay) * (cx - ax)) / flat;
            const u = ((bx - ax) * (y + 0.5 - ay) - (by - ay) * (x + 0.5 - ax)) / flat;
            if (!(v > 1e-4 && u > 1e-4 && u + v < 1 - 1e-4)) continue;
            const i = y * side + x, o = owner[i];
            if (o < 0) owner[i] = t;
            else if (triChart[o] === triChart[t]) {
              let shared = false;
              for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) if (weld[I[t * 3 + k]] === weld[I[o * 3 + j]]) shared = true;
              if (!shared) {
                over[t] = 1;
                count++;
                break;
              }
            }
          }
        }
      }
      if (count) {
        for (let t = 0; t < nt; t++) if (over[t]) triChart[t] = -1;
        // joined among themselves, the last time each alone
        for (let t = 0; t < nt; t++) {
          if (triChart[t] >= 0) continue;
          const s = t * 3;
          flood(t, round < 2 ? (o) => !!over[o] && face[o * 3] * face[s] + face[o * 3 + 1] * face[s + 1] + face[o * 3 + 2] * face[s + 2] > COS_SEED : () => false);
        }
        continue;
      }
    }

    for (let i = 0; i < uvs.length; i++) uvs[i] /= side;
    const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3), colors = new Uint8Array(nv * 4);
    for (let v = 0; v < nv; v++) {
      const i = from[v];
      for (let k = 0; k < 3; k++) {
        positions[v * 3 + k] = P[i * 3 + k];
        normals[v * 3 + k] = N[i * 3 + k];
      }
      for (let k = 0; k < 4; k++) colors[v * 4 + k] = mesh.colors[i * 4 + k];
    }
    if (opts.flat) {
      // the face's own normal, back in the mesh's numbers
      for (let k = 0; k < nt * 3; k++) {
        const t = (k / 3) | 0;
        if (!twice[t]) continue;
        const x = face[t * 3] * sx, y = face[t * 3 + 1] * sy, z = face[t * 3 + 2] * sz, l = Math.hypot(x, y, z) || 1;
        normals.set([x / l, y / l, z / l], indices[k] * 3);
      }
    }
    return {
      mesh: {
        positions, normals, uvs, colors, indices, groups: mesh.groups, materials: mesh.materials, bounds: mesh.bounds,
        ...(mesh.placeBounds ? { placeBounds: mesh.placeBounds } : {}),
        vertexCount: nv, triangleCount: nt, hasUVs: true, hasColors: mesh.hasColors, notes: mesh.notes,
      },
      from: Int32Array.from(from),
      chart: Int32Array.from(chartOf),
      axisU, axisV, side, density, triChart,
    };
  }
}

/**
 * Charts under `small` (area) join the largest neighbour that faces about the same way (what then lies over itself is taken apart
 * again by the overlap check). Renumbers `triChart`; returns how many are left.
 */
function joinScraps(triChart: Int32Array, charts: number, next: Int32Array, face: Float32Array, twice: Float32Array, small: number): number {
  const nt = triChart.length;
  const area = new Float64Array(charts), normal = new Float64Array(charts * 3);
  for (let t = 0; t < nt; t++) {
    const c = triChart[t];
    area[c] += twice[t] / 2;
    for (let k = 0; k < 3; k++) normal[c * 3 + k] += face[t * 3 + k] * twice[t];
  }
  const start = new Int32Array(charts + 1);
  for (let t = 0; t < nt; t++) start[triChart[t] + 1]++;
  for (let c = 0; c < charts; c++) start[c + 1] += start[c];
  const tris = new Int32Array(nt), put = start.slice();
  for (let t = 0; t < nt; t++) tris[put[triChart[t]]++] = t;
  const into = new Int32Array(charts);
  for (let c = 0; c < charts; c++) into[c] = c;
  const of = (c: number): number => {
    while (into[c] !== c) c = into[c] = into[into[c]];
    return c;
  };
  const order = Int32Array.from(into).sort((a, b) => area[a] - area[b] || a - b);
  for (const c of order) {
    if (of(c) !== c || area[c] >= small) continue;
    let best = -1;
    for (let i = start[c]; i < start[c + 1]; i++) {
      for (let k = 0; k < 3; k++) {
        const o = next[tris[i] * 3 + k];
        if (o < 0) continue;
        const d = of(triChart[o]);
        if (d === c || (best >= 0 && area[d] <= area[best])) continue;
        const dot = normal[c * 3] * normal[d * 3] + normal[c * 3 + 1] * normal[d * 3 + 1] + normal[c * 3 + 2] * normal[d * 3 + 2];
        const long = Math.hypot(normal[c * 3], normal[c * 3 + 1], normal[c * 3 + 2]) * Math.hypot(normal[d * 3], normal[d * 3 + 1], normal[d * 3 + 2]);
        // (within about 70 degrees: laid flat together nothing is squeezed to less than a third)
        if (dot > 0.35 * long) best = d;
      }
    }
    if (best < 0) continue;
    into[c] = best;
    area[best] += area[c];
    for (let k = 0; k < 3; k++) normal[best * 3 + k] += normal[c * 3 + k];
  }
  const id = new Int32Array(charts).fill(-1);
  let count = 0;
  for (let t = 0; t < nt; t++) {
    const c = of(triChart[t]);
    if (id[c] < 0) id[c] = count++;
    triChart[t] = id[c];
  }
  return count;
}

// ---------------------------------------------------------------- reading pictures

const chains = new WeakMap<Pixels, Pixels[]>();
/** The picture and its halvings, so that a picture much finer than the atlas is averaged and not sampled into noise. */
function levels(p: Pixels): Pixels[] {
  let out = chains.get(p);
  if (out) return out;
  chains.set(p, (out = [p]));
  let last = p;
  while (last.width > 1 || last.height > 1) {
    const width = Math.max(1, last.width >> 1), height = Math.max(1, last.height >> 1);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      const y0 = Math.min(last.height - 1, y * 2), y1 = Math.min(last.height - 1, y * 2 + 1);
      for (let x = 0; x < width; x++) {
        const x0 = Math.min(last.width - 1, x * 2), x1 = Math.min(last.width - 1, x * 2 + 1);
        for (let c = 0; c < 4; c++) {
          data[(y * width + x) * 4 + c] = (last.data[(y0 * last.width + x0) * 4 + c] + last.data[(y0 * last.width + x1) * 4 + c] + last.data[(y1 * last.width + x0) * 4 + c] + last.data[(y1 * last.width + x1) * 4 + c]) / 4;
        }
      }
    }
    out.push((last = { data, width, height }));
  }
  return out;
}

const tap = new Float64Array(4);
/** Bilinear, wrapping; `rate` = picture widths one atlas texel covers. Into `tap`, 0..1. */
function read(p: Pixels, u: number, v: number, rate: number): Float64Array {
  const chain = levels(p);
  const step = rate * Math.max(p.width, p.height);
  const l = step > 1 ? chain[Math.min(chain.length - 1, Math.round(Math.log2(step)))] : p;
  const { data, width: w, height: h } = l;
  const x = u * w - 0.5, y = v * h - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const x0 = ((ix % w) + w) % w, x1 = (x0 + 1) % w, y0 = ((iy % h) + h) % h, y1 = (y0 + 1) % h;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) {
    const top = data[a + k] + (data[b + k] - data[a + k]) * fx;
    const bottom = data[c + k] + (data[d + k] - data[c + k]) * fx;
    tap[k] = (top + (bottom - top) * fy) / 255;
  }
  return tap;
}

// ---------------------------------------------------------------- one material at one texel

/** A material to be baked: `m` as Physical numbers, its pictures' pixels and where they lie (null = it has none). */
export interface Paint {
  m: MaterialValue;
  color?: Pixels;
  normal?: Pixels;
  rough?: Pixels;
  packA?: Pixels;
  emission?: Pixels;
  height?: Pixels;
  place: DisplaceSettings | null;
}

export interface BakeLayer extends Paint {
  terms: { slot: number; numbers: number[]; high: boolean; picture?: SurfaceReach['at'] }[];
  heightBlend: number;
  raise?: number;
}

export interface BakeInput {
  atlas: Unwrap;
  /** The mesh the reaches are on: the atlas mesh made finer (lib/surface-mask-parts.ts), and its 4 numbers per vertex. */
  refined: ParsedModel;
  reach: Float32Array;
  /** The mesh the atlas was laid out for (its own UVs). */
  source: ParsedModel;
  size: V3;
  bottom: Paint;
  layers: BakeLayer[];
  /** Per group of the mesh: its own colour and texture. */
  slots: { material: ModelMaterial; texture?: Pixels }[];
  /** A colour that replaces the model's own (tint "override"): no mesh colour, texture or vertex colours. */
  override: boolean;
  /** Multiplies the colour (tint and variety that could not be left to the material's factor). */
  mul: readonly number[];
  side: number;
  pace?: Pace;
}

export interface Baked {
  side: number;
  /** RGBA; alpha only matters where `cut` or `blend`. */
  color: Uint8ClampedArray;
  /** G roughness, B metal; null = the same everywhere (`rough`, `metal`). */
  metalRough: Uint8ClampedArray | null;
  rough: number;
  metal: number;
  /** null = nothing bends the surface's own normal. */
  normal: Uint8ClampedArray | null;
  emissive: Uint8ClampedArray | null;
  /** What the emissive picture is times. */
  strength: number;
  /** Holes (a cut-out texture). */
  cut: boolean;
  /** See-through somewhere. */
  blend: boolean;
}

/** One material's answer at a texel. */
class Surface {
  r = 0; g = 0; b = 0; alpha = 1;
  rough = 0.5; metal = 0;
  er = 0; eg = 0; eb = 0;
  /** The bent normal, in the part's scaled frame. */
  nx = 0; ny = 0; nz = 1;
}

/** A material's placement made ready: rows and directions per projection. */
function placer(p: Paint, hasUVs: boolean, mesh: ParsedModel, size: V3, texel: number) {
  const s = p.place;
  if (!s) return null;
  const at = placement(s, hasUVs, wrapBounds(mesh));
  const object = s.frame === 'object';
  const inRows = object ? [1, 1, 1] : size;
  return {
    at,
    height: null as number | null,
    /** Picture widths per atlas texel on the projected faces. */
    rate: (Math.abs(s.scale) * texel) / (object ? (size[0] + size[1] + size[2]) / 3 : 1),
    scale: Math.abs(s.scale),
    cos: Math.cos(s.turn),
    sin: Math.sin(s.turn),
    /** The picture's right and up of projection `i`, as unit vectors. */
    dirs(i: number, out: Float64Array): void {
      for (let h = 0; h < 2; h++) {
        let x = at.rows[i * 6 + h * 3] / inRows[0], y = at.rows[i * 6 + h * 3 + 1] / inRows[1], z = at.rows[i * 6 + h * 3 + 2] / inRows[2];
        const l = (Math.hypot(x, y, z) || 1) * (s.scale < 0 ? -1 : 1) * (h ? -1 : 1);
        out[h * 3] = x / l; out[h * 3 + 1] = y / l; out[h * 3 + 2] = z / l;
      }
    },
  };
}
type Placer = NonNullable<ReturnType<typeof placer>>;

/** The texel being worked out. */
interface Here {
  /** Position in mesh numbers and in scene units. */
  x: number; y: number; z: number;
  /** Mesh UV. */
  u: number; v: number;
  /** Unit normal in the part's scaled frame (before any bending). */
  nx: number; ny: number; nz: number;
  /** The mesh colour, texture and vertex colours together. */
  base: Float64Array;
  /** The mesh UVs' right and up on the surface (unit), and picture widths of the mesh UVs per atlas texel. */
  du: Float64Array;
  uvRate: number;
}

const dirs = new Float64Array(6);

function weigh(pl: Placer, here: Here): void {
  pl.at.facing(here.nx, here.ny, here.nz);
}

/** Reads one picture through up to three projections; `tap`-like answer in `out`. */
function project(pl: Placer, picture: Pixels, here: Here, out: Float64Array): Float64Array {
  out.fill(0);
  const { at } = pl;
  const rate = at.byUv ? here.uvRate * 2 * pl.scale : pl.rate;
  for (let i = 0; i < 3; i++) {
    const w = at.weight[i];
    if (!(w > 0)) continue;
    const t = read(picture, at.u(i, here.x, here.y, here.z, here.u, here.v), at.v(i, here.x, here.y, here.z, here.u, here.v), rate);
    for (let k = 0; k < 4; k++) out[k] += t[k] * w;
  }
  return out;
}

const got = new Float64Array(4);
const luma = (c: Float64Array): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** `n` = the normal the material bends (the surface's own, tilted by a thick edge). */
function surface(p: Paint, pl: Placer | null, here: Here, mul: readonly number[], nx: number, ny: number, nz: number, out: Surface): void {
  const m = p.m;
  if (pl) weigh(pl, here);
  let r = here.base[0] * m.base[0], g = here.base[1] * m.base[1], b = here.base[2] * m.base[2], alpha = m.a[3];
  if (pl && p.color) {
    const c = project(pl, p.color, here, got);
    r *= c[0]; g *= c[1]; b *= c[2]; alpha *= c[3];
  }
  let rough = clamp01(m.a[0]), metal = m.a[1];
  if (pl && p.packA) {
    const c = project(pl, p.packA, here, got);
    rough = c[0]; metal = c[1];
  }
  if (pl && p.rough) rough = Math.min(1, Math.max(0.03, rough * luma(project(pl, p.rough, here, got)) * 2));
  out.r = clamp01(r * mul[0]); out.g = clamp01(g * mul[1]); out.b = clamp01(b * mul[2]);
  out.alpha = clamp01(alpha);
  out.rough = rough;
  out.metal = clamp01(metal);
  out.er = out.eg = out.eb = 0;
  if (m.flags.emission) {
    const strong = Math.max(0, m.b[3]);
    out.er = physLinear(clamp01(m.b[0])) * strong; out.eg = physLinear(clamp01(m.b[1])) * strong; out.eb = physLinear(clamp01(m.b[2])) * strong;
    if (pl && p.emission) {
      const c = project(pl, p.emission, here, got);
      out.er *= physLinear(c[0]); out.eg *= physLinear(c[1]); out.eb *= physLinear(c[2]);
    }
  }
  out.nx = nx; out.ny = ny; out.nz = nz;
  if (!pl || !p.normal) return;
  const { at } = pl;
  const rate = at.byUv ? here.uvRate * 2 * pl.scale : pl.rate;
  let z = 0, sx = 0, sy = 0, sz = 0;
  for (let i = 0; i < 3; i++) {
    const w = at.weight[i];
    if (!(w > 0)) continue;
    const t = read(p.normal, at.u(i, here.x, here.y, here.z, here.u, here.v), at.v(i, here.x, here.y, here.z, here.u, here.v), rate);
    const tx = t[0] * 2 - 1, ty = t[1] * 2 - 1, tz = t[2] * 2 - 1;
    if (at.byUv) {
      const d = here.du, c = pl.cos, s = pl.sin;
      for (let k = 0; k < 3; k++) {
        dirs[k] = d[k] * c + d[3 + k] * s;
        dirs[3 + k] = d[3 + k] * c - d[k] * s;
      }
    } else pl.dirs(i, dirs);
    sx += (dirs[0] * tx + dirs[3] * ty) * w;
    sy += (dirs[1] * tx + dirs[4] * ty) * w;
    sz += (dirs[2] * tx + dirs[5] * ty) * w;
    z += tz * w;
  }
  const strength = m.f[2];
  const x = nx * z + sx * strength, y = ny * z + sy * strength, k = nz * z + sz * strength;
  const l = Math.hypot(x, y, k);
  if (l > 1e-4) (out.nx = x / l), (out.ny = y / l), (out.nz = k / l);
}

function clamp01(v: number): number {
  return v > 0 ? (v < 1 ? v : 1) : 0;
}

/** Per refined triangle: how its 4 reaches go over the surface (scene units), 12 numbers. */
function slopes(mesh: ParsedModel, reach: Float32Array, size: V3): Float32Array {
  const P = mesh.positions, I = mesh.indices;
  const out = new Float32Array((I.length / 3) * 12);
  for (let t = 0; t < I.length / 3; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    const e1 = [0, 1, 2].map((k) => (P[b * 3 + k] - P[a * 3 + k]) * size[k]);
    const e2 = [0, 1, 2].map((k) => (P[c * 3 + k] - P[a * 3 + k]) * size[k]);
    const d11 = e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2], d22 = e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2];
    const d12 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2];
    const det = d11 * d22 - d12 * d12;
    if (!(det > 1e-24)) continue;
    for (let s = 0; s < 4; s++) {
      const r1 = reach[b * 4 + s] - reach[a * 4 + s], r2 = reach[c * 4 + s] - reach[a * 4 + s];
      const x = (d22 * r1 - d12 * r2) / det, y = (d11 * r2 - d12 * r1) / det;
      for (let k = 0; k < 3; k++) out[t * 12 + s * 3 + k] = e1[k] * x + e2[k] * y;
    }
  }
  return out;
}

/**
 * The slope of a layer's thick edge at a texel (the draw's `overEdge` without its contact shade; the reach's slope is the triangle's
 * own, the "pixel" is the texel). Taken off the normal.
 */
function thickEdge(layer: BakeLayer, r: Float32Array, at: number, grad: Float32Array, g: number, p: V3, n: V3, push: number, pix: number, tilt: V3): void {
  const raise = layer.raise!;
  const [nx, ny, nz] = n;
  let ax = Math.abs(nx) > 0.7 ? 0 : 1, ay = Math.abs(nx) > 0.7 ? 1 : 0;
  // two directions along the surface
  let ux = -nz * ay, uy = nz * ax, uz = nx * ay - ny * ax;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const e = Math.max(pix * 0.7, 1e-5);
  let h = 1, sx = 0, sy = 0, sz = 0;
  for (const t of layer.terms) {
    const a = t.numbers;
    if (a[0] < 0) continue;
    const reach = r[at + t.slot];
    const gx = grad[g + t.slot * 3], gy = grad[g + t.slot * 3 + 1], gz = grad[g + t.slot * 3 + 2];
    const lift = push * (t.high ? 1 : -1);
    const v0 = maskValue(reach, a, p, lift);
    const v1 = maskValue(reach + (gx * ux + gy * uy + gz * uz) * e, a, [p[0] + ux * e, p[1] + uy * e, p[2] + uz * e], lift);
    const v2 = maskValue(reach + (gx * vx + gy * vy + gz * vz) * e, a, [p[0] + vx * e, p[1] + vy * e, p[2] + vz * e], lift);
    const du = (v1 - v0) / e, dv = (v2 - v0) / e;
    const steep = Math.hypot(du, dv), half = Math.abs(a[1]);
    const wide = Math.min(0.9, Math.max(2 * half + 0.05, steep * Math.max(4 * pix, 2 * Math.abs(raise))));
    const inverted = a[7] < 0;
    const into = inverted ? a[0] + half - v0 : v0 - (a[0] - half);
    const u = clamp01(into / wide);
    const hk = u * (2 - u);
    let dk = into <= 0 ? 0 : (2 * (1 - u)) / wide;
    if (inverted) dk = -dk;
    sx = sx * hk + (ux * du + vx * dv) * dk * h;
    sy = sy * hk + (uy * du + vy * dv) * dk * h;
    sz = sz * hk + (uz * du + vz * dv) * dk * h;
    h *= hk;
  }
  sx *= raise; sy *= raise; sz *= raise;
  const l = Math.hypot(sx, sy, sz);
  const k = l > 1.1 ? 1.1 / l : 1;
  tilt[0] = sx * k; tilt[1] = sy * k; tilt[2] = sz * k;
}

/** The pictures of one part: every covered texel worked out, then spread a little round the charts so that mip maps stay clean. */
export async function bakeLayers(input: BakeInput): Promise<Baked> {
  const { atlas, refined, reach, source, size, bottom, layers, slots, side } = input;
  const pace = input.pace ?? pacer();
  const mesh = atlas.mesh;
  const nt = mesh.triangleCount;
  const flat = (uvs: Float32Array): Float32Array => uvs.map((v) => v * side);
  const own = await raster(flat(mesh.uvs), mesh.indices, side, pace);
  const fine = await raster(flat(refined.uvs), refined.indices, side, pace);
  const thick = layers.some((l) => !!l.raise);
  const grad = thick ? slopes(refined, reach, size) : new Float32Array(0);
  const texel = atlas.density > 0 ? (atlas.side / side) / atlas.density : 1;

  // per triangle: the mesh UVs' way over the surface, and how many of them a texel covers
  const uvDirs = new Float32Array(nt * 6), uvRate = new Float32Array(nt);
  const P = mesh.positions, I = mesh.indices;
  for (let t = 0; t < nt; t++) {
    if (!source.hasUVs) break;
    const [a, b, c] = [0, 1, 2].map((k) => I[t * 3 + k]);
    const [oa, ob, oc] = [atlas.from[a], atlas.from[b], atlas.from[c]];
    const T = source.uvs;
    const x1 = T[ob * 2] - T[oa * 2], y1 = T[ob * 2 + 1] - T[oa * 2 + 1], x2 = T[oc * 2] - T[oa * 2], y2 = T[oc * 2 + 1] - T[oa * 2 + 1];
    const det = x1 * y2 - x2 * y1;
    const flatArea = Math.abs((mesh.uvs[b * 2] - mesh.uvs[a * 2]) * (mesh.uvs[c * 2 + 1] - mesh.uvs[a * 2 + 1]) - (mesh.uvs[b * 2 + 1] - mesh.uvs[a * 2 + 1]) * (mesh.uvs[c * 2] - mesh.uvs[a * 2])) * side * side;
    if (flatArea > 1e-9) uvRate[t] = Math.sqrt(Math.abs(det) / flatArea);
    if (!(Math.abs(det) > 1e-12)) continue;
    const e1 = [0, 1, 2].map((k) => (P[b * 3 + k] - P[a * 3 + k]) * size[k]), e2 = [0, 1, 2].map((k) => (P[c * 3 + k] - P[a * 3 + k]) * size[k]);
    // right = the way u grows, up = the way v falls
    const du = [0, 1, 2].map((k) => (e1[k] * y2 - e2[k] * y1) / det), dv = [0, 1, 2].map((k) => -(e2[k] * x1 - e1[k] * x2) / det);
    const lu = Math.hypot(...du) || 1, lv = Math.hypot(...dv) || 1;
    for (let k = 0; k < 3; k++) {
      uvDirs[t * 6 + k] = du[k] / lu;
      uvDirs[t * 6 + 3 + k] = dv[k] / lv;
    }
  }
  const group = new Int32Array(nt);
  mesh.groups.forEach((g, i) => group.fill(i, Math.floor(g.start / 3), Math.floor((g.start + g.count) / 3)));

  const glows = [bottom, ...layers].some((p) => p.m.flags.emission && p.m.b[3] > 0 && Math.max(p.m.b[0], p.m.b[1], p.m.b[2]) > 0);
  const count = side * side;
  const color = new Uint8ClampedArray(count * 4), mr = new Uint8ClampedArray(count * 4), normal = new Uint8ClampedArray(count * 4);
  const emit = glows ? new Float32Array(count * 3) : null;

  const bp = placer(bottom, source.hasUVs, mesh, size, texel);
  const lp = layers.map((l) => placer(l, source.hasUVs, mesh, size, texel));
  const base = new Surface(), over = new Surface(), under = new Surface();
  const here: Here = { x: 0, y: 0, z: 0, u: 0, v: 0, nx: 0, ny: 1, nz: 0, base: new Float64Array([1, 1, 1]), du: new Float64Array(6), uvRate: 0 };
  const p: V3 = [0, 0, 0], n: V3 = [0, 1, 0], tilt: V3 = [0, 0, 0];
  let lowRough = 2, highRough = -1, lowMetal = 2, highMetal = -1, bent = false, cut = false, blend = false, top = 0;
  const heightAt = (paint: Paint, pl: Placer): number => {
    weigh(pl, here);
    return luma(project(pl, paint.height!, here, got)) - 0.5;
  };

  for (let i = 0; i < count; i++) {
    if (!(i & 1023)) await pace();
    const t = own.owner[i];
    if (t < 0) continue;
    const w1 = own.b1[i], w2 = own.b2[i], w0 = 1 - w1 - w2;
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    here.x = P[a * 3] * w0 + P[b * 3] * w1 + P[c * 3] * w2;
    here.y = P[a * 3 + 1] * w0 + P[b * 3 + 1] * w1 + P[c * 3 + 1] * w2;
    here.z = P[a * 3 + 2] * w0 + P[b * 3 + 2] * w1 + P[c * 3 + 2] * w2;
    const N = mesh.normals;
    const nx = (N[a * 3] * w0 + N[b * 3] * w1 + N[c * 3] * w2) / size[0];
    const ny = (N[a * 3 + 1] * w0 + N[b * 3 + 1] * w1 + N[c * 3 + 1] * w2) / size[1];
    const nz = (N[a * 3 + 2] * w0 + N[b * 3 + 2] * w1 + N[c * 3 + 2] * w2) / size[2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    here.nx = nx / nl; here.ny = ny / nl; here.nz = nz / nl;
    const [oa, ob, oc] = [atlas.from[a], atlas.from[b], atlas.from[c]];
    here.u = source.uvs[oa * 2] * w0 + source.uvs[ob * 2] * w1 + source.uvs[oc * 2] * w2;
    here.v = source.uvs[oa * 2 + 1] * w0 + source.uvs[ob * 2 + 1] * w1 + source.uvs[oc * 2 + 1] * w2;
    here.du.set(uvDirs.subarray(t * 6, t * 6 + 6));
    here.uvRate = uvRate[t];

    // the model's own colour: mesh material, its texture, vertex colours
    let cutAlpha = 1;
    here.base[0] = here.base[1] = here.base[2] = 1;
    if (!input.override) {
      const slot = slots[group[t]];
      const mat = slot.material;
      for (let k = 0; k < 3; k++) here.base[k] = mat.baseColor[k];
      let alpha = mat.baseColor[3];
      if (mesh.hasColors) {
        for (let k = 0; k < 3; k++) here.base[k] *= (mesh.colors[a * 4 + k] * w0 + mesh.colors[b * 4 + k] * w1 + mesh.colors[c * 4 + k] * w2) / 255;
        alpha *= (mesh.colors[a * 4 + 3] * w0 + mesh.colors[b * 4 + 3] * w1 + mesh.colors[c * 4 + 3] * w2) / 255;
      }
      if (slot.texture) {
        const tex = read(slot.texture, here.u, here.v, here.uvRate);
        for (let k = 0; k < 3; k++) here.base[k] *= tex[k];
        alpha *= tex[3];
      }
      if (mat.alphaMode !== 'opaque' && alpha < mat.alphaCutoff) cutAlpha = 0;
    }

    surface(bottom, bp, here, input.mul, here.nx, here.ny, here.nz, base);

    // the reaches, from the finer mesh
    const f = fine.owner[i];
    if (f >= 0) {
      const v1 = fine.b1[i], v2 = fine.b2[i], v0 = 1 - v1 - v2;
      const fa = refined.indices[f * 3] * 4, fb = refined.indices[f * 3 + 1] * 4, fc = refined.indices[f * 3 + 2] * 4;
      p[0] = here.x * size[0]; p[1] = here.y * size[1]; p[2] = here.z * size[2];
      let hasUnder = 0, underHeight = NaN;
      for (let l = 0; l < layers.length; l++) {
        const layer = layers[l];
        let push = 0;
        if (layer.heightBlend > 0 && bottom.height && bp) {
          if (!hasUnder) {
            underHeight = heightAt(bottom, bp);
            hasUnder = 1;
          }
          let rise = underHeight;
          if (layer.height && lp[l]) rise -= 0.5 * heightAt(layer, lp[l]!);
          push = Math.min(1, layer.heightBlend) * 1.2 * rise;
        }
        let m = 1;
        for (const term of layer.terms) {
          const r = term.picture
            ? term.picture(here.x, here.y, here.z, mesh.normals[a * 3], mesh.normals[a * 3 + 1], mesh.normals[a * 3 + 2], here.u, here.v)
            : reach[fa + term.slot] * v0 + reach[fb + term.slot] * v1 + reach[fc + term.slot] * v2;
          m *= maskAmount(r, term.numbers, p, push * (term.high ? 1 : -1));
          if (!(m > 0)) break;
        }
        if (!(m >= 1 / 512)) continue;
        let ox = here.nx, oy = here.ny, oz = here.nz;
        if (layer.raise) {
          // (the reaches at the texel, in one place for the edge)
          for (let s = 0; s < 4; s++) here4[s] = reach[fa + s] * v0 + reach[fb + s] * v1 + reach[fc + s] * v2;
          n[0] = ox; n[1] = oy; n[2] = oz;
          thickEdge(layer, here4, 0, grad, f * 12, p, n, push, texel, tilt);
          ox -= tilt[0]; oy -= tilt[1]; oz -= tilt[2];
          const len = Math.hypot(ox, oy, oz) || 1;
          ox /= len; oy /= len; oz /= len;
        }
        surface(layer, lp[l], here, input.mul, ox, oy, oz, over);
        // over, by the mask and the layer's own opacity
        const k = m * over.alpha;
        const alpha = k + base.alpha * (1 - k);
        const share = alpha > 0 ? k / alpha : 0;
        Object.assign(under, base);
        base.r = under.r + (over.r - under.r) * share;
        base.g = under.g + (over.g - under.g) * share;
        base.b = under.b + (over.b - under.b) * share;
        base.rough = under.rough + (over.rough - under.rough) * share;
        base.metal = under.metal + (over.metal - under.metal) * share;
        base.er = under.er + (over.er - under.er) * share;
        base.eg = under.eg + (over.eg - under.eg) * share;
        base.eb = under.eb + (over.eb - under.eb) * share;
        const x = under.nx + (over.nx - under.nx) * share, y = under.ny + (over.ny - under.ny) * share, z = under.nz + (over.nz - under.nz) * share;
        const len = Math.hypot(x, y, z) || 1;
        base.nx = x / len; base.ny = y / len; base.nz = z / len;
        base.alpha = alpha;
      }
    }

    const at = i * 4;
    color[at] = base.r * 255; color[at + 1] = base.g * 255; color[at + 2] = base.b * 255;
    color[at + 3] = base.alpha * cutAlpha * 255;
    if (!cutAlpha) cut = true;
    else if (color[at + 3] < 254) blend = true;
    mr[at] = 255; mr[at + 1] = base.rough * 255; mr[at + 2] = base.metal * 255; mr[at + 3] = 255;
    if (mr[at + 1] < lowRough) lowRough = mr[at + 1];
    if (mr[at + 1] > highRough) highRough = mr[at + 1];
    if (mr[at + 2] < lowMetal) lowMetal = mr[at + 2];
    if (mr[at + 2] > highMetal) highMetal = mr[at + 2];
    if (emit) {
      emit[i * 3] = base.er; emit[i * 3 + 1] = base.eg; emit[i * 3 + 2] = base.eb;
      top = Math.max(top, base.er, base.eg, base.eb);
    }
    // the normal in the atlas's tangent space, as a program reading the file will build it (writer: model-glb.ts `atlasGeometry`)
    const ch = atlas.chart[a] * 3;
    const U = atlas.axisU, V = atlas.axisV;
    let d = U[ch] * here.nx + U[ch + 1] * here.ny + U[ch + 2] * here.nz;
    let tx = U[ch] - here.nx * d, ty = U[ch + 1] - here.ny * d, tz = U[ch + 2] - here.nz * d;
    let l = Math.hypot(tx, ty, tz);
    if (!(l > 1e-6)) {
      // u runs along the normal here: any direction of the surface
      d = here.nx;
      tx = 1 - here.nx * d; ty = -here.ny * d; tz = -here.nz * d;
      l = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= l; ty /= l; tz /= l;
    let bx = here.ny * tz - here.nz * ty, by = here.nz * tx - here.nx * tz, bz = here.nx * ty - here.ny * tx;
    // the picture's green runs up, against v
    if (bx * V[ch] + by * V[ch + 1] + bz * V[ch + 2] > 0) (bx = -bx), (by = -by), (bz = -bz);
    const x = base.nx * tx + base.ny * ty + base.nz * tz;
    const y = base.nx * bx + base.ny * by + base.nz * bz;
    const z = Math.max(0.05, base.nx * here.nx + base.ny * here.ny + base.nz * here.nz);
    const len = Math.hypot(x, y, z);
    normal[at] = (x / len) * 127.5 + 127.5; normal[at + 1] = (y / len) * 127.5 + 127.5; normal[at + 2] = (z / len) * 127.5 + 127.5; normal[at + 3] = 255;
    if (Math.abs(x / len) > 0.012 || Math.abs(y / len) > 0.012) bent = true;
  }

  // ---- spread round the charts
  const filled = new Uint8Array(count);
  for (let i = 0; i < count; i++) filled[i] = own.owner[i] >= 0 ? 1 : 0;
  let edge: number[] = [];
  for (let i = 0; i < count; i++) if (!filled[i]) edge.push(i);
  const strength = Math.max(1, top);
  const emissive = emit && top > 0 ? new Uint8ClampedArray(count * 4) : null;
  if (emissive) {
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) {
        const v = emit![i * 3 + k] / strength;
        emissive[i * 4 + k] = (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;
      }
      emissive[i * 4 + 3] = 255;
    }
  }
  const pictures = [color, mr, normal, ...(emissive ? [emissive] : [])];
  for (let round = 0; round < 6; round++) {
    const found: number[] = [], from: number[] = [], rest: number[] = [];
    for (const i of edge) {
      const x = i % side;
      const j = x > 0 && filled[i - 1] ? i - 1 : x < side - 1 && filled[i + 1] ? i + 1 : i >= side && filled[i - side] ? i - side : i + side < count && filled[i + side] ? i + side : -1;
      if (j < 0) rest.push(i);
      else found.push(i), from.push(j);
    }
    found.forEach((i, k) => {
      for (const d of pictures) d.copyWithin(i * 4, from[k] * 4, from[k] * 4 + 4);
      filled[i] = 1;
    });
    edge = rest;
    await pace();
  }
  // what is left holds the average, so that far mip levels do not darken
  for (const d of pictures) {
    const sum = [0, 0, 0, 0];
    let n = 0;
    for (let i = 0; i < count; i += 7) {
      if (!filled[i]) continue;
      for (let k = 0; k < 4; k++) sum[k] += d[i * 4 + k];
      n++;
    }
    const mean = d === normal ? [128, 128, 255, 255] : sum.map((v) => Math.round(v / (n || 1)));
    for (const i of edge) d.set(mean, i * 4);
  }

  const sameRough = highRough - lowRough <= 1, sameMetal = highMetal - lowMetal <= 1;
  return {
    side,
    color,
    metalRough: sameRough && sameMetal ? null : mr,
    rough: Math.max(0, highRough + lowRough) / 510,
    metal: Math.max(0, highMetal + lowMetal) / 510,
    normal: bent ? normal : null,
    emissive,
    strength,
    cut,
    blend,
  };
}
const here4 = new Float32Array(4);
