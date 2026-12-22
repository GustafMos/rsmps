/**
 * Follow Path's ride at any moment (pure, so the same frame is the same picture in any order, and make_scene can ask it on the CPU):
 * where along the path (by the Ease, or by real gravity and seconds), the extra moves added on top, and the body on springs. The springs
 * are worked out from the path itself (the ride a moment ago, weighed by a damped spring's answer), never from the frame before.
 */
import type { PathValue, TimeInfo, Vec3 } from '../types';
import { pathPointAt } from './path';
import { pathDirection, pathRide, poseOnPath, type Ease, type FollowPose, type OpenMode } from './path-follow';
import { objectRotation, quatFromMat } from './motion-math';
import { rotationZYX } from './gen-common';
import { fract } from './num';
import { isPerSecond, rateClock } from './rate-clock';

export const GRAVITY = 9.81;

export interface RideParams {
  laps: number;
  lapsRate?: string;
  mode: string;
  start: number;
  arrive: boolean;
  ease: string;
  friction: number;
  face: boolean;
  up: string;
  wheelbase: number;
  wheelRadius: number;
  bank: number;
  timing: string;
  speed: number;
  perMetre: number;
  push: number;
  wait: number;
  stopAt: number;
  /** With Stop by: the last part of the trip (0..1) it slows down over. */
  coast?: number;
  suspension: number;
  poses: string;
}

export const RIDE_DEFAULTS: RideParams = { laps: 1, mode: 'bounce', start: 0, arrive: true, ease: 'linear', friction: 0, face: true, up: 'world', wheelbase: 0, wheelRadius: 0, bank: 0, timing: 'fit', speed: 1, perMetre: 1, push: 0, wait: 0, stopAt: 0, coast: 0.35, suspension: 0.5, poses: '' };

export type RideTime = Pick<TimeInfo, 'phase' | 'seconds' | 'loopSeconds' | 'loop' | 'loopFrames'>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Real gravity can run it: a one-way trip or a closed loop (there and back keeps its own clock). */
export const runsReal = (path: PathValue, p: Pick<RideParams, 'timing' | 'ease' | 'mode'>): boolean => p.timing === 'real' && p.ease === 'gravity' && (path.closed || p.mode === 'once');

export interface RealRun {
  /** Seconds (at real speed) from the start to the end of the path, or once round a closed one. */
  seconds: number;
  /** How far it has come (in path lengths) after this many seconds. */
  at(t: number): number;
}

const STEPS = 400;
const runs = new WeakMap<PathValue, Map<string, RealRun>>();

/** Rolling from `start` under real gravity: v² = push² + 2 g drop, minus friction by the way come. Out of speed on a climb it stops there. */
export function realRun(path: PathValue, p: Pick<RideParams, 'start' | 'push' | 'perMetre' | 'friction'>): RealRun {
  const key = `${p.start}|${p.push}|${p.perMetre}|${p.friction}`;
  let here = runs.get(path);
  if (!here) runs.set(path, (here = new Map()));
  let run = here.get(key);
  if (run) return run;
  const from = clamp(p.start, 0, 1);
  const span = path.closed ? 1 : 1 - from;
  const g = GRAVITY * Math.max(1e-6, p.perMetre);
  const push = p.push > 0 ? p.push : 0.3 * p.perMetre;
  const y = (i: number) => pathPointAt(path, path.closed ? fract(from + (span * i) / STEPS) : from + (span * i) / STEPS)[1];
  const y0 = y(0);
  const f = path.closed ? 0 : clamp(p.friction, 0, 0.95);
  const ds = (span * path.length) / STEPS;
  const times = [0];
  let v = push;
  for (let i = 1; i <= STEPS && ds > 0; i++) {
    const next = Math.sqrt(Math.max(0, (push * push + 2 * g * (y0 - y(i))) * (1 - (f * i) / STEPS)));
    if (next <= push * 0.05) break;
    times.push(times[i - 1] + (2 * ds) / (v + next));
    v = next;
  }
  const n = times.length - 1;
  const total = times[n] || 0;
  const reached = (n / STEPS) * span;
  run = {
    seconds: total,
    at(t) {
      if (!(total > 0)) return 0;
      const laps = path.closed && n === STEPS ? Math.floor(t / total) : 0;
      const u = clamp(t - laps * total, 0, total);
      let lo = 0, hi = n;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (times[mid] <= u) lo = mid;
        else hi = mid;
      }
      return laps * span + (n === STEPS && u >= total ? reached : ((lo + clamp((u - times[lo]) / (times[hi] - times[lo] || 1), 0, 1)) / STEPS) * span);
    },
  };
  here.set(key, run);
  return run;
}

