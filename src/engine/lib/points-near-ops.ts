/**
 * The maths of the "nearby" point nodes: Attribute Transfer, Smooth Points, Merge Close Points, Count Nearby and Join Nearby Points.
 * Pure CPU functions on Float32Arrays built on the grid of lib/points-near.ts. Values are immutable: each function returns a new value and
 * shares what it does not change. A distance of 0 means "work it out from how the points are spread" (`distanceOrAuto`).
 */
import type { PointAttr, PointsValue } from '../types';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { defaultPointSize, pointSpacing } from './points';
import { buildNearGrid, countWithin, distanceOrAuto, forEachWithin, nearestK } from './points-near';
import { withAttr, withPositions } from './points-ops';

/** The most givers a point averages in Attribute Transfer. */
export const MAX_GIVERS = 8;
/** The most neighbours a point averages in Smooth Points. */
export const MAX_NEIGHBOURS = 16;
/** The most lines Join Nearby Points builds (more are thinned evenly); each is a thin 3-sided bar of 6 corners. */
export const MAX_LINES = 120_000;

const smooth01 = (t: number): number => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c); };

/** What a point has for a value it does not carry yet: colour white, size the usual dot size, anything else 0. */
function fillFor(pv: PointsValue, name: string, size: number): Float32Array {
  const out = new Float32Array(pv.count * size);
  if (name === 'Cd' && size === 4) out.fill(1);
  else if (name === 'size' && size === 1) out.fill(defaultPointSize(pv));
  return out;
}

/** The values (by name) a pair of points carry that a copy can use: the name must exist in `from`. */
export function copyableNames(from: PointsValue, names: readonly string[]): string[] {
  return names.filter((n, i) => n && names.indexOf(n) === i && from.attrs[n] && from.attrs[n].size >= 1);
}

export interface CopyNearbyOptions {
  names: string[];
  /** Scene units; 0 = automatic. */
  distance: number;
  /** 0 = a sharp edge (full strength out to the distance), 1 = fades all the way from the giver to the distance. */
  soft: number;
  /** 0..1 overall. */
  strength: number;
  /** How many of the nearest givers are averaged (1..8). */
  nearest: number;
}

/**
 * Copy named values from the nearest giving points. A point with a giver within the distance takes the giver's value, mixed in by a
 * weight that is 1 on the spot and fades to 0 at the distance (softly, `soft`). Points with no giver near keep what they had.
 * Returns the new points and how many received something.
 */
export function copyFromNearby(pv: PointsValue, from: PointsValue, o: CopyNearbyOptions): { points: PointsValue; reached: number; copied: string[] } {
  const names = copyableNames(from, o.names);
  if (!pv.count || !from.count || !names.length) return { points: pv, reached: 0, copied: [] };
  const r = distanceOrAuto(from, o.distance, 2);
  const grid = buildNearGrid(from.P, from.count, r);
  const k = Math.max(1, Math.min(MAX_GIVERS, Math.round(o.nearest)));
  const soft = Math.min(1, Math.max(0, o.soft)), strength = Math.min(1, Math.max(0, o.strength));
  const idx = new Int32Array(k), d2 = new Float64Array(k);
  const out = names.map((n) => {
    const fa = from.attrs[n], ta = pv.attrs[n];
    // reading the same number of channels on both sides; a different size on the receiving side is replaced
    const size = fa.size;
    const data = ta && ta.size === size ? Float32Array.from(ta.data) : fillFor(pv, n, size);
    return { name: n, size, from: fa.data, data };
  });
  let reached = 0;
  for (let i = 0; i < pv.count; i++) {
    const f = nearestK(grid, pv.P[i * 3], pv.P[i * 3 + 1], pv.P[i * 3 + 2], k, r, idx, d2);
    if (!f) continue;
    const t = Math.sqrt(d2[0]) / r;
    const w = (soft > 0 ? smooth01((1 - t) / soft) : 1) * strength;
    if (w <= 0) continue;
    reached++;
    for (const v of out) {
      const s = v.size;
      for (let c = 0; c < s; c++) {
        let sum = 0;
        for (let q = 0; q < f; q++) sum += v.from[idx[q] * s + c];
        const old = v.data[i * s + c];
        v.data[i * s + c] = old + (sum / f - old) * w;
      }
    }
  }
  let result = pv;
  for (const v of out) result = withAttr(result, v.name, { size: v.size as PointAttr['size'], data: v.data });
  return { points: result, reached, copied: names };
}

