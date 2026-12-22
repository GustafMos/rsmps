/**
 * Movement inside a cathode-ray tube, shared by CRT Display and CRT Basic: a refresh roll, flicker, unsteady lines and signal grain.
 * Every strength is `motion * its own setting`. Everything repeats over the loop. Gains are meant for linear light.
 * Callers add the shader code only when motion > 0, so a still tube draws exactly as without it.
 *
 * Glitches (tear, flagging, vertical hold, color slip, dropouts) come from their own settings and from Line jitter above 0.6.
 * They are short events in slots of about half a second, each exactly 0 at both slot edges (flagging also has a small constant part),
 * so the loop has no jump. Vertical hold rolls whole turns in slots of about 3 seconds instead. Callers keep `TUBE_GLITCH_WGSL` in the shader of every
 * moving tube and pass `NO_GLITCH` while there is none: moving a slider past the point where glitches start must not compile a new shader.
 */
import type { TimeInfo } from '../types';
import { loopFrame } from './fx-util';
import { isPerSecond, rateClock, rateTurns } from './rate-clock';

export interface TubeMotionSettings {
  motion: number;
  roll: number;
  flicker: number;
  jitter: number;
  grain: number;
  rollCycles: number;
  /** Own glitch strengths, 0..1. Line jitter above 0.6 adds to tear, flagging and hold, and to color slip and dropouts when those are given. */
  tear?: number;
  flagging?: number;
  hold?: number;
  colorSlip?: number;
  dropout?: number;
}

/** Glitch strengths of this moment (all 0..1, the signed ones -1..1 before their scale). */
export interface TubeGlitch {
  tear: number;
  tearSeed: number;
  flagging: number;
  /** How far the picture has rolled up, in turns: 0 to 1 is one whole roll (picture and blanking bar). May go a little below 0 while it locks. */
  holdShift: number;
  /** 0..1, how loose the sync is: the top of the picture bends along while it rolls. */
  holdLoose: number;
  /** Signed. */
  colorSlip: number;
  dropout: number;
  dropSeed: number;
}

export interface TubeMotion {
  /** Null when no glitch can happen with these settings. */
  glitch: TubeGlitch | null;
  /** Looping frame index, for per-frame randomness. */
  frame: number;
  /** Turns of the slow sideways sway of the lines. */
  turns: number;
  /** Position of the rolling head, 0 (top) to 1. */
  head: number;
  roll: number;
  jitter: number;
  grain: number;
  /** Strength of the line shimmer (part of flicker). */
  flicker: number;
  /** Whole-screen flicker gain, within 1 +/- 0.08. */
  gain: number;
}

/** The values of a moving tube without glitches. */
export const NO_GLITCH: TubeGlitch = { tear: 0, tearSeed: 0, flagging: 0, holdShift: 0, holdLoose: 0, colorSlip: 0, dropout: 0, dropSeed: 0 };

const fract = (v: number) => v - Math.floor(v);