/** Slows to a stand: time runs normally until `end - coast`, then ever slower, and stops at `end` (having come as far as end - coast / 2). */
export function coasting(t: number, end: number, coast: number): number {
  if (!(coast > 0) || t <= end - coast) return t;
  const x = Math.min(t, end) - (end - coast);
  return end - coast + x - (x * x) / (2 * coast);
}

export interface RideAt {
  t: number;
  travel: number;
  dir: 1 | -1;
}

/** Where on the path at this moment. */
export function rideAt(path: PathValue, p: RideParams, time: RideTime): RideAt {
  const o = { closed: path.closed, laps: 0, start: p.start, mode: p.mode as OpenMode, runOn: isPerSecond(p, 'laps') };
  if (runsReal(path, p)) {
    const run = realRun(path, p);
    const speed = Math.max(0, p.speed);
    let tau = Math.max(0, time.seconds - p.wait) * speed;
    if (p.stopAt > 0) {
      const end = Math.max(0, p.stopAt - p.wait) * speed;
      const coast = 0.35 * (path.closed ? end : Math.min(end, run.seconds));
      tau = coasting(tau, path.closed ? end : Math.min(end, run.seconds + coast / 2), coast);
    }
    const travel = run.at(tau);
    return { t: path.closed ? fract(p.start + travel) : clamp(p.start + travel, 0, 1), travel, dir: 1 };
  }
  const c = rateClock(time, p, 'laps');
  o.laps = c.cycles;
  let phase = c.phase;
  if (p.wait > 0 || p.stopAt > 0) {
    // waits, goes, and coasts to a stop: the whole trip fits between the two
    const span = Math.max(1e-3, (p.stopAt > 0 ? p.stopAt : time.loopSeconds) - p.wait);
    const u = clamp((time.seconds - p.wait) / span, 0, 1);
    const coast = p.coast ?? 0.35;
    phase = p.stopAt > 0 ? coasting(u, 1, coast) / (1 - coast / 2) : u;
    if (p.mode === 'once' && !path.closed) phase = Math.min(1, phase);
  } else if (p.arrive && p.mode === 'once' && !path.closed && !isPerSecond(p, 'laps')) {
    // Once, per loop: the last frame (not the frame after it) is the end
    const frames = time.loopFrames;
    if (frames > 1) phase = Math.min(1, (phase * frames) / (frames - 1));
  }
  const { t, travel } = pathRide(path, phase, o, p.ease as Ease, !p.face, p.friction);
  return { t, travel, dir: pathDirection(phase, o) };
}

const poseOf = (path: PathValue, p: RideParams, at: RideAt): FollowPose => poseOnPath(path, at.t, p.face, p.bank, at.dir, p.up as 'world' | 'path', p.wheelbase, p.wheelRadius);

// ---- extra moves ------------------------------------------------------------------------------------------------------------

export interface Extra {
  pitch: number;
  roll: number;
  yaw: number;
  lift: number;
}
const EXTRA_KEYS = ['pitch', 'roll', 'yaw', 'lift'] as const;
export interface MoveKey extends Extra {
  at: number;
  seconds: boolean;
}