export interface SmoothOptions {
  /** 'place' = positions; anything else is the name of a value ('Cd', 'size', or your own). */
  what: string;
  /** 0..1 how far each step goes toward the neighbours' average. */
  strength: number;
  /** How many steps. */
  times: number;
  distance: number;
  /** How many nearest neighbours are averaged (1..16). */
  neighbours: number;
  /**
   * Places only: move a point just toward or away from the surface (the way it faces: its own direction value, or the flat of its
   * neighbours), never sideways, so the points ease out roughness without bunching up. Off: they move freely to the neighbours' middle.
   */
  keepSpread?: boolean;
}

/**
 * The direction a flat patch through the points `at` (a point and its neighbours) faces: the smallest axis of their spread, as a unit
 * vector. Returns false (and leaves `out`) when there are too few points or they are in a line or a heap.
 */
function patchNormal(P: Float32Array, i: number, nb: Int32Array, k: number, f: number, out: Float64Array): boolean {
  if (f < 2) return false;
  let mx = P[i * 3], my = P[i * 3 + 1], mz = P[i * 3 + 2];
  for (let q = 0; q < f; q++) { const j = nb[i * k + q]; mx += P[j * 3]; my += P[j * 3 + 1]; mz += P[j * 3 + 2]; }
  mx /= f + 1; my /= f + 1; mz /= f + 1;
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (let q = -1; q < f; q++) {
    const j = q < 0 ? i : nb[i * k + q];
    const dx = P[j * 3] - mx, dy = P[j * 3 + 1] - my, dz = P[j * 3 + 2] - mz;
    xx += dx * dx; xy += dx * dy; xz += dx * dz; yy += dy * dy; yz += dy * dz; zz += dz * dz;
  }
  const scale = Math.max(xx, yy, zz);
  if (!(scale > 1e-18)) return false;
  xx /= scale; xy /= scale; xz /= scale; yy /= scale; yz /= scale; zz /= scale;
  // eigenvalues of the symmetric 3x3 by the trigonometric method; the smallest one's axis is the facing direction
  const q0 = (xx + yy + zz) / 3;
  const p1 = xy * xy + xz * xz + yz * yz;
  const p2 = (xx - q0) ** 2 + (yy - q0) ** 2 + (zz - q0) ** 2 + 2 * p1;
  const pp = Math.sqrt(p2 / 6);
  if (pp < 1e-9) return false;
  const b11 = (xx - q0) / pp, b22 = (yy - q0) / pp, b33 = (zz - q0) / pp, b12 = xy / pp, b13 = xz / pp, b23 = yz / pp;
  const det = b11 * (b22 * b33 - b23 * b23) - b12 * (b12 * b33 - b23 * b13) + b13 * (b12 * b23 - b22 * b13);
  const phi = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  const lmin = q0 + 2 * pp * Math.cos(phi + (2 * Math.PI) / 3);
  // axis of lmin: the biggest cross product of two rows of (C - lmin I)
  const r0 = [xx - lmin, xy, xz], r1 = [xy, yy - lmin, yz], r2 = [xz, yz, zz - lmin];
  const cr = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let best = cr(r0, r1), bl = Math.hypot(best[0], best[1], best[2]);
  for (const c of [cr(r0, r2), cr(r1, r2)]) { const l = Math.hypot(c[0], c[1], c[2]); if (l > bl) { bl = l; best = c; } }
  if (!(bl > 1e-12)) return false;
  out[0] = best[0] / bl; out[1] = best[1] / bl; out[2] = best[2] / bl;
  return true;
}

/**
 * Average a value over each point's neighbours. Neighbours are the nearest few within the distance (found once on the original
 * positions). Each step moves every point's value `strength` of the way to the average of its neighbours; points with no neighbour stay.
 * 'place' eases roughness out of the cloud (see keepSpread: by default points only move along the way they face); a value that is not there leaves the points as they are.
 */
