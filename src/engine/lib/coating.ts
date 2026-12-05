import { computeBounds, type ParsedModel } from './gen-model';
import type { ModelPart } from '../types';

/**
 * Coating (pure CPU): a thick soft layer over the top of any 3D model, with a wavy edge and drips (icing, snow, glaze, chocolate).
 *
 * Steps: merge every part into world space and weld vertices by position; refine the surface by midpoint splitting (Phong-shifted so
 * round things stay round) until the triangles are fine, dropping the triangles far below the cut first so the cost stays small;
 * evaluate a coverage field f per vertex (height above the cut level + wave + drips + a little "faces up"); clip the triangles along
 * f = 0 (marching triangles); push the kept surface outward along the vertex normals by thickness * profile(f) so the edge rounds off
 * and thins to nothing; add the underside (slightly inset, reversed) so the shell is closed. Immutable input, new ParsedModel out.
 */

export interface CoatingParams {
  /** 0 = just a cap on the top, 1 = everything. */
  howFar: number;
  /** Fraction of the model's size (its longest side). */
  thickness: number;
  /** 0..1 wobble of the lower edge. */
  wavy: number;
  /** 0..1 how many / how long the drips are. */
  drips: number;
  seed: number;
  /** 0..1 how round the thick edge is. */
  roundness: number;
  /** 0..1 how finely the source surface is refined first. */
  detail: number;
}

export interface CoatingResult {
  mesh: ParsedModel | null;
  dripCount: number;
}

const MAX_SOURCE_TRIANGLES = 120_000;

function rng(seed: number): () => number {
  let a = (Math.floor(seed) * 2654435761 + 12345) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth01 = (u: number) => u * u * (3 - 2 * u);

/** Inverse transpose of the upper 3x3 of a column-major 4x4 (so non-uniform scale still transforms normals right). */
function normalMatrix(m: number[]): number[] {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-20) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const s = 1 / det;
  // cofactor matrix / det = inverse transpose
  return [A * s, B * s, C * s, -(b * i - c * h) * s, (a * i - c * g) * s, -(a * h - b * g) * s, (b * f - c * e) * s, -(a * f - c * d) * s, (a * e - b * d) * s];
}

function vertexNormals(pos: Float32Array, idx: Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      n[k] += nx;
      n[k + 1] += ny;
      n[k + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (l > 1e-20) {
      n[i] /= l;
      n[i + 1] /= l;
      n[i + 2] /= l;
    } else n[i + 1] = 1;
  }
  return n;
}

interface Welded {
  pos: Float32Array;
  nrm: Float32Array;
  idx: Uint32Array;
}

/** Every part in world space, vertices welded by position, triangles oriented to agree with the source normals. */
function mergeWorld(parts: readonly ModelPart[]): Welded | null {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const world = (m: number[], x: number, y: number, z: number): [number, number, number] => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const usable = parts.filter((q) => q.mesh.triangleCount > 0 && q.matrix.length === 16);
  for (const q of usable) {
    const P = q.mesh.positions;
    for (let i = 0; i < P.length; i += 3) {
      const w = world(q.matrix, P[i], P[i + 1], P[i + 2]);
      for (let k = 0; k < 3; k++) {
        if (w[k] < lo[k]) lo[k] = w[k];
        if (w[k] > hi[k]) hi[k] = w[k];
      }
    }
  }
  if (!usable.length || !isFinite(lo[0])) return null;
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
  const q0 = size * 1e-5;
  const key = new Map<string, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  const srcN: number[] = [];
  for (const part of usable) {
    const P = part.mesh.positions;
    const N = part.mesh.normals;
    const nm = normalMatrix(part.matrix);
    const map = new Int32Array(P.length / 3).fill(-1);
    const wp = new Float32Array(P.length);
    const wn = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      const w = world(part.matrix, P[i], P[i + 1], P[i + 2]);
      wp[i] = w[0];
      wp[i + 1] = w[1];
      wp[i + 2] = w[2];
      const nx = nm[0] * N[i] + nm[3] * N[i + 1] + nm[6] * N[i + 2];
      const ny = nm[1] * N[i] + nm[4] * N[i + 1] + nm[7] * N[i + 2];
      const nz = nm[2] * N[i] + nm[5] * N[i + 1] + nm[8] * N[i + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      wn[i] = nx / l;
      wn[i + 1] = ny / l;
      wn[i + 2] = nz / l;
    }
    const weld = (v: number): number => {
      if (map[v] >= 0) return map[v];
      const k = `${Math.round(wp[v * 3] / q0)},${Math.round(wp[v * 3 + 1] / q0)},${Math.round(wp[v * 3 + 2] / q0)}`;
      let id = key.get(k);
      if (id === undefined) {
        id = pos.length / 3;
        key.set(k, id);
        pos.push(wp[v * 3], wp[v * 3 + 1], wp[v * 3 + 2]);
        srcN.push(0, 0, 0);
      }
      map[v] = id;
      return id;
    };
    const I = part.mesh.indices;
    for (let t = 0; t < I.length; t += 3) {
      let a = weld(I[t]), b = weld(I[t + 1]), c = weld(I[t + 2]);
      if (a === b || b === c || a === c) continue;
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      if (fx * fx + fy * fy + fz * fz < 1e-24 * size * size * size * size) continue;
      const sx = wn[I[t] * 3] + wn[I[t + 1] * 3] + wn[I[t + 2] * 3];
      const sy = wn[I[t] * 3 + 1] + wn[I[t + 1] * 3 + 1] + wn[I[t + 2] * 3 + 1];
      const sz = wn[I[t] * 3 + 2] + wn[I[t + 1] * 3 + 2] + wn[I[t + 2] * 3 + 2];
      if (fx * sx + fy * sy + fz * sz < 0) [b, c] = [c, b];
      idx.push(a, b, c);
    }
  }
  if (!idx.length) return null;
  const P = new Float32Array(pos);
  const I = new Uint32Array(idx);
  return { pos: P, nrm: vertexNormals(P, I), idx: I };
}

