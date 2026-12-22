import { fract } from './num';
/**
 * WATER: the wave height field of the Water Surface node, in TypeScript and WGSL from ONE table so the two always agree.
 * A later PR (floating and submerging objects in Physics) reads the surface with `waterHeight(x, z, phase, waves)` (height ABOVE
 * the water level, scene units, y up) and `waterNormal`; the shader calls `waveAt` (WATER_WAVES_WGSL) which is the same maths.
 *
 * The surface is a sum of WATER_WAVE_COUNT travelling waves. Each one:
 *   - has a wavelength  size * WAVE_LEN[i]  and a fixed share WAVE_AMP[i] of the height (the shares add up to 1, so the tallest
 *     possible crest is `height`),
 *   - travels along the wind direction turned by WAVE_TURN[i] degrees,
 *   - makes a whole number of cycles per loop (`waveCycles`), so the animation loops exactly over the project loop: phase 0 and
 *     phase 1 give bit-identical pictures,
 *   - has a "choppy" profile: a round trough and a sharper crest (the profile is (cos^2(th/2))^p, p = 1 + 2.5 * choppy, with its
 *     mean removed). It is a height field (no sideways Gerstner displacement) so rays can be traced against it and objects can float on it.
 * `footprint` (world size of one pixel on the water) fades out the waves that are too short to resolve, so the far water goes
 * calm and the horizon is clean.
 * It may also be a function of the direction a wave travels (a floating hull is long one way and narrow the other: lib/water-float.ts).
 */

export const WATER_WAVE_COUNT = 8;
/** Wavelength of each wave as a share of the wave size. */
export const WAVE_LEN = [1, 0.71, 0.5, 0.35, 0.24, 0.165, 0.11, 0.075] as const;
/** Direction of each wave in degrees, relative to the wind. */
export const WAVE_TURN = [0, 22, -31, 47, -58, 15, -76, 70] as const;
/** Spatial phase of each wave (radians), so the crests of the different waves do not line up. */
export const WAVE_PHASE = [0, 1.7, 3.1, 4.4, 0.9, 2.5, 5.2, 3.8] as const;
const RAW_AMP = WAVE_LEN.map((f) => Math.pow(f, 1.05));
const AMP_SUM = RAW_AMP.reduce((a, b) => a + b, 0);
/** Share of the wave height of each wave (they add up to 1). */
export const WAVE_AMP = RAW_AMP.map((a) => a / AMP_SUM);
/** Cycles per loop of each wave per unit of `speed` (shorter waves are faster: deep-water dispersion, ~ 1 / sqrt(length)). */
export const WAVE_SPEED = WAVE_LEN.map((f) => Math.sqrt(1 / f));

export interface WaveParams {
  /** Tallest possible crest above the level, scene units. */
  height: number;
  /** Wavelength of the biggest wave, scene units. */
  size: number;
  /** 0..1: how sharp the crests are. */
  choppy: number;
  /** Direction the waves travel, degrees. 0 = toward the camera of the default view (-z), 90 = toward +x. */
  windDeg: number;
  /** Whole cycles per loop of the biggest wave; 0 = still water. */
  speed: number;
  /** The speed is per second: `phase` is the time in seconds and no wave is rounded to a whole number of cycles. */
  free?: boolean;
}

/** Whole cycles per loop of wave i. */
export const waveCycles = (speed: number, i: number, free = false): number => (speed <= 0 ? 0 : free ? speed * WAVE_SPEED[i] : Math.max(1, Math.round(speed * WAVE_SPEED[i])));
const profilePower = (choppy: number) => 1 + 2.5 * Math.min(1, Math.max(0, choppy));
/** Mean of cos^(2p)(th/2), so the profile is centred (Gamma-function ratio, accurate to 0.5%). */
const profileMean = (p: number) => 1 / Math.sqrt(Math.PI * (p + 0.25));