export function smoothPoints(pv: PointsValue, o: SmoothOptions): PointsValue {
  const n = pv.count;
  const place = o.what === 'place';
  const src: PointAttr | undefined = place ? { size: 3, data: pv.P } : pv.attrs[o.what];
  const times = Math.max(0, Math.min(200, Math.round(o.times)));
  const strength = Math.min(1, Math.max(0, o.strength));
  if (n < 2 || !src || !times || strength <= 0) return pv;
  const r = distanceOrAuto(pv, o.distance, 2);
  const k = Math.max(1, Math.min(MAX_NEIGHBOURS, Math.round(o.neighbours)));
  const grid = buildNearGrid(pv.P, n, r);
  const nb = new Int32Array(n * k);
  const nbCount = new Uint8Array(n);
  const idx = new Int32Array(k), d2 = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    const f = nearestK(grid, pv.P[i * 3], pv.P[i * 3 + 1], pv.P[i * 3 + 2], k, r, idx, d2, i);
    nbCount[i] = f;
    for (let q = 0; q < f; q++) nb[i * k + q] = idx[q];
  }
  const s = src.size;
  // keeping the spread: each point's facing direction (stored, or the flat of its neighbours); 0 0 0 = move freely
  let face: Float32Array | null = null;
  if (place && o.keepSpread !== false) {
    face = new Float32Array(n * 3);
    const N = pv.attrs.N && pv.attrs.N.size >= 3 ? pv.attrs.N : null;
    const v = new Float64Array(3);
    for (let i = 0; i < n; i++) {
      let ok = false;
      if (N) {
        const x = N.data[i * N.size], y = N.data[i * N.size + 1], z = N.data[i * N.size + 2], l = Math.hypot(x, y, z);
        if (l > 1e-9) { v[0] = x / l; v[1] = y / l; v[2] = z / l; ok = true; }
      }
      if (!ok) ok = patchNormal(pv.P, i, nb, k, nbCount[i], v);
      if (ok) { face[i * 3] = v[0]; face[i * 3 + 1] = v[1]; face[i * 3 + 2] = v[2]; }
    }
  }
  let cur = Float32Array.from(src.data);
  let next = new Float32Array(cur.length);
  for (let it = 0; it < times; it++) {
    for (let i = 0; i < n; i++) {
      const f = nbCount[i];
      for (let c = 0; c < s; c++) {
        const old = cur[i * s + c];
        if (!f) { next[i * s + c] = old; continue; }
        let sum = 0;
        for (let q = 0; q < f; q++) sum += cur[nb[i * k + q] * s + c];
        next[i * s + c] = old + (sum / f - old) * strength;
      }
      if (face && f) {
        const fx = face[i * 3], fy = face[i * 3 + 1], fz = face[i * 3 + 2];
        if (fx !== 0 || fy !== 0 || fz !== 0) {
          // keep only the part of the move along the facing direction
          const mx = next[i * 3] - cur[i * 3], my = next[i * 3 + 1] - cur[i * 3 + 1], mz = next[i * 3 + 2] - cur[i * 3 + 2];
          const d = mx * fx + my * fy + mz * fz;
          next[i * 3] = cur[i * 3] + d * fx; next[i * 3 + 1] = cur[i * 3 + 1] + d * fy; next[i * 3 + 2] = cur[i * 3 + 2] + d * fz;
        }
      }
    }
    [cur, next] = [next, cur];
  }
  return place ? withPositions(pv, cur) : withAttr(pv, o.what, { size: src.size, data: cur });
}

/** The result of merging: the new points, and which new point each old point became. */
export interface MergeResult {
  points: PointsValue;
  /** New point number of each old point. */
  remap: Int32Array;
  left: number;
}

/**
 * Merge points that are closer than `distance` into one. The first point not yet taken becomes the middle of a group and takes every
 * free point within the distance of it; the group's point sits at the average place with the average of every value (a stable `id` keeps
 * the first one; a direction is averaged and made unit length again). Triangles are renumbered and any that now touch the same point
 * twice are dropped. `from` goes when the count changed (the points no longer match what they were made from).
 */