/** Integer hash to 0..1. */
function hash(slot: number, kind: number, salt: number): number {
  let h = Math.imul(slot + 1, 0x27d4eb2d) ^ Math.imul(kind + 1, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Most of a second for the oscillator to settle once it has caught the sync again. */
const LOCK_SECONDS = 0.6;

/**
 * Vertical hold as a set really loses it. The field oscillator runs a little slow, so the picture rolls UP and round, always the same way,
 * with the blanking bar between two pictures. It creeps away, speeds up, drifts unevenly, slows down near the sync, catches it and swings
 * once or twice past it. It never comes back the way it went: the roll ends after a whole number of turns, which is the picture in its place.
 * `sec` = seconds since it let go, `run` = seconds of rolling, `rolls` = whole turns.
 */
function verticalRoll(sec: number, run: number, rolls: number, seed: number): { shift: number; loose: number } {
  if (sec <= 0) return { shift: 0, loose: 0 };
  const catchSpeed = 0.55; // turns per second when the sync catches it
  if (sec < run) {
    const u = sec / run;
    const end = Math.min(1.5, (catchSpeed * run) / rolls);
    const eased = u * u * (3 - 2 * u) + end * (u * u * u - u * u);
    const drift = 0.035 * Math.sin(2 * Math.PI * (2 * u + seed)) * (4 * u * (1 - u)) ** 2;
    return { shift: rolls * Math.max(0, eased + drift / rolls), loose: smoothstep(0, 0.15, u) };
  }
  const s = sec - run;
  const fade = Math.max(0, 1 - s / LOCK_SECONDS);
  const swing = 2 * Math.PI * 2.4;
  return { shift: (catchSpeed / swing) * Math.sin(swing * s) * Math.exp(-6 * s) * fade, loose: fade ** 2 };
}

/** Vertical hold has its own, longer slots (about 3 s): a roll needs time. Each slot starts and ends with the picture locked in its place. */
function tubeHoldRoll(time: TimeInfo, own: number, amount: number, perSecond: boolean): { shift: number; loose: number } {
  if (!(amount > 0)) return { shift: 0, loose: 0 };
  const slots = perSecond ? 0 : Math.max(1, Math.round(time.loopSeconds / 3));
  const pos = perSecond ? time.seconds / 3 : time.phase * slots;
  const slot = perSecond ? Math.floor(pos) : Math.floor(pos) % slots;
  const seconds = perSecond ? 3 : time.loopSeconds / slots;
  // its own slider, or Line jitter close to 1, always gives at least one roll per loop
  const sure = (own > 0 || amount > 0.2) && !perSecond && slot === Math.floor(hash(0, 2, 5) * slots);
  if (!sure && hash(slot, 2, 0) >= 0.1 + 0.8 * amount) return { shift: 0, loose: 0 };
  const lock = Math.min(LOCK_SECONDS, 0.4 * seconds);
  const room = Math.max(0.1, seconds - lock);
  const rolls = Math.max(1, Math.min(Math.floor(room / 0.6), Math.round(1 + 2 * amount * hash(slot, 2, 2))));
  const run = Math.min(room, 0.5 + rolls * 0.65);
  const start = (room - run) * hash(slot, 2, 1);
  return verticalRoll(fract(pos) * seconds - start, run, rolls, hash(slot, 2, 4));
}

function tubeGlitch(time: TimeInfo, p: TubeMotionSettings, perSecond: boolean, turns: number): TubeGlitch | null {
  const auto = smoothstep(0.6, 1, p.jitter) * 0.8;
  const scale = Math.min(1, p.motion * 2);
  const amount = (own: number, share = 1) => Math.min(1, own + auto * share) * scale;
  const amounts = [
    amount(p.tear ?? 0),
    amount(p.flagging ?? 0),
    // a roll is the loudest one: Line jitter alone brings it less often
    amount(p.hold ?? 0, 0.35),
    p.colorSlip === undefined ? 0 : amount(p.colorSlip),
    p.dropout === undefined ? 0 : amount(p.dropout),
  ];
  if (!amounts.some((a) => a > 0)) return null;
  const slots = perSecond ? 0 : Math.max(1, Math.round(time.loopSeconds * 2));
  const pos = perSecond ? time.seconds * 2 : time.phase * slots;
  const slot = perSecond ? Math.floor(pos) : Math.floor(pos) % slots;
  const local = fract(pos);
  const slotSeconds = perSecond ? 0.5 : time.loopSeconds / slots;
  const attack = Math.min(0.15, 1 / Math.max(1, time.fps * slotSeconds));
  const events = amounts.map((a, kind) => {
    const none = { strength: 0, sign: 1, seed: 0 };
    if (!(a > 0) || kind === 2 || hash(slot, kind, 0) >= 0.15 + 0.6 * a) return none; // 2 = vertical hold, below
    const start = 0.4 * hash(slot, kind, 1);
    const t = local - start;
    if (t <= 0) return none;
    const size = a * (0.6 + 0.4 * hash(slot, kind, 2));
    const decay = Math.max(0, 1 - (t - attack) / (1 - start - attack));
    return {
      strength: size * (t < attack ? t / attack : decay ** 1.5),
      sign: hash(slot, kind, 3) < 0.5 ? -1 : 1,
      seed: 1 + Math.floor(hash(slot, kind, 4) * 9973),
    };
  });
  const [tear, flag, , color, drop] = events;
  const roll = tubeHoldRoll(time, p.hold ?? 0, amounts[2], perSecond);
  return {
    tear: tear.strength,
    tearSeed: tear.seed,
    flagging: Math.min(1, 0.35 * amounts[1] * (1 + 0.3 * Math.sin(2 * Math.PI * turns)) + flag.strength),
    holdShift: roll.shift,
    holdLoose: roll.loose,
    colorSlip: color.sign * color.strength,
    dropout: drop.strength,
    dropSeed: drop.seed,
  };
}

/** The values of this moment, or null for a still tube (the clock is then not read). */
export function tubeMotion(time: TimeInfo, p: TubeMotionSettings): TubeMotion | null {
  if (!(p.motion > 0)) return null;
  // Roll speed per second: nothing may depend on the Loop setting, so the random frames count seconds too.
  const perSecond = isPerSecond(p, 'rollCycles');
  const frame = perSecond ? Math.floor(time.seconds * time.fps + 1e-6) : loopFrame(time);
  const head = fract(rateTurns(rateClock(time, p, 'rollCycles')));
  // The sway of the lines has its own steady pace, so tuning or switching off the roll leaves the shake alone.
  const turns = perSecond ? time.seconds * 0.3 : time.phase * 3;
  const flicker = p.motion * p.flicker;
  const random = fract(Math.sin((frame + 1) * 12.9898) * 43758.5453) * 2 - 1;
  const slow = Math.sin(2 * Math.PI * turns + 1);
  return {
    frame,
    turns,
    head,
    glitch: tubeGlitch(time, p, perSecond, turns),
    roll: p.motion * p.roll,
    jitter: p.motion * p.jitter,
    grain: p.motion * p.grain,
    flicker,
    gain: 1 + flicker * 0.08 * (0.5 * random + 0.5 * slow),
  };
}

export const TUBE_MOTION_WGSL = /* wgsl */ `
// Sideways shift of one scan line, in uv.x. lh = one line height in uv.x.
fn tubeJitter(row: f32, rows: f32, lh: f32, frame: f32, turns: f32, k: f32) -> f32 {
  let shake = hash31(vec3f(row, frame, 17.0)) * 2.0 - 1.0;
  return lh * k * (1.4 * shake + 1.8 * sin(TAU * (1.5 * row / rows + turns)));
}
// Alternate lines brighten and dim, swapping every frame.
fn tubeShimmer(row: f32, frame: f32, k: f32) -> f32 {
  return 1.0 + k * 0.18 * select(-1.0, 1.0, (i32(row) & 1) == (i32(frame) & 1));
}
// Value noise along x only, -1..1, with a little colour (about a quarter).
fn tubeNoise(x: f32, row: i32, frame: i32, salt: i32) -> f32 {
  let i = i32(floor(x));
  let f = fract(x);
  let a = hash31(vec3f(vec3i(i, row + salt, frame)));
  let b = hash31(vec3f(vec3i(i + 1, row + salt, frame)));
  return mix(a, b, f * f * (3.0 - 2.0 * f)) * 2.0 - 1.0;
}
fn tubeGrain(rgb: vec3f, x: f32, row: f32, frame: f32, k: f32) -> vec3f {
  let r = i32(row);
  let t = i32(frame);
  let own = vec3f(tubeNoise(x, r, t, 1009), tubeNoise(x, r, t, 2003), tubeNoise(x, r, t, 3001));
  let n = mix(vec3f(tubeNoise(x, r, t, 0)), own, 0.25);
  return max(vec3f(0.0), rgb * (vec3f(1.0) + k * 0.6 * n) + k * 0.02 * max(n, vec3f(0.0)));
}
// The refresh band: a bright head moving down the screen with a fading trail above it.
fn tubeRoll(y: f32, head: f32, k: f32) -> f32 {
  let age = fract(head - y);
  let band = mix(exp(-5.0), exp(-5.0 * age), smoothstep(0.0, 0.03, age));
  return 1.0 + 1.6 * k * (band - 0.2);
}
`;

/** Needs `TUBE_MOTION_WGSL`. */
export const TUBE_GLITCH_WGSL = /* wgsl */ `
// Sideways shift (uv.x) of bands of lines. v = 0 top .. 1 bottom, lh = one line height in uv.x.
fn tubeTear(v: f32, lh: f32, k: f32, seed: f32) -> f32 {
  if (k <= 0.0) { return 0.0; }
  var shift = 0.0;
  for (var i = 0; i < 3; i++) {
    let b = f32(i);
    let half = 0.02 + 0.1 * hash31(vec3f(seed, b, 2.0));
    let d = (v - (hash31(vec3f(seed, b, 1.0)) - half)) / (2.0 * half);
    if (d >= 0.0 && d <= 1.0) {
      let side = select(-1.0, 1.0, hash31(vec3f(seed, b, 3.0)) > 0.5);
      shift += side * k * lh * (10.0 + 18.0 * hash31(vec3f(seed, b, 4.0))) * (1.0 - d);
    }
  }
  return shift;
}
// The top of the picture bends sideways and wobbles.
fn tubeFlag(v: f32, lh: f32, k: f32, turns: f32) -> f32 {
  return lh * 22.0 * k * exp(-v * 9.0) * (0.6 + 0.4 * sin(TAU * (turns * 2.0 + v * 2.0)));
}
// Picture height to sample while the vertical hold is lost. A field is the picture plus its blanking bar (1.08 heights): above 1 is the bar.
fn tubeHold(v: f32, turns: f32) -> f32 {
  let field = 1.08;
  let at = v / field + turns;
  return select(v, (at - floor(at)) * field, turns != 0.0);
}
// The black blanking bar between two pictures. 1 = picture.
fn tubeBlank(held: f32) -> f32 {
  return 1.0 - smoothstep(1.0, 1.008, held);
}
// Bright grey streaks of static on a few lines, in linear light.
fn tubeDrop(rgb: vec3f, x: f32, row: f32, lh: f32, frame: f32, k: f32, seed: f32) -> vec3f {
  if (hash31(vec3f(row, seed, 5.0)) >= k * 0.12) { return rgb; }
  let r = i32(row);
  let t = i32(frame);
  let start = hash31(vec3f(row, seed, 6.0)) * 0.8 - 0.1;
  let end = start + 0.15 + 0.5 * hash31(vec3f(row, seed, 7.0));
  let xr = x + 0.03 * tubeNoise(x * 40.0, r, t, 4001);
  let cover = smoothstep(start, start + 0.04, xr) * (1.0 - smoothstep(end - 0.04, end, xr));
  let grey = 0.55 + 0.35 * tubeNoise(x / max(lh, 0.002), r, t, 5003);
  return mix(rgb, vec3f(grey), 0.7 * cover);
}
`;