/** (height, d height / dx, d height / dz) of the water at (x, z) relative to the level. `footprint` = world size of a pixel there (0 = full detail). */
export function waveAt(x: number, z: number, phase: number, w: WaveParams, footprint: number | ((dirX: number, dirZ: number) => number) = 0): [number, number, number] {
  const p = profilePower(w.choppy);
  const m = profileMean(p);
  const wind = (w.windDeg * Math.PI) / 180;
  let h = 0;
  let dx = 0;
  let dz = 0;
  for (let i = 0; i < WATER_WAVE_COUNT; i++) {
    const L = Math.max(1e-4, w.size * WAVE_LEN[i]);
    const a = wind + (WAVE_TURN[i] * Math.PI) / 180;
    const dX = Math.sin(a);
    const dZ = -Math.cos(a);
    const fade = 1 - smooth(0.08, 0.35, (typeof footprint === 'number' ? footprint : footprint(dX, dZ)) / L);
    if (fade <= 0) continue;
    const k = (2 * Math.PI) / L;
    const th = k * (dX * x + dZ * z) + WAVE_PHASE[i] - 2 * Math.PI * fract(phase * waveCycles(w.speed, i, w.free));
    const u = Math.max(1e-4, 0.5 + 0.5 * Math.cos(th));
    const up = Math.pow(u, p);
    const amp = w.height * WAVE_AMP[i] * fade;
    h += (amp * (up - m)) / (1 - m);
    const dd = (amp * p * Math.pow(u, p - 1) * (-0.5 * Math.sin(th)) * k) / (1 - m);
    dx += dd * dX;
    dz += dd * dZ;
  }
  return [h, dx, dz];
}

/** Height of the water above its level at (x, z) at loop phase `phase` (0..1). */
export const waterHeight = (x: number, z: number, phase: number, w: WaveParams, footprint = 0): number => waveAt(x, z, phase, w, footprint)[0];

/** Unit surface normal (y up) at (x, z). */
export function waterNormal(x: number, z: number, phase: number, w: WaveParams, footprint = 0): [number, number, number] {
  const [, dx, dz] = waveAt(x, z, phase, w, footprint);
  const l = Math.hypot(dx, 1, dz);
  return [-dx / l, 1 / l, -dz / l];
}

