/**
 * Riding a path (pure): where along the path something is at a moment of the loop, and how it is turned there. Shared by Follow Path and
 * Path Camera. Time arrives only as `phase` (0..1 over the loop), so a closed path with whole laps comes back exactly where it began.
 */
import type { PathValue, Vec3 } from '../types';
import { pathPointAt, pathTangentAt } from './path';
import { objectRotation, quatFromLook } from './motion-math';
import { fract } from './num';

export type OpenMode = 'bounce' | 'once';

/** The wrapped fraction of x (0..1). */
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How far along the path (0..1 by distance) at `phase`.
 *  - closed path: `laps` whole laps per loop from `start`; wraps, so the loop closes exactly.
 *  - open path, 'bounce': there and back `laps` times per loop (an eased turn-around at each end); closes exactly.
 *  - open path, 'once': from `start` to the end over the loop (it jumps back when the loop restarts).
 */
export function pathProgress(phase: number, o: { closed: boolean; laps: number; start: number; mode: OpenMode; runOn?: boolean }): number {
  const laps = Math.max(0, o.laps);
  if (o.closed) return fract(o.start + laps * phase);
  // `runOn`: laps counted per second also set how fast a one-way trip goes
  if (o.mode === 'once') return clamp01(o.start + (1 - o.start) * phase * (o.runOn ? laps : 1));
  const u = fract(laps * phase + o.start / 2); // 0..1 around one there-and-back
  const tri = u < 0.5 ? 2 * u : 2 - 2 * u;
  return tri * tri * (3 - 2 * tri); // eased ends
}

export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'gravity';

const EASES: Record<'in' | 'out' | 'inout', (u: number) => number> = {
  in: (u) => u * u,
  out: (u) => u * (2 - u),
  inout: (u) => u * u * (3 - 2 * u),
};

const GRAVITY_STEPS = 400;

/**
 * Time (0..1) to distance (0..1) over the stretch of `path` from `a` to `b` (fractions of its length; past 1 wraps on a closed path), rolled by
 * gravity: v² = v0² + 2 g drop, so it speeds up going down and slows going up. g drops out once the trip is fitted to its time; v0 is what it
 * takes to still get over the highest point, with a little to spare (15% of the height range). A flat stretch is run at an even speed.
 */
export function gravityCurve(path: PathValue, a: number, b: number): (u: number) => number {
  const ys = Array.from({ length: GRAVITY_STEPS + 1 }, (_, i) => pathPointAt(path, a + ((b - a) * i) / GRAVITY_STEPS)[1]);
  const top = Math.max(...ys);
  const range = top - Math.min(...ys);
  if (!(range > 1e-9)) return (u) => u;
  const times = [0];
  for (let i = 0; i < GRAVITY_STEPS; i++) times.push(times[i] + 1 / Math.sqrt(top + 0.15 * range - (ys[i] + ys[i + 1]) / 2));
  const total = times[GRAVITY_STEPS];
  return (u) => {
    const t = clamp01(u) * total;
    let lo = 0, hi = GRAVITY_STEPS;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    return (lo + clamp01((t - times[lo]) / (times[hi] - times[lo] || 1))) / GRAVITY_STEPS;
  };
}

/**
 * Where on the path (`t`) and how far it has come since the start of the loop (`travel`, in path lengths) at `phase`, with an ease.
 * `linear` is exactly `pathProgress`. `signed`: travel is the difference in place (negative on the way back), else every metre counts up
 * (a thing that turns to face where it goes keeps rolling forwards).
 */
