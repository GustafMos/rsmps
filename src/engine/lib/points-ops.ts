/**
 * Pure helpers for the nodes that change a Points wire (Jitter, Noise Move, Attractor, Set Attribute, Delete by Rule).
 * Values are immutable: every function here copies what it changes and shares what it does not (attributes, `tris`, `from`).
 * Loops are tight and allocate nothing per point, so a million points stay fast.
 */
import type { PathValue, PointAttr, PointsValue } from '../types';
import { noise3 } from './cloth/noise';

/** A copy of `pv` with new positions; every other field (attributes, tris, from) is shared. The cache key is dropped (new data). */
export function withPositions(pv: PointsValue, P: Float32Array): PointsValue {
  const out: PointsValue = { kind: 'points', count: pv.count, P, attrs: pv.attrs };
  if (pv.tris) out.tris = pv.tris;
  if (pv.from) out.from = pv.from;
  return out;
}

/** A copy of `pv` with one value added or replaced. */
export function withAttr(pv: PointsValue, name: string, attr: PointAttr): PointsValue {
  const out: PointsValue = { ...pv, attrs: { ...pv.attrs, [name]: attr } };
  delete out.key;
  delete out.gpu; // the card's copy no longer matches
  return out;
}

/** Fast integer hash of (index, salt) to 0..1. Same inputs always give the same number. */
export function hash01(i: number, salt: number): number {
  let h = Math.imul(i | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Shake every point by up to `amount` along each axis. Still (`cycles` = 0): one fixed shake per seed. Moving: each point's shake goes
 * round a closed circle between two fixed random shakes `cycles` times per loop, so frame 0 and the loop end are the same frame.
 */
export function jitterPoints(pv: PointsValue, amount: number, seed: number, phase: number, cycles: number): PointsValue {
  const n = pv.count, src = pv.P, P = new Float32Array(n * 3);
  const s = seed | 0;
  const th = Math.PI * 2 * phase * cycles;
  const c = cycles > 0 ? Math.cos(th) : 1, sn = cycles > 0 ? Math.sin(th) : 0;
  for (let i = 0; i < n * 3; i++) {
    const a = hash01(i, s) * 2 - 1;
    const b = sn === 0 ? 0 : hash01(i, s + 7919) * 2 - 1;
    P[i] = src[i] + amount * (a * c + b * sn);
  }
  return withPositions(pv, P);
}

/**
 * Push every point along a flowing noise field. `size` is the width of one swirl in scene units. `cycles` whole turns per loop
 * (0 = still): the noise is sampled round a closed circle in time, so the loop closes exactly.
 */
export function noiseMovePoints(pv: PointsValue, strength: number, size: number, seed: number, phase: number, cycles: number): PointsValue {
  const n = pv.count, src = pv.P, P = new Float32Array(n * 3);
  const s = seed | 0, inv = 1 / Math.max(1e-4, size);
  const th = Math.PI * 2 * phase * cycles;
  const ox = cycles > 0 ? Math.cos(th) : 0, oz = cycles > 0 ? Math.sin(th) : 0;
  for (let i = 0; i < n; i++) {
    const x = src[i * 3] * inv + ox, y = src[i * 3 + 1] * inv, z = src[i * 3 + 2] * inv + oz;
    P[i * 3] = src[i * 3] + strength * noise3(x, y, z, s);
    P[i * 3 + 1] = src[i * 3 + 1] + strength * noise3(x + 31.7, y + 17.3, z + 9.1, s + 1);
    P[i * 3 + 2] = src[i * 3 + 2] + strength * noise3(x + 57.9, y + 3.7, z + 41.3, s + 2);
  }
  return withPositions(pv, P);
}

/** Largest number of point-to-path-sample distance checks Attract does; a longer path is sampled more coarsely. */
const MAX_PATH_CHECKS = 4e7;

/**
 * Pull every point toward a position (or the nearest point of a path) by `strength` 0..1. `radius` > 0: only points closer than that
 * are pulled, softly (full strength on the spot, none at the radius); 0 = everywhere.
 */
export function attractPoints(pv: PointsValue, target: [number, number, number], strength: number, radius: number, path?: PathValue | null): PointsValue {
  const n = pv.count, src = pv.P, P = new Float32Array(n * 3);
  const pts = path && path.pts.length > 0 ? path.pts : null;
  const step = pts ? Math.max(1, Math.ceil((n * pts.length) / MAX_PATH_CHECKS)) : 1;
  for (let i = 0; i < n; i++) {
    const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
    let tx = target[0], ty = target[1], tz = target[2];
    if (pts) {
      let best = Infinity;
      for (let j = 0; j < pts.length; j += step) {
        const q = pts[j];
        const dx = q[0] - x, dy = q[1] - y, dz = q[2] - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; tx = q[0]; ty = q[1]; tz = q[2]; }
      }
    }
    let w = strength;
    if (radius > 0) {
      const dx = tx - x, dy = ty - y, dz = tz - z;
      const t = 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / radius;
      w = t <= 0 ? 0 : strength * t * t * (3 - 2 * t);
    }
    P[i * 3] = x + (tx - x) * w;
    P[i * 3 + 1] = y + (ty - y) * w;
    P[i * 3 + 2] = z + (tz - z) * w;
  }
  return withPositions(pv, P);
}

export type ValueSource = 'fixed' | 'height' | 'distance' | 'random' | 'age' | 'speed';

/** True when the points carry the per-point velocity (`v`) and age (`age`) that Simulate Points writes. */
export function hasMotionData(pv: PointsValue): boolean {
  return !!(pv.attrs.v && pv.attrs.v.size === 3 && pv.attrs.age && pv.attrs.age.size === 1);
}

/**
 * Per point 0..1 by age (0 at birth, 1 at the oldest point present, which is about the end of life) or by speed (length of velocity,
 * 1 at the fastest). The per-point life length is not on the wire, so the oldest point stands in for it. All 0 when the points carry
 * no velocity/age.
 */
function motionRamp(pv: PointsValue, how: 'age' | 'speed'): Float32Array {
  const n = pv.count, t = new Float32Array(n);
  if (!hasMotionData(pv)) return t;
  if (how === 'age') {
    const a = pv.attrs.age.data;
    let hi = 0;
    for (let i = 0; i < n; i++) if (a[i] > hi) hi = a[i];
    if (hi > 1e-9) for (let i = 0; i < n; i++) t[i] = Math.min(1, Math.max(0, a[i] / hi));
    return t;
  }
  const v = pv.attrs.v.data;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
    t[i] = s;
    if (s > hi) hi = s;
  }
  if (hi > 1e-9) for (let i = 0; i < n; i++) t[i] /= hi;
  return t;
}

