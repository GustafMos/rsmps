/**
 * Riding a path (pure): where along the path something is at a moment of the loop, and how it is turned there. Shared by Follow Path and
 * Path Camera. Time arrives only as `phase` (0..1 over the loop), so a closed path with whole laps comes back exactly where it began.
 */
import type { PathValue, Vec3 } from '../types';
import { pathPointAt, pathTangentAt } from './path';
import { objectRotation, quatFromLook, quatFromMat } from './motion-math';
import { fract } from './num';
import { rotationZYX } from './gen-common';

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
export function gravityCurve(path: PathValue, a: number, b: number, friction = 0): (u: number) => number {
  let mine = curves.get(path);
  if (!mine) curves.set(path, (mine = new Map()));
  const key = `${a}|${b}|${friction}`;
  let curve = mine.get(key);
  if (!curve) mine.set(key, (curve = makeGravityCurve(path, a, b, friction)));
  return curve;
}

const curves = new WeakMap<PathValue, Map<string, (u: number) => number>>();

function makeGravityCurve(path: PathValue, a: number, b: number, friction: number): (u: number) => number {
  const ys = Array.from({ length: GRAVITY_STEPS + 1 }, (_, i) => pathPointAt(path, a + ((b - a) * i) / GRAVITY_STEPS)[1]);
  const top = Math.max(...ys);
  const range = top - Math.min(...ys);
  if (!(range > 1e-9)) return (u) => u;
  const times = [0];
  // `friction` takes speed away the further it has come (never all of it)
  const f = Math.min(0.95, Math.max(0, friction));
  for (let i = 0; i < GRAVITY_STEPS; i++) times.push(times[i] + 1 / Math.sqrt((top + 0.15 * range - (ys[i] + ys[i + 1]) / 2) * (1 - (f * (i + 0.5)) / GRAVITY_STEPS)));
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
export function pathRide(path: PathValue, phase: number, o: { closed: boolean; laps: number; start: number; mode: OpenMode; runOn?: boolean }, ease: Ease, signed: boolean, friction = 0): { t: number; travel: number } {
  const laps = Math.max(0, o.laps);
  const start = clamp01(o.start);
  if (o.closed) {
    const curve = ease === 'linear' ? null : ease === 'gravity' ? gravityCurve(path, o.start, o.start + 1) : EASES[ease];
    const x = laps * phase;
    const done = curve ? Math.floor(x) + curve(fract(x)) : x;
    return { t: curve ? fract(o.start + done) : pathProgress(phase, o), travel: done };
  }
  if (o.mode === 'once') {
    const curve = ease === 'linear' ? null : ease === 'gravity' ? gravityCurve(path, start, 1, friction) : EASES[ease];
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
 * With `wheelRadius` the path is the ground the wheels touch: each axle stands that far from it, straight out of the surface.
 */
export function poseOnPath(path: PathValue, t: number, face: boolean, bank = 0, dir: 1 | -1 = 1, up: 'world' | 'path' = 'world', wheelbase = 0, wheelRadius = 0): FollowPose {
  let pos = pathPointAt(path, t);
  if (!face || path.length <= 0) return { pos, rot: [0, 0, 0] };
  let tan = pathTangentAt(path, t);
  let axles: Axles | null = null;
  if (wheelbase > 0 && wheelRadius > 0) {
    axles = axlesOnSurface(path, t, up, wheelbase, wheelRadius);
    tan = axles.forward;
  } else if (wheelbase > 0) {
    // two axles, each on the path: the body sits midway between them and aims from one to the other
    const half = wheelbase / 2 / path.length;
    const a = axleAt(path, t - half);
    const b = axleAt(path, t + half);
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    if (Math.hypot(d[0], d[1], d[2]) > 1e-9) {
      pos = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      tan = unit(d);
    }
  }
  const { yaw, pitch } = headingOf([tan[0] * dir, tan[1] * dir, tan[2] * dir]);
  const roll = bank > 0 ? Math.max(-60, Math.min(60, bank * 60 * ((dir * turnRate(path, t) * Math.PI) / 180))) : 0;
  if (axles) {
    // the body hangs under its axles by the wheel's radius, along its own up
    const quat = quatAlong(scaled(tan, dir), axles.up, roll);
    const rot = objectRotation(quat);
    const R = rotationZYX(rot[0], rot[1], rot[2]);
    return { pos: [axles.mid[0] - R[1] * wheelRadius, axles.mid[1] - R[4] * wheelRadius, axles.mid[2] - R[7] * wheelRadius], rot };
  }
  if (up === 'path') return { pos, rot: objectRotation(quatAlong(scaled(tan, dir), upOnPath(path, t), roll)) };
  if (Math.abs(pitch) < 1e-4 && roll === 0) return { pos, rot: [0, wrapDeg(yaw), 0] };
  return { pos, rot: objectRotation(quatFromLook(yaw, pitch, roll)) };
}

interface Axles {
  mid: Vec3;
  forward: Vec3;
  up: Vec3;
}

/** The ground's outward direction at `t`: the path's own up, or upright taken square to the way it goes. */
function normalAt(path: PathValue, t: number, up: 'world' | 'path'): Vec3 {
  const at = path.closed ? fract(t) : clamp01(t);
  if (up === 'path') return upOnPath(path, at);
  return across([0, 1, 0], unit(pathTangentAt(path, at))) ?? upOnPath(path, at);
}

/**
 * Two axles `wheelRadius` out from the path, `wheelbase` apart in a straight line (on a concave curve the points they touch are
 * further apart than that, on a hump closer: the spacing along the path is searched).
 */
function axlesOnSurface(path: PathValue, t: number, up: 'world' | 'path', wheelbase: number, wheelRadius: number): Axles {
  const axle = (s: number): { at: Vec3; n: Vec3 } => {
    const p = axleAt(path, s);
    const n = normalAt(path, s, up);
    return { at: [p[0] + n[0] * wheelRadius, p[1] + n[1] * wheelRadius, p[2] + n[2] * wheelRadius], n };
  };
  let half = wheelbase / 2 / path.length;
  let a = axle(t - half);
  let b = axle(t + half);
  for (let i = 0; i < 6; i++) {
    const apart = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]);
    if (!(apart > 1e-9) || Math.abs(apart - wheelbase) < wheelbase * 1e-4) break;
    half *= Math.min(1.5, Math.max(0.67, wheelbase / apart));
    a = axle(t - half);
    b = axle(t + half);
  }
  const forward = unit([b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]]);
  return {
    mid: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2, (a.at[2] + b.at[2]) / 2],
    forward,
    up: across([a.n[0] + b.n[0], a.n[1] + b.n[1], a.n[2] + b.n[2]], forward) ?? [0, 1, 0],
  };
}