export function mergeClosePoints(pv: PointsValue, distance: number): MergeResult {
  const n = pv.count;
  const remap = new Int32Array(n);
  if (n < 2) { for (let i = 0; i < n; i++) remap[i] = i; return { points: pv, remap, left: n }; }
  const r = distanceOrAuto(pv, distance, 0.5);
  const grid = buildNearGrid(pv.P, n, r);
  remap.fill(-1);
  const anchors: number[] = [];
  for (let i = 0; i < n; i++) {
    if (remap[i] >= 0) continue;
    const x = pv.P[i * 3], y = pv.P[i * 3 + 1], z = pv.P[i * 3 + 2];
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { remap[i] = anchors.length; anchors.push(i); continue; }
    const c = anchors.length;
    anchors.push(i);
    remap[i] = c;
    forEachWithin(grid, x, y, z, r, (j) => { if (remap[j] < 0) remap[j] = c; });
  }
  const m = anchors.length;
  if (m === n) { for (let i = 0; i < n; i++) remap[i] = i; return { points: pv, remap, left: n }; }
  const members = new Float64Array(m);
  const P = new Float32Array(m * 3);
  const acc = new Float64Array(m * 3);
  for (let i = 0; i < n; i++) {
    const c = remap[i];
    members[c]++;
    for (let a = 0; a < 3; a++) acc[c * 3 + a] += pv.P[i * 3 + a];
  }
  for (let c = 0; c < m; c++) for (let a = 0; a < 3; a++) P[c * 3 + a] = acc[c * 3 + a] / members[c];
  const attrs: Record<string, PointAttr> = {};
  for (const name of Object.keys(pv.attrs)) {
    const a = pv.attrs[name], s = a.size;
    const sum = new Float64Array(m * s);
    for (let i = 0; i < n; i++) {
      const c = remap[i];
      for (let q = 0; q < s; q++) sum[c * s + q] += a.data[i * s + q];
    }
    const data = new Float32Array(m * s);
    for (let c = 0; c < m; c++) {
      if (name === 'id') { for (let q = 0; q < s; q++) data[c * s + q] = a.data[anchors[c] * s + q]; continue; }
      for (let q = 0; q < s; q++) data[c * s + q] = sum[c * s + q] / members[c];
      if (name === 'N' && s >= 3) {
        const l = Math.hypot(data[c * s], data[c * s + 1], data[c * s + 2]);
        if (l > 1e-9) for (let q = 0; q < 3; q++) data[c * s + q] /= l;
        else for (let q = 0; q < 3; q++) data[c * s + q] = a.data[anchors[c] * s + q];
      }
    }
    attrs[name] = { size: s, data };
  }
  const out: PointsValue = { kind: 'points', count: m, P, attrs };
  if (pv.tris) {
    const t = pv.tris, tmp = new Uint32Array(t.length);
    let kept = 0;
    for (let i = 0; i + 2 < t.length; i += 3) {
      const a = remap[t[i]], b = remap[t[i + 1]], c = remap[t[i + 2]];
      if (a !== b && b !== c && a !== c) { tmp[kept++] = a; tmp[kept++] = b; tmp[kept++] = c; }
    }
    if (kept > 0) out.tris = tmp.slice(0, kept);
  }
  return { points: out, remap, left: m };
}

export interface CountOptions {
  distance: number;
  /** Also write `crowded`: nearby divided by the largest nearby of all, 0..1. */
  crowded: boolean;
  name: string;
}

/** Writes how many other points are within the distance of each point under `name` (default "nearby"), and optionally 0..1 "crowded". */
export function countNearby(pv: PointsValue, o: CountOptions): { points: PointsValue; most: number } {
  const n = pv.count;
  const r = distanceOrAuto(pv, o.distance, 2);
  const grid = buildNearGrid(pv.P, n, r);
  const nearby = new Float32Array(n);
  let most = 0;
  for (let i = 0; i < n; i++) {
    const c = countWithin(grid, pv.P[i * 3], pv.P[i * 3 + 1], pv.P[i * 3 + 2], r, i);
    nearby[i] = c;
    if (c > most) most = c;
  }
  let out = withAttr(pv, o.name || 'nearby', { size: 1, data: nearby });
  if (o.crowded) {
    const crowded = new Float32Array(n);
    if (most > 0) for (let i = 0; i < n; i++) crowded[i] = nearby[i] / most;
    out = withAttr(out, 'crowded', { size: 1, data: crowded });
  }
  return { points: out, most };
}

/** The picture of the counts: sparse points dim blue, crowded ones bright warm, so the dense places show at once. Returns a copy. */
export function previewOfCrowd(pv: PointsValue, crowded: Float32Array): PointsValue {
  const n = pv.count;
  const Cd = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = Math.min(1, Math.max(0, crowded[i]));
    Cd[i * 4] = 0.25 + 0.75 * w;
    Cd[i * 4 + 1] = 0.35 + 0.35 * w * (1 - w) * 2 + 0.2 * w;
    Cd[i * 4 + 2] = 0.95 - 0.8 * w;
    Cd[i * 4 + 3] = 1;
  }
  const { key: _k, gpu: _g, ...rest } = pv;
  return { ...rest, attrs: { ...pv.attrs, Cd: { size: 4, data: Cd } } };
}

export interface JoinOptions {
  /** Most lines leaving one point. */
  links: number;
  distance: number;
}

/**
 * Which pairs of points get a line: every point is joined to its nearest `links` neighbours within the distance. A pair is listed once
 * (a, b with a < b) however many ways it was found. Returns [a0, b0, a1, b1, ...].
 */