/** Per point 0..1: how high it is (lowest = 0), how far from the centre of the bounding box (nearest = 0), or a seeded random number. */
export function pointRamp(pv: PointsValue, how: Exclude<ValueSource, 'fixed'>, seed: number): Float32Array {
  if (how === 'age' || how === 'speed') return motionRamp(pv, how);
  const n = pv.count, P = pv.P, t = new Float32Array(n);
  if (how === 'random') {
    for (let i = 0; i < n; i++) t[i] = hash01(i, seed | 0);
    return t;
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (n === 0) return t;
  if (how === 'height') {
    const span = maxY - minY;
    for (let i = 0; i < n; i++) t[i] = span > 1e-9 ? (P[i * 3 + 1] - minY) / span : 0;
    return t;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  let far = 0;
  for (let i = 0; i < n; i++) {
    const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    t[i] = d;
    if (d > far) far = d;
  }
  if (far > 1e-9) for (let i = 0; i < n; i++) t[i] /= far;
  return t;
}

/**
 * Turn a gradient picture (e.g. from the Gradient node, picture stops included) into a short colour list. The picture is read along the
 * direction in which its colour changes most (left to right, or top to bottom), and each step is the average of the pixels across that
 * direction. Averaging means a picture stop contributes its average colour in that band, so the ramp follows the picture and the dissolve
 * between pictures, without needing a place on the points to sample (points have no picture coordinates). `px` is straight sRGB RGBA bytes.
 */
export function rampFromPixels(px: ArrayLike<number>, w: number, h: number, steps = 33): [number, number, number][] {
  const at = (x: number, y: number, c: number): number => px[(y * w + x) * 4 + c] / 255;
  const avgCol = (x: number, c: number): number => { let a = 0; for (let y = 0; y < h; y++) a += at(x, y, c); return a / h; };
  const avgRow = (y: number, c: number): number => { let a = 0; for (let x = 0; x < w; x++) a += at(x, y, c); return a / w; };
  let dx = 0, dy = 0;
  for (let c = 0; c < 3; c++) { dx += Math.abs(avgCol(0, c) - avgCol(w - 1, c)); dy += Math.abs(avgRow(0, c) - avgRow(h - 1, c)); }
  const horizontal = dx >= dy && w > 1 || h <= 1;
  const len = horizontal ? w : h, out: [number, number, number][] = [];
  for (let k = 0; k < steps; k++) {
    const i = Math.min(len - 1, Math.round((k / (steps - 1)) * (len - 1)));
    out.push([0, 1, 2].map((c) => (horizontal ? avgCol(i, c) : avgRow(i, c))) as [number, number, number]);
  }
  return out;
}

/** Colour along a palette (sRGB 0..1 stops) at t 0..1: straight rgba written to out[o..o+3]. */
function paletteAt(colors: [number, number, number][], t: number, out: Float32Array, o: number): void {
  const m = colors.length;
  if (m === 0) { out[o] = out[o + 1] = out[o + 2] = 0; out[o + 3] = 1; return; }
  const f = Math.min(1, Math.max(0, t)) * (m - 1);
  const k = Math.min(m - 1, Math.floor(f)), u = f - k;
  const a = colors[k], b = colors[Math.min(m - 1, k + 1)];
  out[o] = a[0] + (b[0] - a[0]) * u;
  out[o + 1] = a[1] + (b[1] - a[1]) * u;
  out[o + 2] = a[2] + (b[2] - a[2]) * u;
  out[o + 3] = 1;
}

/** Give every point one colour (`Cd`), either fixed or taken along a gradient by height / distance / random. */
export function setColor(pv: PointsValue, how: ValueSource, fixed: [number, number, number, number], colors: [number, number, number][], seed: number): PointsValue {
  if ((how === 'age' || how === 'speed') && !hasMotionData(pv)) return pv;
  const n = pv.count, data = new Float32Array(n * 4);
  if (how === 'fixed') {
    for (let i = 0; i < n; i++) data.set(fixed, i * 4);
  } else {
    const t = pointRamp(pv, how, seed);
    for (let i = 0; i < n; i++) paletteAt(colors, t[i], data, i * 4);
  }
  return withAttr(pv, 'Cd', { size: 4, data });
}

/** Give every point one number under `name`: fixed, or From..To by height / distance / random. */
export function setNumber(pv: PointsValue, name: string, how: ValueSource, value: number, from: number, to: number, seed: number): PointsValue {
  if ((how === 'age' || how === 'speed') && !hasMotionData(pv)) return pv;
  const n = pv.count, data = new Float32Array(n);
  if (how === 'fixed') data.fill(value);
  else {
    const t = pointRamp(pv, how, seed);
    for (let i = 0; i < n; i++) data[i] = from + (to - from) * t[i];
  }
  return withAttr(pv, name, { size: 1, data });
}

/**
 * Keep only the points where `keep[i]` is 1. Every attribute is remapped; `tris` keeps only triangles whose three points all survive
 * (renumbered). `from` goes when anything was removed (it no longer matches). Nothing removed: the same value comes back.
 */
export function keepPoints(pv: PointsValue, keep: Uint8Array): PointsValue {
  const n = pv.count;
  const remap = new Int32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) remap[i] = keep[i] ? m++ : -1;
  if (m === n) return pv;
  const P = new Float32Array(m * 3);
  const attrs: Record<string, PointAttr> = {};
  for (const name of Object.keys(pv.attrs)) {
    const a = pv.attrs[name], s = a.size;
    attrs[name] = { size: s, data: new Float32Array(m * s) };
  }
  const names = Object.keys(pv.attrs);
  for (let i = 0; i < n; i++) {
    const o = remap[i];
    if (o < 0) continue;
    P[o * 3] = pv.P[i * 3]; P[o * 3 + 1] = pv.P[i * 3 + 1]; P[o * 3 + 2] = pv.P[i * 3 + 2];
    for (let k = 0; k < names.length; k++) {
      const a = pv.attrs[names[k]], s = a.size, d = attrs[names[k]].data;
      for (let c = 0; c < s; c++) d[o * s + c] = a.data[i * s + c];
    }
  }
  const out: PointsValue = { kind: 'points', count: m, P, attrs };
  if (pv.tris) {
    const t = pv.tris;
    let kept = 0;
    const tmp = new Uint32Array(t.length);
    for (let i = 0; i + 2 < t.length; i += 3) {
      const a = remap[t[i]], b = remap[t[i + 1]], c = remap[t[i + 2]];
      if (a >= 0 && b >= 0 && c >= 0) { tmp[kept++] = a; tmp[kept++] = b; tmp[kept++] = c; }
    }
    if (kept > 0) out.tris = tmp.slice(0, kept);
  }
  return out;
}

export type DeleteRule = 'random' | 'below' | 'above' | 'outside-box' | 'outside-sphere' | 'value-below' | 'value-above' | 'selected';

export interface DeleteOptions {
  rule: DeleteRule;
  fraction: number;
  seed: number;
  /** below / above: height (y). */
  height: number;
  /** outside-box: half-size on each axis around the origin. */
  box: [number, number, number];
  /** outside-sphere: radius around the origin. */
  radius: number;
  /** value-below / value-above. */
  attr: string;
  value: number;
  /** rule 'selected': name of the pick (0..1 per point); points at 0.5 or more are removed. */
  selection?: string;
}

/** Which points a rule removes. Returns the keep mask (1 = stays). A named value that does not exist removes nothing. */
export function deleteMask(pv: PointsValue, o: DeleteOptions): Uint8Array {
  const n = pv.count, P = pv.P, keep = new Uint8Array(n).fill(1);
  switch (o.rule) {
    case 'random': for (let i = 0; i < n; i++) if (hash01(i, o.seed | 0) < o.fraction) keep[i] = 0; break;
    case 'below': for (let i = 0; i < n; i++) if (P[i * 3 + 1] < o.height) keep[i] = 0; break;
    case 'above': for (let i = 0; i < n; i++) if (P[i * 3 + 1] > o.height) keep[i] = 0; break;
    case 'outside-box':
      for (let i = 0; i < n; i++) if (Math.abs(P[i * 3]) > o.box[0] || Math.abs(P[i * 3 + 1]) > o.box[1] || Math.abs(P[i * 3 + 2]) > o.box[2]) keep[i] = 0;
      break;
    case 'outside-sphere': {
      const r2 = o.radius * o.radius;
      for (let i = 0; i < n; i++) if (P[i * 3] ** 2 + P[i * 3 + 1] ** 2 + P[i * 3 + 2] ** 2 > r2) keep[i] = 0;
      break;
    }
    case 'selected': {
      const a = pv.attrs[o.selection || 'selected'];
      if (!a) break;
      for (let i = 0; i < n; i++) if (a.data[i * a.size] >= 0.5) keep[i] = 0;
      break;
    }
    case 'value-below':
    case 'value-above': {
      const a = pv.attrs[o.attr];
      if (!a) break;
      const s = a.size, below = o.rule === 'value-below';
      for (let i = 0; i < n; i++) { const v = a.data[i * s]; if (below ? v < o.value : v > o.value) keep[i] = 0; }
      break;
    }
  }
  return keep;
}

export interface MoveOptions {
  move: [number, number, number];
  /** Degrees around x, then y, then z. */
  turn: [number, number, number];
  /** One number for all axes, times a number per axis. */
  scale: number;
  scaleAxes: [number, number, number];
  /** Turn and scale about the middle of the points (true) or about the origin (false). */
  aroundMiddle: boolean;
}

/**
 * Move, turn and scale every point: p' = pivot + R * S * (p - pivot) + move. The turn goes x, then y, then z. `N` (if present) turns with the
 * points (and is corrected for uneven scaling), staying length 1. Everything else is shared.
 */
/** The turn (degrees around x, then y, then z) as a row-major 3x3 matrix: Rz * Ry * Rx. */
export function turnMatrix(turn: [number, number, number]): number[] {
  const [ax, ay, az] = turn.map((d) => (d * Math.PI) / 180);
  const cx = Math.cos(ax), sxn = Math.sin(ax), cy = Math.cos(ay), syn = Math.sin(ay), cz = Math.cos(az), szn = Math.sin(az);
  return [
    cz * cy, cz * syn * sxn - szn * cx, cz * syn * cx + szn * sxn,
    szn * cy, szn * syn * sxn + cz * cx, szn * syn * cx - cz * sxn,
    -syn, cy * sxn, cy * cx,
  ];
}

export function movePoints(pv: PointsValue, o: MoveOptions): PointsValue {
  const n = pv.count, src = pv.P, P = new Float32Array(n * 3);
  const sx = o.scale * o.scaleAxes[0], sy = o.scale * o.scaleAxes[1], sz = o.scale * o.scaleAxes[2];
  const m = turnMatrix(o.turn);
  let px = 0, py = 0, pz = 0;
  if (o.aroundMiddle && n > 0) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    px = (x0 + x1) / 2; py = (y0 + y1) / 2; pz = (z0 + z1) / 2;
  }
  for (let i = 0; i < n; i++) {
    const x = (src[i * 3] - px) * sx, y = (src[i * 3 + 1] - py) * sy, z = (src[i * 3 + 2] - pz) * sz;
    P[i * 3] = px + m[0] * x + m[1] * y + m[2] * z + o.move[0];
    P[i * 3 + 1] = py + m[3] * x + m[4] * y + m[5] * z + o.move[1];
    P[i * 3 + 2] = pz + m[6] * x + m[7] * y + m[8] * z + o.move[2];
  }
  const out = withPositions(pv, P);
  const N = pv.attrs.N;
  if (N && N.size === 3) {
    const d = new Float32Array(n * 3);
    const ix = Math.abs(sx) > 1e-9 ? 1 / sx : 0, iy = Math.abs(sy) > 1e-9 ? 1 / sy : 0, iz = Math.abs(sz) > 1e-9 ? 1 / sz : 0;
    for (let i = 0; i < n; i++) {
      const x = N.data[i * 3] * ix, y = N.data[i * 3 + 1] * iy, z = N.data[i * 3 + 2] * iz;
      const a = m[0] * x + m[1] * y + m[2] * z, b = m[3] * x + m[4] * y + m[5] * z, c = m[6] * x + m[7] * y + m[8] * z;
      const l = Math.hypot(a, b, c) || 1;
      d[i * 3] = a / l; d[i * 3 + 1] = b / l; d[i * 3 + 2] = c / l;
    }
    out.attrs = { ...pv.attrs, N: { size: 3, data: d } };
  }
  return out;
}