/** A safe upper bound of the surface slope (for the shader's ray march): sum of the steepest slope of each wave. */
export function waveSlopeBound(w: WaveParams): number {
  const p = profilePower(w.choppy);
  const m = profileMean(p);
  let best = 0;
  for (let j = 0; j <= 64; j++) {
    const u = 0.5 + 0.5 * Math.cos((j / 64) * Math.PI);
    const s = Math.abs(p * Math.pow(Math.max(u, 1e-4), p - 1) * 0.5 * Math.sin((j / 64) * Math.PI));
    best = Math.max(best, s);
  }
  let total = 0;
  for (let i = 0; i < WATER_WAVE_COUNT; i++) total += (w.height * WAVE_AMP[i] * best * ((2 * Math.PI) / Math.max(1e-4, w.size * WAVE_LEN[i]))) / (1 - m);
  return total;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const f32 = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const arr = (xs: readonly number[]) => `array<f32, ${xs.length}>(${xs.map(f32).join(', ')})`;

/**
 * WGSL twin of `waveAt`. Needs the uniforms wHeight, wSize, wChoppy (the profile power p), wWind (radians), wSpeed and the clock
 * `u.phase`. Returns vec3f(height, dh/dx, dh/dz) relative to the level.
 */
export const WATER_WAVES_WGSL = /* wgsl */ `
const W_LEN = ${arr(WAVE_LEN)};
const W_TURN = ${arr(WAVE_TURN.map((d) => (d * Math.PI) / 180))};
const W_PHASE = ${arr(WAVE_PHASE)};
const W_AMP = ${arr(WAVE_AMP)};
const W_SPD = ${arr(WAVE_SPEED)};
fn waveAt(xz: vec2f, footprint: f32) -> vec3f {
  let p = u.wChoppy;
  let m = inverseSqrt(PI * (p + 0.25));
  var h = 0.0;
  var g = vec2f(0.0);
  for (var i = 0; i < ${WATER_WAVE_COUNT}; i++) {
    let L = max(1e-4, u.wSize * W_LEN[i]);
    let fade = 1.0 - smoothstep(0.08, 0.35, footprint / L);
    if (fade <= 0.0) { continue; }
    let a = u.wWind + W_TURN[i];
    let d = vec2f(sin(a), -cos(a));
    let k = TAU / L;
    let n = select(0.0, select(max(1.0, round(u.wSpeed * W_SPD[i])), u.wSpeed * W_SPD[i], u.wFree > 0.5), u.wSpeed > 0.0);
    let th = k * dot(d, xz) + W_PHASE[i] - TAU * fract(u.phase * n);
    let c = max(1e-4, 0.5 + 0.5 * cos(th));
    let amp = u.wHeight * W_AMP[i] * fade / (1.0 - m);
    h += amp * (pow(c, p) - m);
    g += d * (amp * p * pow(c, p - 1.0) * (-0.5 * sin(th)) * k);
  }
  return vec3f(h, g.x, g.y);
}
`;

/** Uniforms read by WATER_WAVES_WGSL (plus `phase`, set by the caller). */
export function waveUniforms(w: WaveParams): Record<string, number> {
  return {
    wHeight: w.height,
    wSize: Math.max(1e-4, w.size),
    wChoppy: profilePower(w.choppy),
    wWind: (w.windDeg * Math.PI) / 180,
    wSpeed: Math.max(0, w.speed),
    wFree: w.free ? 1 : 0,
    wSlope: waveSlopeBound(w),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Looks (presets). A preset sets every field here; "Custom" takes them from the node's own controls.
// ---------------------------------------------------------------------------------------------------------------------------
export type Rgb = [number, number, number];
export interface WaterLook {
  /** Base height of the biggest waves (the node's Wave height slider multiplies it). */
  height: number;
  size: number;
  choppy: number;
  deep: Rgb;
  shallow: Rgb;
  clarity: number;
  foam: number;
  reflection: number;
  glint: number;
  skyTop: Rgb;
  skyHorizon: Rgb;
  /** What shows through the water when no picture is wired: 0 nothing (deep water), 1 pool tiles, 2 sand. */
  bottom: 0 | 1 | 2;
}

export const WATER_PRESETS: Record<string, WaterLook> = {
  ocean: { height: 0.3, size: 7, choppy: 0.55, deep: [0.02, 0.16, 0.3], shallow: [0.1, 0.5, 0.56], clarity: 0.45, foam: 0.75, reflection: 1, glint: 1, skyTop: [0.2, 0.42, 0.85], skyHorizon: [0.72, 0.84, 0.95], bottom: 0 },
  lake: { height: 0.05, size: 5, choppy: 0.1, deep: [0.03, 0.15, 0.2], shallow: [0.16, 0.4, 0.38], clarity: 0.5, foam: 0, reflection: 1.4, glint: 0.7, skyTop: [0.3, 0.52, 0.88], skyHorizon: [0.78, 0.86, 0.93], bottom: 0 },
  storm: { height: 0.8, size: 10, choppy: 1, deep: [0.03, 0.08, 0.1], shallow: [0.14, 0.28, 0.28], clarity: 0.25, foam: 1, reflection: 0.8, glint: 0.2, skyTop: [0.26, 0.3, 0.36], skyHorizon: [0.55, 0.6, 0.64], bottom: 0 },
  pool: { height: 0.03, size: 1.6, choppy: 0.2, deep: [0.0, 0.42, 0.72], shallow: [0.3, 0.82, 0.95], clarity: 1, foam: 0, reflection: 0.6, glint: 0.8, skyTop: [0.3, 0.55, 0.9], skyHorizon: [0.8, 0.9, 0.97], bottom: 1 },
  lagoon: { height: 0.12, size: 4, choppy: 0.3, deep: [0.0, 0.3, 0.45], shallow: [0.2, 0.85, 0.78], clarity: 0.85, foam: 0.2, reflection: 0.9, glint: 0.9, skyTop: [0.28, 0.6, 0.95], skyHorizon: [0.8, 0.9, 0.97], bottom: 2 },
};