export function joinPairs(pv: PointsValue, o: JoinOptions): Int32Array {
  const n = pv.count;
  const k = Math.max(1, Math.min(16, Math.round(o.links)));
  if (n < 2) return new Int32Array(0);
  const r = distanceOrAuto(pv, o.distance, 2);
  const grid = buildNearGrid(pv.P, n, r);
  const list = new Int32Array(n * k).fill(-1);
  const idx = new Int32Array(k), d2 = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    const f = nearestK(grid, pv.P[i * 3], pv.P[i * 3 + 1], pv.P[i * 3 + 2], k, r, idx, d2, i);
    for (let q = 0; q < f; q++) list[i * k + q] = idx[q];
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let q = 0; q < k; q++) {
      const j = list[i * k + q];
      if (j < 0) break;
      if (i < j) { out.push(i, j); continue; }
      // j < i: it is a repeat when j also picked i
      let again = false;
      for (let s = 0; s < k; s++) if (list[j * k + s] === i) { again = true; break; }
      if (!again) out.push(j, i);
    }
  }
  return Int32Array.from(out);
}

/** Thin lines: the default thickness (radius, scene units) when the user leaves it at 0. */
export const autoLineRadius = (pv: PointsValue): number => Math.max(1e-4, pointSpacing(pv) * 0.04);

/**
 * A mesh of thin 3-sided bars, one per pair (at most MAX_LINES, thinned evenly). `colors` = the colour of each point (rgba 0..1) or null for
 * `fixed`. Each bar takes its end colours from its two points, so a line fades from one colour to the other.
 * `radii` (optional) = the radius at each point's end, so a line can taper (Point Trails); `radius` is used where it is missing.
 * Returns the mesh and how many lines it holds.
 */
export function linesMesh(pv: PointsValue, pairs: Int32Array, radius: number, fixed: [number, number, number, number], useColors: boolean, radii?: Float32Array): { mesh: ParsedModel; lines: number } {
  let total = pairs.length / 2;
  const stride = total > MAX_LINES ? total / MAX_LINES : 1;
  const lines = Math.min(total, MAX_LINES);
  const V = lines * 6;
  const positions = new Float32Array(V * 3), normals = new Float32Array(V * 3), colors = new Uint8Array(V * 4), indices = new Uint32Array(lines * 18);
  const Cd = pv.attrs.Cd && pv.attrs.Cd.size === 4 ? pv.attrs.Cd.data : null;
  const byte = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const fx = [byte(fixed[0]), byte(fixed[1]), byte(fixed[2]), byte(fixed[3])];
  for (let L = 0; L < lines; L++) {
    const pi = Math.floor(L * stride) * 2;
    const a = pairs[pi], b = pairs[pi + 1];
    const ax = pv.P[a * 3], ay = pv.P[a * 3 + 1], az = pv.P[a * 3 + 2], bx = pv.P[b * 3], by = pv.P[b * 3 + 1], bz = pv.P[b * 3 + 2];
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    // two directions square to the line
    let ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = dz; uy = 0; uz = -dx; } else { ux = 0; uy = -dz; uz = dy; }
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const base = L * 6;
    for (let e = 0; e < 2; e++) {
      const px = e ? bx : ax, py = e ? by : ay, pz = e ? bz : az, pt = e ? b : a;
      for (let s = 0; s < 3; s++) {
        const th = (s / 3) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
        const nx = ux * cs + vx * sn, ny = uy * cs + vy * sn, nz = uz * cs + vz * sn;
        const o = base + e * 3 + s;
        const rr = radii ? radii[pt] : radius;
        positions[o * 3] = px + nx * rr; positions[o * 3 + 1] = py + ny * rr; positions[o * 3 + 2] = pz + nz * rr;
        normals[o * 3] = nx; normals[o * 3 + 1] = ny; normals[o * 3 + 2] = nz;
        if (useColors && Cd) { for (let c = 0; c < 4; c++) colors[o * 4 + c] = byte(Cd[pt * 4 + c]); } else { for (let c = 0; c < 4; c++) colors[o * 4 + c] = fx[c]; }
      }
    }
    for (let s = 0; s < 3; s++) {
      const s2 = (s + 1) % 3;
      const i = L * 18 + s * 6;
      indices[i] = base + s; indices[i + 1] = base + 3 + s; indices[i + 2] = base + 3 + s2;
      indices[i + 3] = base + s; indices[i + 4] = base + 3 + s2; indices[i + 5] = base + s2;
    }
  }
  total = lines;
  return {
    lines: total,
    mesh: {
      positions, normals, uvs: new Float32Array(V * 2), colors, indices,
      groups: [{ start: 0, count: indices.length, material: 0 }],
      materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: true }],
      bounds: computeBounds(positions), vertexCount: V, triangleCount: indices.length / 3, hasUVs: false, hasColors: true, notes: [],
    },
  };
}
