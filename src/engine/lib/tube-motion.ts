/**
 * Movement inside a cathode-ray tube, shared by CRT Display and CRT Basic: a refresh roll, flicker, unsteady lines and signal grain.
 * Every strength is `motion * its own setting`. Everything repeats over the loop. Gains are meant for linear light.
 * Callers add the shader code only when motion > 0, so a still tube draws exactly as without it.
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
}

export interface TubeMotion {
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

const fract = (v: number) => v - Math.floor(v);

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