interface Drip {
  theta: number;
  w: number;
  len: number;
}

/** The coverage field and everything it needs; `f` > 0 means covered. */
function makeField(bb: { lo: number[]; hi: number[] }, p: CoatingParams, size: number) {
  const rand = rng(p.seed);
  const cx = (bb.lo[0] + bb.hi[0]) / 2;
  const cz = (bb.lo[2] + bb.hi[2]) / 2;
  const H = Math.max(bb.hi[1] - bb.lo[1], size * 1e-3);
  const hf = Math.min(1, Math.max(0, p.howFar));
  const depth = H * (0.05 + 0.95 * hf) + H * 0.2 * Math.pow(hf, 6);
  const cut = bb.hi[1] - depth;
  const amp = Math.min(1, Math.max(0, p.wavy)) * 0.06 * size;
  const ks = [2 + Math.floor(rand() * 3), 4 + Math.floor(rand() * 3), 7 + Math.floor(rand() * 4)];
  const ph = [rand() * 6.2832, rand() * 6.2832, rand() * 6.2832];
  const am = [1, 0.6, 0.35];
  const norm = am[0] + am[1] + am[2];
  const dr = Math.min(1, Math.max(0, p.drips));
  const n = Math.round(dr * 12);
  const drips: Drip[] = [];
  for (let i = 0; i < n; i++) {
    const theta = ((i + 0.15 + rand() * 0.7) / n) * Math.PI * 2 - Math.PI;
    drips.push({ theta, w: size * (0.035 + 0.025 * rand()), len: size * (0.04 + 0.12 * rand()) * (0.45 + 0.9 * dr) });
  }
  const maxDrip = drips.reduce((m, d) => Math.max(m, d.len), 0);
  const upBias = 0.08 * size;
  const wave = (th: number) => {
    let s = 0;
    for (let k = 0; k < 3; k++) s += am[k] * Math.sin(ks[k] * th + ph[k]);
    return (s / norm) * amp;
  };
  /** Coverage before the slope scaling. */
  const raw = (x: number, y: number, z: number, ny: number): number => {
    const dx = x - cx, dz = z - cz;
    const th = Math.atan2(dz, dx);
    const rho = Math.hypot(dx, dz);
    let drip = 0;
    for (const d of drips) {
      let dth = Math.abs(th - d.theta);
      if (dth > Math.PI) dth = 2 * Math.PI - dth;
      const lat = dth * rho;
      if (lat < d.w) {
        const prof = 0.5 + 0.5 * Math.cos((Math.PI * lat) / d.w);
        const v = d.len * Math.pow(prof, 0.6);
        if (v > drip) drip = v;
      }
    }
    return y - cut + wave(th) + drip + upBias * ny;
  };
  const f = (x: number, y: number, z: number, ny: number): number => {
    const sl = Math.sqrt(Math.max(0, 1 - ny * ny));
    return raw(x, y, z, ny) / Math.max(0.3, sl);
  };
  /** Highest value the raw field can reach in a triangle whose highest vertex is at `ymax`. */
  const upper = (ymax: number) => ymax - cut + amp + maxDrip + upBias;
  return { f, upper, drips };
}

