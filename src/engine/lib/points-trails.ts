/**
 * Point Trails: every point leaves a trail of where it was over the last few frames. The node asks the points wired in for earlier moments
 * (like Frame Echo does for pictures), so a trail is the same however the project is played, scrubbed or exported, and it loops. This file
 * is the maths: from the points of several moments (newest first) it makes one cloud of trail points and the segments between them.
 * A point is followed by its `id` value (or its number when the points have none). A trail ends where the point was not yet there, was
 * not alive (size 0) or was born again (its `age` ran backwards). Pure CPU maths on typed arrays.
 */
import type { PointAttr, PointsValue } from '../types';
import { defaultPointSize } from './points';

/** Most frames a trail can reach back. */
export const MAX_TRAIL_FRAMES = 120;
/** Most points in the output (head points and trail points together); a longer trail on many points is cut shorter to fit. */
export const MAX_TRAIL_POINTS = 1_500_000;

/** How many earlier moments to look at for `count` points: the asked-for length, cut so the output stays within MAX_TRAIL_POINTS. */
export function trailSamples(count: number, length: number): number {
  const want = Math.max(0, Math.min(MAX_TRAIL_FRAMES, Math.floor(length)));
  const room = Math.floor(MAX_TRAIL_POINTS / Math.max(1, count)) - 1;
  return Math.max(0, Math.min(want, room));
}

export interface TrailOptions {
  /** Frames per second and frames between two samples: the speed `v` is worked out from them. */
  fps: number;
  step: number;
  /** How many samples were asked for in all (the oldest trail point has age 1). At least the number of frames given. */
  samples: number;
  /** Tail points get smaller (size). */
  fade: boolean;
}

export interface TrailResult {
  points: PointsValue;
  /** Segments between a trail point and the next older one: [newer, older, newer, older ...] (point numbers of `points`). */
  pairs: Int32Array;
  /** The point number (in the input) each segment belongs to, one per pair. */
  pairHead: Int32Array;
  /** How many head points (the first points of `points`, the input points as they are now). */
  heads: number;
  /** How many trail points were made (besides the heads). */
  tail: number;
}

const idsOf = (pv: PointsValue): Float32Array | null => (pv.attrs.id && pv.attrs.id.size === 1 && pv.attrs.id.data.length >= pv.count ? pv.attrs.id.data : null);
const sizeOf = (pv: PointsValue): Float32Array | null => (pv.attrs.size && pv.attrs.size.size === 1 && pv.attrs.size.data.length >= pv.count ? pv.attrs.size.data : null);
const ageOf = (pv: PointsValue): Float32Array | null => (pv.attrs.age && pv.attrs.age.size === 1 && pv.attrs.age.data.length >= pv.count ? pv.attrs.age.data : null);

/** For each point of `head`, the number of the same point in `other` (matched by id when both have one, else by number), -1 when it is not there. */
export function matchPoints(head: PointsValue, other: PointsValue): Int32Array {
  const n = head.count;
  const out = new Int32Array(n);
  const hi = idsOf(head), oi = idsOf(other);
  if (!hi || !oi) {
    for (let i = 0; i < n; i++) out[i] = i < other.count ? i : -1;
    return out;
  }
  // the usual case: the same points in the same places of the list
  if (other.count === n) {
    let same = true;
    for (let i = 0; i < n; i++) if (hi[i] !== oi[i]) { same = false; break; }
    if (same) { for (let i = 0; i < n; i++) out[i] = i; return out; }
  }
  let max = -1;
  let whole = true;
  for (let j = 0; j < other.count; j++) {
    const v = oi[j];
    if (!(v >= 0) || v !== Math.floor(v)) { whole = false; break; }
    if (v > max) max = v;
  }
  if (whole && max < 8 * other.count + 1024) {
    // ids are small whole numbers: a plain table is the fastest way
    const table = new Int32Array(max + 1).fill(-1);
    for (let j = other.count - 1; j >= 0; j--) table[oi[j]] = j;
    for (let i = 0; i < n; i++) {
      const v = hi[i];
      out[i] = v >= 0 && v <= max && v === Math.floor(v) ? table[v] : -1;
    }
    return out;
  }
  const map = new Map<number, number>();
  for (let j = other.count - 1; j >= 0; j--) map.set(oi[j], j);
  for (let i = 0; i < n; i++) out[i] = map.get(hi[i]) ?? -1;
  return out;
}

/**
 * The trails. `frames[0]` is the points now, `frames[k]` the points `k` samples ago (null = nothing there: the trail ends before it).
 * Output points: first the input points as they are now (same numbers, same values, plus `v`, `age` 0 and `id`), then the trail points,
 * oldest samples last. A trail point holds the values its point had then (position, colour, size ...), `age` = how far back (0 = now, 1 = the
 * oldest sample asked for) and `v` = its velocity (scene units per second).
 */