export function pathRide(path: PathValue, phase: number, o: { closed: boolean; laps: number; start: number; mode: OpenMode; runOn?: boolean }, ease: Ease, signed: boolean): { t: number; travel: number } {
  const laps = Math.max(0, o.laps);
  const start = clamp01(o.start);
  if (o.closed) {
    const curve = ease === 'linear' ? null : ease === 'gravity' ? gravityCurve(path, o.start, o.start + 1) : EASES[ease];
    const x = laps * phase;
    const done = curve ? Math.floor(x) + curve(fract(x)) : x;
    return { t: curve ? fract(o.start + done) : pathProgress(phase, o), travel: done };
  }
  if (o.mode === 'once') {
    const curve = ease === 'linear' ? null : ease === 'gravity' ? gravityCurve(path, start, 1) : EASES[ease];
    const u = clamp01(phase * (o.runOn ? laps : 1));
    const t = curve ? clamp01(start + (1 - start) * curve(u)) : pathProgress(phase, o);
    return { t, travel: t - start };
  }
  // there and back: half trips, odd ones coming back. Linear (as always) eases both ends; gravity runs the way back as the way there in reverse
  const curve = ease === 'linear' ? EASES.inout : ease === 'gravity' ? gravityCurve(path, 0, 1) : EASES[ease];
  const at = (ph: number) => {
    const h = 2 * (laps * ph + o.start / 2);
    const k = Math.floor(h), w = h - k;
    const back = Math.abs(k % 2) === 1;
    const s = !back ? curve(w) : ease === 'gravity' ? curve(1 - w) : 1 - curve(w);
    return { s, total: k + (back ? 1 - s : s) };
  };
  const now = at(phase), from = at(0);
  return { t: ease === 'linear' ? pathProgress(phase, o) : now.s, travel: signed ? now.s - from.s : now.total - from.total };
}

/** +1 while moving towards the end of the path, -1 on the way back of a there-and-back trip (always +1 on a closed path or 'once'). */
export function pathDirection(phase: number, o: { closed: boolean; laps: number; start: number; mode: OpenMode }): 1 | -1 {
  if (o.closed || o.mode === 'once') return 1;
  return fract(Math.max(0, o.laps) * phase + o.start / 2) < 0.5 ? 1 : -1;
}

const wrapDeg = (d: number) => d - 360 * Math.round(d / 360);

/** Yaw (turn right about +y, 0 = facing +z) and pitch (up) in degrees of a direction. */
export function headingOf(dir: readonly number[]): { yaw: number; pitch: number } {
  const flat = Math.hypot(dir[0], dir[2]);
  const yaw = flat < 1e-6 ? 0 : (Math.atan2(dir[0], dir[2]) * 180) / Math.PI;
  const pitch = (Math.atan2(dir[1], flat) * 180) / Math.PI;
  return { yaw, pitch };
}

/** How sharply the path turns at `t`: degrees of yaw per scene unit travelled (positive = turning to the right). */
function turnRate(path: PathValue, t: number): number {
  const n = path.pts.length;
  if (n < 3 || path.length <= 0) return 0;
  const h = Math.max(2, Math.round(n / 40)) / n;
  const a = headingOf(pathTangentAt(path, path.closed ? t - h : Math.max(0, t - h))).yaw;
  const b = headingOf(pathTangentAt(path, path.closed ? t + h : Math.min(1, t + h))).yaw;
  const span = path.closed ? 2 * h : Math.min(1, t + h) - Math.max(0, t - h);
  return span > 0 ? wrapDeg(b - a) / (span * path.length) : 0;
}

export interface FollowPose {
  pos: Vec3;
  /** The 3D nodes' rotX / rotY / rotZ in degrees (Rz * Ry * Rx). */
  rot: Vec3;
}

/**
 * Position and rotation of something riding `path` at `t`. `face`: its front (+z) points where it is going (yaw and pitch from the
 * tangent). `bank` 0..1 leans it into turns (at 1 a circle of radius 2 leans about 30 degrees). `dir` -1 = travelling back along the path.
 */
export function poseOnPath(path: PathValue, t: number, face: boolean, bank = 0, dir: 1 | -1 = 1): FollowPose {
  const pos = pathPointAt(path, t);
  if (!face || path.length <= 0) return { pos, rot: [0, 0, 0] };
  const tan = pathTangentAt(path, t);
  const { yaw, pitch } = headingOf([tan[0] * dir, tan[1] * dir, tan[2] * dir]);
  const roll = bank > 0 ? Math.max(-60, Math.min(60, bank * 60 * ((dir * turnRate(path, t) * Math.PI) / 180))) : 0;
  if (Math.abs(pitch) < 1e-4 && roll === 0) return { pos, rot: [0, wrapDeg(yaw), 0] };
  return { pos, rot: objectRotation(quatFromLook(yaw, pitch, roll)) };
}