/** One midpoint split of every triangle, after dropping those that cannot be covered. Returns null when nothing is left. */
function refineOnce(w: Welded, keep: (ymax: number) => boolean): Welded | null {
  const { pos, nrm, idx } = w;
  const kept: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const y = Math.max(pos[idx[t] * 3 + 1], pos[idx[t + 1] * 3 + 1], pos[idx[t + 2] * 3 + 1]);
    if (keep(y)) kept.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (!kept.length) return null;
  const used = new Map<number, number>();
  const P: number[] = [];
  const N: number[] = [];
  const use = (v: number) => {
    let id = used.get(v);
    if (id === undefined) {
      id = P.length / 3;
      used.set(v, id);
      P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      N.push(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]);
    }
    return id;
  };
  const base: number[] = kept.map(use);
  return { pos: new Float32Array(P), nrm: new Float32Array(N), idx: new Uint32Array(base) };
}

function subdivide(w: Welded): Welded {
  const P = Array.from(w.pos);
  const N = Array.from(w.nrm);
  const mids = new Map<number, number>();
  const mid = (a: number, b: number): number => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const k = lo * 67108864 + hi;
    let id = mids.get(k);
    if (id !== undefined) return id;
    id = P.length / 3;
    mids.set(k, id);
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    let mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    const na = [N[a * 3], N[a * 3 + 1], N[a * 3 + 2]], nb = [N[b * 3], N[b * 3 + 1], N[b * 3 + 2]];
    let nx = na[0] + nb[0], ny = na[1] + nb[1], nz = na[2] + nb[2];
    if (na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2] > 0.8) {
      // Phong shift: pull the midpoint toward both tangent planes so a round surface stays round
      const sa = (ax - mx) * na[0] + (ay - my) * na[1] + (az - mz) * na[2];
      const sb = (bx - mx) * nb[0] + (by - my) * nb[1] + (bz - mz) * nb[2];
      mx += 0.25 * (sa * na[0] + sb * nb[0]);
      my += 0.25 * (sa * na[1] + sb * nb[1]);
      mz += 0.25 * (sa * na[2] + sb * nb[2]);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    P.push(mx, my, mz);
    N.push(nx, ny, nz);
    return id;
  };
  const out = new Uint32Array(w.idx.length * 4);
  let o = 0;
  for (let t = 0; t < w.idx.length; t += 3) {
    const a = w.idx[t], b = w.idx[t + 1], c = w.idx[t + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    out.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o);
    o += 12;
  }
  return { pos: new Float32Array(P), nrm: new Float32Array(N), idx: out };
}

function maxEdge(w: Welded): number {
  let m = 0;
  const { pos, idx } = w;
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k] * 3, b = idx[t + ((k + 1) % 3)] * 3;
      const l = Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
      if (l > m) m = l;
    }
  }
  return m;
}