/** One key per line (or ";"): when, pitch (nose up), roll, yaw, lift. "when" is a fraction of the loop (0..1) or seconds ("1.5s"). */
export function parseMoves(text: string): MoveKey[] | string {
  const out: MoveKey[] = [];
  for (const line of String(text ?? '').split(/[\n;]/).map((l) => l.trim()).filter(Boolean)) {
    const words = line.split(/[\s,:]+/);
    const seconds = /s$/.test(words[0]);
    const nums = [seconds ? words[0].slice(0, -1) : words[0], ...words.slice(1)].map(Number);
    if (nums.length < 2 || nums.length > 5 || nums.some((v) => !Number.isFinite(v))) return `"${line}" should read: when pitch roll yaw lift, like 0.5 20 0 0 0`;
    out.push({ at: nums[0], seconds, pitch: nums[1] ?? 0, roll: nums[2] ?? 0, yaw: nums[3] ?? 0, lift: nums[4] ?? 0 });
  }
  return out;
}

/** The extra moves at this moment: a smooth curve through the keys that never swings past one; before the first and after the last it holds. */
export function movesAt(text: string, seconds: number, loopSeconds: number): Extra | null {
  const keys = parseMoves(text);
  if (typeof keys === 'string' || !keys.length) return null;
  const k = keys.map((m) => ({ ...m, at: m.seconds ? m.at : m.at * loopSeconds })).sort((a, b) => a.at - b.at);
  let i = 0;
  while (i < k.length - 1 && k[i + 1].at <= seconds) i++;
  const a = k[i];
  const b = k[Math.min(i + 1, k.length - 1)];
  const h = b.at - a.at;
  const u = h > 1e-9 ? clamp((seconds - a.at) / h, 0, 1) : 0;
  const out = { pitch: 0, roll: 0, yaw: 0, lift: 0 };
  const slope = (j: number, key: (typeof EXTRA_KEYS)[number]) => {
    if (j <= 0 || j >= k.length - 1) return 0;
    const before = (k[j][key] - k[j - 1][key]) / Math.max(1e-9, k[j].at - k[j - 1].at);
    const after = (k[j + 1][key] - k[j][key]) / Math.max(1e-9, k[j + 1].at - k[j].at);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  for (const key of EXTRA_KEYS) {
    const u2 = u * u, u3 = u2 * u;
    out[key] = a[key] * (2 * u3 - 3 * u2 + 1) + slope(i, key) * h * (u3 - 2 * u2 + u) + b[key] * (3 * u2 - 2 * u3) + slope(Math.min(i + 1, k.length - 1), key) * h * (u3 - u2);
  }
  return out;
}

const mulRows = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => Array.from({ length: 9 }, (_, i) => a[i - (i % 3)] * b[i % 3] + a[i - (i % 3) + 1] * b[(i % 3) + 3] + a[i - (i % 3) + 2] * b[(i % 3) + 6]);

/** The pose with a turn about its own axes (nose up, roll, yaw) and a lift along its own up added. */
function tilted(pose: FollowPose, e: Extra): FollowPose {
  if (!e.pitch && !e.roll && !e.yaw && !e.lift) return pose;
  const base = rotationZYX(pose.rot[0], pose.rot[1], pose.rot[2]);
  const up: Vec3 = [base[1], base[4], base[7]];
  const R = mulRows(mulRows(mulRows(base, rotationZYX(0, e.yaw, 0)), rotationZYX(-e.pitch, 0, 0)), rotationZYX(0, 0, e.roll));
  return { pos: [pose.pos[0] + up[0] * e.lift, pose.pos[1] + up[1] * e.lift, pose.pos[2] + up[2] * e.lift], rot: objectRotation(quatFromMat(R)) };
}

/** The ride with its extra moves (what the wheels do). */
export function ridePoseAt(path: PathValue, p: RideParams, time: RideTime): FollowPose & RideAt {
  const at = rideAt(path, p, time);
  let pose = poseOf(path, p, at);
  const e = p.poses ? movesAt(p.poses, time.seconds, time.loopSeconds) : null;
  // nose up or down on two axles: the lower axle stays on the ground (a manual); with wheels it turns about that axle
  if (e) {
    const a = (e.pitch * Math.PI) / 180;
    pose = tilted(pose, { ...e, lift: e.lift + (Math.abs(Math.sin(a)) * p.wheelbase) / 2 + (p.wheelbase > 0 ? (1 - Math.cos(a)) * p.wheelRadius : 0) });
  }
  return { ...pose, ...at };
}

// ---- the body on springs ------------------------------------------------------------------------------------------------------

const SPRING = { hz: 2.8, damping: 0.3, window: 0.7, step: 1 / 60 };

/** Smooth random hills along the way, -1..1. */
function bumps(x: number): number {
  const i = Math.floor(x), f = x - i;
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + 31.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
}

/**
 * The body: the plain ride, dipping, pitching and leaning as a damped spring answers the speed-ups, bends and slopes of the last moment,
 * with small bumps from the ground.
 */
export function bodyPoseAt(path: PathValue, p: RideParams, time: RideTime): FollowPose {
  const wheels = ridePoseAt(path, p, time);
  const s = clamp(p.suspension, 0, 1);
  if (!s || path.length <= 0) return wheels;
  // the springs live in the ride's own seconds: in slow motion they are slow too
  const rate = runsReal(path, p) ? Math.max(0.01, p.speed) : 1;
  const unit = Math.max(1e-6, p.perMetre);
  const g = GRAVITY * unit;
  const h = SPRING.step;
  const now = time.seconds * rate;
  const last = Math.floor(now / h);
  const count = Math.ceil(SPRING.window / h);
  const seen = new Map<number, { pos: Vec3; rot: Vec3 }>();
  const at = (j: number) => {
    let v = seen.get(j);
    if (!v) {
      const seconds = Math.max(0, (j * h) / rate);
      const t = { ...time, seconds, phase: seconds / Math.max(1e-9, time.loopSeconds) };
      v = poseOf(path, p, rideAt(path, p, t));
      seen.set(j, v);
    }
    return v;
  };
  const w = 2 * Math.PI * SPRING.hz;
  const wd = w * Math.sqrt(1 - SPRING.damping ** 2);
  let sum = 0, long = 0, side = 0, upward = 0, pitch = 0;
  const nose = (rot: Vec3) => (Math.asin(clamp(rotationZYX(rot[0], rot[1], rot[2])[5], -1, 1)) * 180) / Math.PI;
  for (let k = 0; k <= count; k++) {
    const j = last - k;
    const age = now - j * h;
    const k0 = Math.exp(-SPRING.damping * w * age) * Math.sin(wd * age) * clamp((SPRING.window - age) / (SPRING.window * 0.3), 0, 1);
    const [a, b, c] = [at(j - 3), at(j), at(j + 3)];
    // no speed before the clip begins
    const acc = [0, 1, 2].map((i) => (j - 3 < 0 ? 0 : (c.pos[i] - 2 * b.pos[i] + a.pos[i]) / (9 * h * h)));
    const R = rotationZYX(b.rot[0], b.rot[1], b.rot[2]);
    sum += k0;
    long += k0 * (acc[0] * R[2] + acc[1] * R[5] + acc[2] * R[8]);
    side += k0 * (acc[0] * R[0] + acc[1] * R[3] + acc[2] * R[6]);
    upward += k0 * acc[1];
    pitch += k0 * nose(b.rot);
  }
  if (!(Math.abs(sum) > 1e-9)) return wheels;
  const plain = poseOf(path, p, rideAt(path, p, time));
  const L = p.wheelbase > 0 ? p.wheelbase : 0.2 * unit;
  const speed = Math.hypot(...[0, 1, 2].map((i) => at(last).pos[i] - at(last - 1).pos[i])) / h;
  const extra: Extra = {
    pitch: s * clamp((long / sum / g) * 12 + (pitch / sum - nose(plain.rot)) * 0.45, -14, 14),
    roll: s * clamp((side / sum / g) * 16, -12, 12),
    yaw: 0,
    lift: s * L * (-0.07 * clamp(upward / sum / g, -1.5, 1.5) + 0.012 * bumps((wheels.travel * path.length) / (L * 0.3)) * Math.min(1, speed / (0.5 * unit))),
  };
  return tilted(wheels, extra);
}