/** The path at `t`, carried straight on past an open path's ends (an axle hanging over the start). */
function axleAt(path: PathValue, t: number): Vec3 {
  const at = pathPointAt(path, path.closed ? fract(t) : clamp01(t));
  if (path.closed || (t >= 0 && t <= 1)) return at;
  const d = pathTangentAt(path, t < 0 ? 0 : 1);
  const over = (t < 0 ? t : t - 1) * path.length;
  return [at[0] + d[0] * over, at[1] + d[1] * over, at[2] + d[2] * over];
}

const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scaled = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => scaled(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
/** `v` with its part along the unit vector `t` taken out, unit length (null when nothing is left). */
function across(v: Vec3, t: Vec3): Vec3 | null {
  const d = dot3(v, t);
  const r: Vec3 = [v[0] - t[0] * d, v[1] - t[1] * d, v[2] - t[2] * d];
  return Math.hypot(r[0], r[1], r[2]) > 1e-6 ? unit(r) : null;
}
/** `v` turned about the unit axis `k` by `a` radians. */
function turned(v: Vec3, k: Vec3, a: number): Vec3 {
  const c = Math.cos(a), s = Math.sin(a), x = cross(k, v), d = dot3(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}

const frames = new WeakMap<PathValue, { tangents: Vec3[]; ups: Vec3[] }>();

/**
 * Parallel transport along the path: the up of the start is carried along, turning only as much as the path bends, so it never flips at a
 * vertical and stays on the inner side of a ramp. The start takes the world's up; where the path starts steep (a quarter pipe) it takes the
 * side the path bends towards. On a closed path what is left over after one lap is spread along it, so the lap joins up.
 */
function transportFrames(path: PathValue): { tangents: Vec3[]; ups: Vec3[] } {
  let f = frames.get(path);
  if (f) return f;
  const n = path.pts.length;
  const steps = path.closed ? n : n - 1;
  const tangents = Array.from({ length: steps + 1 }, (_, i) => unit(pathTangentAt(path, i / steps)));
  const t0 = tangents[0];
  let first = Math.abs(t0[1]) < 0.87 ? across([0, 1, 0], t0) : null;
  for (let i = 1; !first && i <= steps; i++) if (Math.hypot(tangents[i][0] - t0[0], tangents[i][1] - t0[1], tangents[i][2] - t0[2]) > 0.05) first = across(tangents[i], t0);
  const ups: Vec3[] = [first ?? across([0, 1, 0], t0) ?? across([0, 0, 1], t0)!];
  for (let i = 1; i <= steps; i++) {
    const a = tangents[i - 1], b = tangents[i];
    const axis = cross(a, b);
    const s = Math.hypot(axis[0], axis[1], axis[2]);
    const u = s > 1e-9 ? turned(ups[i - 1], scaled(axis, 1 / s), Math.atan2(s, dot3(a, b))) : ups[i - 1];
    ups.push(across(u, b) ?? ups[i - 1]);
  }
  if (path.closed) {
    const end = ups[steps];
    const off = Math.atan2(dot3(cross(end, ups[0]), tangents[0]), dot3(end, ups[0]));
    for (let i = 1; i <= steps; i++) ups[i] = turned(ups[i], tangents[i], (off * i) / steps);
  }
  frames.set(path, (f = { tangents, ups }));
  return f;
}

/** The transported up at `t` (0..1 by distance). */
export function upOnPath(path: PathValue, t: number): Vec3 {
  const { ups } = transportFrames(path);
  const steps = ups.length - 1;
  const x = (path.closed ? fract(t) : clamp01(t)) * steps;
  const i = Math.min(steps - 1, Math.floor(x));
  const s = x - i;
  return unit([ups[i][0] + (ups[i + 1][0] - ups[i][0]) * s, ups[i][1] + (ups[i + 1][1] - ups[i][1]) * s, ups[i][2] + (ups[i + 1][2] - ups[i][2]) * s]);
}

/** The orientation that takes +z to `forward` and +y as near `up` as it can; `roll` tilts it like `quatFromLook`'s. */
function quatAlong(forward: Vec3, up: Vec3, roll: number) {
  const f = unit(forward);
  let u = across(up, f) ?? across([0, 1, 0], f) ?? [1, 0, 0];
  if (roll) u = turned(u, f, (-roll * Math.PI) / 180);
  const r = cross(u, f);
  return quatFromMat([r[0], u[0], f[0], r[1], u[1], f[1], r[2], u[2], f[2]]);
}