export function coatModel(parts: readonly ModelPart[], p: CoatingParams): CoatingResult {
  const empty: CoatingResult = { mesh: null, dripCount: 0 };
  let w = mergeWorld(parts);
  if (!w) return empty;
  const bb = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < w.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      bb.lo[k] = Math.min(bb.lo[k], w.pos[i + k]);
      bb.hi[k] = Math.max(bb.hi[k], w.pos[i + k]);
    }
  }
  const size = Math.max(bb.hi[0] - bb.lo[0], bb.hi[1] - bb.lo[1], bb.hi[2] - bb.lo[2], 1e-9);
  const { f, upper, drips } = makeField(bb, p, size);
  const thk = Math.max(1e-4, p.thickness) * size;
  const target = size / (40 + 80 * Math.min(1, Math.max(0, p.detail)));

  // refine until fine (or the triangle budget is spent), dropping what can never be covered each time
  let cur: Welded | null = refineOnce(w, (y) => upper(y) > 0);
  for (let it = 0; cur && it < 7; it++) {
    if (maxEdge(cur) <= target || cur.idx.length / 3 * 4 > MAX_SOURCE_TRIANGLES) break;
    cur = refineOnce(subdivide(cur), (y) => upper(y) > 0);
  }
  if (!cur) return { mesh: null, dripCount: drips.length };
  w = cur;

  // coverage per vertex
  const nv = w.pos.length / 3;
  const fv = new Float32Array(nv);
  for (let v = 0; v < nv; v++) fv[v] = f(w.pos[v * 3], w.pos[v * 3 + 1], w.pos[v * 3 + 2], w.nrm[v * 3 + 1]);

  // clip along f = 0 (marching triangles), keeping f > 0
  const P: number[] = [];
  const N: number[] = [];
  const F: number[] = [];
  const I: number[] = [];
  const remap = new Map<number, number>();
  const cross = new Map<number, number>();
  const old = (v: number): number => {
    let id = remap.get(v);
    if (id === undefined) {
      id = F.length;
      remap.set(v, id);
      P.push(w!.pos[v * 3], w!.pos[v * 3 + 1], w!.pos[v * 3 + 2]);
      N.push(w!.nrm[v * 3], w!.nrm[v * 3 + 1], w!.nrm[v * 3 + 2]);
      F.push(fv[v]);
    }
    return id;
  };
  const edge = (i: number, j: number): number => {
    const lo = Math.min(i, j), hi = Math.max(i, j);
    const k = lo * 67108864 + hi;
    let id = cross.get(k);
    if (id !== undefined) return id;
    const t = fv[lo] / (fv[lo] - fv[hi]);
    id = F.length;
    cross.set(k, id);
    let nx = w!.nrm[lo * 3] + (w!.nrm[hi * 3] - w!.nrm[lo * 3]) * t;
    let ny = w!.nrm[lo * 3 + 1] + (w!.nrm[hi * 3 + 1] - w!.nrm[lo * 3 + 1]) * t;
    let nz = w!.nrm[lo * 3 + 2] + (w!.nrm[hi * 3 + 2] - w!.nrm[lo * 3 + 2]) * t;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    P.push(w!.pos[lo * 3] + (w!.pos[hi * 3] - w!.pos[lo * 3]) * t, w!.pos[lo * 3 + 1] + (w!.pos[hi * 3 + 1] - w!.pos[lo * 3 + 1]) * t, w!.pos[lo * 3 + 2] + (w!.pos[hi * 3 + 2] - w!.pos[lo * 3 + 2]) * t);
    N.push(nx, ny, nz);
    F.push(0);
    return id;
  };
  for (let t = 0; t < w.idx.length; t += 3) {
    const v = [w.idx[t], w.idx[t + 1], w.idx[t + 2]];
    const ins = v.map((x) => fv[x] > 0);
    const count = (ins[0] ? 1 : 0) + (ins[1] ? 1 : 0) + (ins[2] ? 1 : 0);
    if (count === 3) I.push(old(v[0]), old(v[1]), old(v[2]));
    else if (count === 1) {
      const k = ins.indexOf(true);
      const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
      I.push(old(a), edge(a, b), edge(c, a));
    } else if (count === 2) {
      const k = ins.indexOf(false);
      const a = v[(k + 1) % 3], b = v[(k + 2) % 3], c = v[k];
      const ea = old(a), eb = old(b), ebc = edge(b, c), eca = edge(c, a);
      I.push(ea, eb, ebc, ea, ebc, eca);
    }
  }
  if (!I.length) return { mesh: null, dripCount: drips.length };

  // push outward: the thick middle and a rounded edge that thins to zero
  const m = F.length;
  const edgeW = thk * (0.6 + 2.4 * Math.min(1, Math.max(0, p.roundness)));
  const round = Math.min(1, Math.max(0, p.roundness));
  const top = new Float32Array(m * 3);
  const under = new Float32Array(m * 3);
  for (let v = 0; v < m; v++) {
    const u = Math.min(1, Math.max(0, F[v] / edgeW));
    const circle = Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
    const h = smooth01(u) * (1 - round) + circle * round;
    for (let k = 0; k < 3; k++) {
      top[v * 3 + k] = P[v * 3 + k] + N[v * 3 + k] * thk * h;
      under[v * 3 + k] = P[v * 3 + k] - N[v * 3 + k] * thk * 0.12 * smooth01(u);
    }
  }
  const topIdx = new Uint32Array(I);
  const topN = vertexNormals(top, topIdx);
  const positions = new Float32Array(m * 6);
  const normals = new Float32Array(m * 6);
  positions.set(top, 0);
  positions.set(under, m * 3);
  normals.set(topN, 0);
  for (let v = 0; v < m * 3; v++) normals[m * 3 + v] = -N[v];
  // the engine's front faces wind the other way round from the right-hand rule (see primitive-mesh): the top is swapped, the underside is not
  const indices = new Uint32Array(I.length * 2);
  for (let t = 0; t < I.length; t += 3) {
    indices[t] = I[t];
    indices[t + 1] = I[t + 2];
    indices[t + 2] = I[t + 1];
    indices[I.length + t] = I[t] + m;
    indices[I.length + t + 1] = I[t + 1] + m;
    indices[I.length + t + 2] = I[t + 2] + m;
  }
  const vertexCount = m * 2;
  const mesh: ParsedModel = {
    positions,
    normals,
    uvs: new Float32Array(vertexCount * 2),
    colors: new Uint8Array(vertexCount * 4).fill(255),
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null }],
    bounds: computeBounds(positions),
    vertexCount,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
  };
  return { mesh, dripCount: drips.length };
}