export function buildTrails(frames: readonly (PointsValue | null)[], o: TrailOptions): TrailResult {
  const head = frames[0]!;
  const n = head.count;
  const S = Math.max(1, o.samples);
  const rate = o.fps / Math.max(1, o.step);
  const names = Object.keys(head.attrs).filter((k) => k !== 'age' && k !== 'v' && k !== 'id');
  const cap = n * (frames.length);
  // output arrays at full room, cut to size at the end
  const P = new Float32Array(cap * 3);
  const A = new Float32Array(cap), V = new Float32Array(cap * 3), ID = new Float32Array(cap);
  const attrs = names.map((k) => {
    const a = head.attrs[k];
    return { name: k, size: a.size, head: a.data, data: new Float32Array(cap * a.size) };
  });
  const hid = idsOf(head);
  P.set(head.P.subarray(0, n * 3));
  for (const a of attrs) a.data.set(a.head.subarray(0, n * a.size));
  for (let i = 0; i < n; i++) ID[i] = hid ? hid[i] : i;
  const hs = sizeOf(head);
  const headAge = ageOf(head);
  // where each head point's trail has reached: the output number of its latest sample (-1 = the trail has ended), and that sample's age value
  const last = new Int32Array(n);
  const lastAge: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const alive = !hs || hs[i] > 0;
    last[i] = alive ? i : -1;
    if (headAge) lastAge[i] = headAge[i];
  }
  let total = n;
  const pairs: number[] = [];
  const pairHead: number[] = [];
  for (let s = 1; s < frames.length; s++) {
    const F = frames[s];
    if (!F || F.count === 0) break;
    const m = matchPoints(head, F);
    const fs = sizeOf(F), fa = ageOf(F);
    const age = Math.min(1, s / S);
    let any = false;
    for (let i = 0; i < n; i++) {
      if (last[i] < 0) continue;
      const j = m[i];
      if (j < 0 || (fs && !(fs[j] > 0))) { last[i] = -1; continue; }
      const x = F.P[j * 3], y = F.P[j * 3 + 1], z = F.P[j * 3 + 2];
      if (!isFinite(x + y + z)) { last[i] = -1; continue; }
      // a point whose age ran backwards was born again: that is a new point, not the same one
      if (fa && lastAge[i] !== null && fa[j] > (lastAge[i] as number) + 1e-6) { last[i] = -1; continue; }
      any = true;
      const out = total++;
      P[out * 3] = x; P[out * 3 + 1] = y; P[out * 3 + 2] = z;
      A[out] = age;
      ID[out] = ID[i];
      for (const a of attrs) {
        const src = F.attrs[a.name];
        const same = src && src.size === a.size && src.data.length >= F.count * a.size;
        for (let c = 0; c < a.size; c++) a.data[out * a.size + c] = same ? src.data[j * a.size + c] : a.head[i * a.size + c];
      }
      // the speed of the newer sample, from the step to this older one
      const nw = last[i];
      const vx = (P[nw * 3] - x) * rate, vy = (P[nw * 3 + 1] - y) * rate, vz = (P[nw * 3 + 2] - z) * rate;
      V[nw * 3] = vx; V[nw * 3 + 1] = vy; V[nw * 3 + 2] = vz;
      V[out * 3] = vx; V[out * 3 + 1] = vy; V[out * 3 + 2] = vz;
      pairs.push(nw, out);
      pairHead.push(i);
      last[i] = out;
      if (fa) lastAge[i] = fa[j];
    }
    if (!any) break;
  }
  const tail = total - n;
  const outAttrs: Record<string, PointAttr> = {};
  for (const a of attrs) outAttrs[a.name] = { size: a.size, data: a.data.slice(0, total * a.size) };
  const id = ID.slice(0, total);
  outAttrs.id = { size: 1, data: id };
  outAttrs.age = { size: 1, data: A.slice(0, total) };
  outAttrs.v = { size: 3, data: V.slice(0, total * 3) };
  const points: PointsValue = { kind: 'points', count: total, P: P.slice(0, total * 3), attrs: outAttrs };
  if (o.fade && tail > 0) {
    // the tail gets smaller toward the oldest sample: size x (1 - 0.8 x age)
    const size = new Float32Array(total);
    const base = outAttrs.size && outAttrs.size.size === 1 ? outAttrs.size.data : null;
    const dflt = defaultPointSize(head);
    const ages = outAttrs.age.data;
    for (let i = 0; i < total; i++) size[i] = (base ? base[i] : dflt) * (1 - 0.8 * ages[i]);
    outAttrs.size = { size: 1, data: size };
  }
  return { points, pairs: Int32Array.from(pairs), pairHead: Int32Array.from(pairHead), heads: n, tail };
}

/**
 * Keeps at most `max` segments by dropping whole trails (every k-th head point), so the trails that stay are complete.
 * Returns the pairs unchanged when there are few enough.
 */
export function thinTrails(t: TrailResult, max: number): Int32Array {
  const total = t.pairs.length / 2;
  if (total <= max) return t.pairs;
  const k = Math.ceil(total / max);
  const out: number[] = [];
  for (let q = 0; q < total; q++) if (t.pairHead[q] % k === 0) out.push(t.pairs[q * 2], t.pairs[q * 2 + 1]);
  return Int32Array.from(out);
}
