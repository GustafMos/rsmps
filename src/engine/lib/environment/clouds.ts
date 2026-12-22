import { wholeCycles } from '../loop-snap';

/**
 * Clouds (the Clouds node): looks, motion maths and the shader.
 *
 * Motion that loops: the cloud field is value noise that repeats every PERIOD cells (in the wind's own direction and across it), so sliding
 * it by a whole number of periods lands exactly on where it started. With Loop on, the drift per loop is rounded to a whole number of
 * periods (at least one when the wind blows) and the slow change of shape rides once around a circle, so the last frame flows into the first.
 */

export type CloudLook = 'puffy' | 'wispy' | 'overcast' | 'storm' | 'sunset';
export const CLOUD_LOOKS: readonly CloudLook[] = ['puffy', 'wispy', 'overcast', 'storm', 'sunset'];

type RGB = [number, number, number];
export interface LookDef {
  cover: number;
  soft: number;
  /** Size of the clouds: cells across a screen height. */
  scale: number;
  /** >1 pulls the clouds out into streaks along the wind. */
  stretch: number;
  cloud: RGB;
  shadow: RGB;
  skyTop: RGB;
  skyHorizon: RGB;
  /** How strongly the light and dark side of a cloud shows. */
  contrast: number;
}

export const LOOKS: Record<CloudLook, LookDef> = {
  puffy: { cover: 0.56, soft: 0.45, scale: 4, stretch: 1, cloud: [1, 1, 1], shadow: [0.6, 0.69, 0.84], skyTop: [0.2, 0.45, 0.86], skyHorizon: [0.64, 0.82, 0.97], contrast: 1 },
  wispy: { cover: 0.4, soft: 0.7, scale: 2.6, stretch: 4.5, cloud: [1, 1, 1], shadow: [0.78, 0.85, 0.95], skyTop: [0.2, 0.45, 0.86], skyHorizon: [0.64, 0.82, 0.97], contrast: 0.45 },
  overcast: { cover: 0.92, soft: 0.85, scale: 2.2, stretch: 1.3, cloud: [0.84, 0.86, 0.89], shadow: [0.52, 0.56, 0.63], skyTop: [0.55, 0.6, 0.68], skyHorizon: [0.72, 0.76, 0.81], contrast: 0.9 },
  storm: { cover: 0.85, soft: 0.55, scale: 2.8, stretch: 1.1, cloud: [0.5, 0.53, 0.6], shadow: [0.21, 0.22, 0.3], skyTop: [0.17, 0.2, 0.27], skyHorizon: [0.36, 0.4, 0.47], contrast: 1.2 },
  sunset: { cover: 0.5, soft: 0.5, scale: 3, stretch: 1.6, cloud: [1, 0.8, 0.62], shadow: [0.62, 0.3, 0.44], skyTop: [0.17, 0.18, 0.46], skyHorizon: [1, 0.55, 0.3], contrast: 1.1 },
};

export const cloudLookOf = (v: unknown): CloudLook => (CLOUD_LOOKS.includes(v as CloudLook) ? (v as CloudLook) : 'puffy');

/** Cover setting -> how much sky is cloud: 0 = none, 0.5 = the look's own amount, 1 = solid. */
export const coverOf = (look: number, c: number): number => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.5 ? look * 2 * v : look + (1 - look) * (v - 0.5) * 2;
};

/** The noise repeats every PERIOD cells. */
export const PERIOD = 8;
/** Cells per second at Wind = 1. */
export const CELLS_PER_WIND = 0.4;

export interface CloudMotion {
  /** How far the field has slid, in cells. */
  travel: number;
  /** Where the slow change of shape is on its circle, in turns (0..1, repeats). */
  morph: number;
}

/**
 * Drift and shape change at a moment. Wind 0 = a still picture (the clock is not read at all).
 * `clock` is null when the wind is 0; otherwise the node's time. Loop on: whole periods per loop; loop off: plain speed times seconds.
 */
export function cloudMotion(wind: number, clock: { seconds: number; phase: number; loop: boolean; duration: number } | null): CloudMotion {
  if (!(wind > 0) || !clock) return { travel: 0, morph: 0 };
  const speed = wind * CELLS_PER_WIND;
  if (clock.loop) {
    const cycles = wholeCycles((speed * Math.max(clock.duration, 1e-6)) / PERIOD, true);
    return { travel: cycles * PERIOD * clock.phase, morph: clock.phase };
  }
  return { travel: speed * clock.seconds, morph: clock.phase };
}

/** The shader. `u.mode`: 0 = picture, 1 = cloud coverage as a mask. Colour inputs are straight sRGB. */
export interface CloudInks {
  cloud: string;
  shadow: string;
  skyTop: string;
  skyHor: string;
  plain: string;
}
const OWN_INKS: CloudInks = { cloud: 'u.cloudC.rgb', shadow: 'u.shadowC.rgb', skyTop: 'u.skyTop.rgb', skyHor: 'u.skyHor.rgb', plain: 'u.plain.rgb' };

/** The shader with the five colours given as WGSL expressions (inside `fx`, so they may read `uv`). */
export const cloudsWgsl = (ink: CloudInks = OWN_INKS): string => /* wgsl */ `
const PERIOD: i32 = ${PERIOD};
fn pcell(i: vec3i, per: i32) -> f32 {
  let w = vec3i(((i.x % per) + per) % per, ((i.y % per) + per) % per, i.z);
  return hash31(vec3f(w) + vec3f(u.seed * 13.7, u.seed * 3.1, 0.0));
}
fn pnoise(p: vec3f, per: i32) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(pcell(i, per), pcell(i + vec3i(1, 0, 0), per), w.x), mix(pcell(i + vec3i(0, 1, 0), per), pcell(i + vec3i(1, 1, 0), per), w.x), w.y),
    mix(mix(pcell(i + vec3i(0, 0, 1), per), pcell(i + vec3i(1, 0, 1), per), w.x), mix(pcell(i + vec3i(0, 1, 1), per), pcell(i + vec3i(1, 1, 1), per), w.x), w.y),
    w.z);
}
// the cloud field at a screen-space point w (cells): rotate to the wind, stretch, slide, then layers of noise that repeat every PERIOD cells
fn field(w: vec2f, octaves: i32) -> f32 {
  let c = cos(u.dir); let s = sin(u.dir);
  var q = vec2f(c * w.x + s * w.y, -s * w.x + c * w.y);
  q.x = q.x / u.stretch + u.travel;
  let a = u.morph * TAU;
  let zr = 0.9;
  var sum = 0.0; var amp = 0.5; var norm = 0.0; var fr = 1.0;
  for (var o = 0; o < octaves; o++) {
    let per = PERIOD * i32(fr);
    let p = q * fr;
    let n = (pnoise(vec3f(p, cos(a) * zr * fr), per) + pnoise(vec3f(p + vec2f(37.2, 91.7), sin(a) * zr * fr), per)) * 0.5;
    sum += amp * n; norm += amp; amp *= 0.5; fr *= 2.0;
  }
  return (sum / norm - 0.5) * 2.1 + 0.5;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let aspect = u.size.x / u.size.y;
  let h = 1.0 - uv.y; // height above the bottom edge
  // looking up at a sky: the horizon is at the bottom, clouds get smaller and crowd together toward it
  let depth = 1.0 / mix(1.0, h * 0.93 + 0.07, u.persp);
  let w = vec2f((uv.x - 0.5) * aspect * depth, mix(uv.y, depth * 0.8, u.persp)) * u.scale + vec2f(u.seed * 1.7, u.seed * 0.9);
  let n = field(w, 5);
  let t = mix(1.25, 0.12, u.cover);
  let live = select(0.0, 1.0, u.cover > 0.001);
  let sw = mix(0.012, 0.24, u.soft);
  var dens = smoothstep(t - sw, t + sw, n) * live;
  dens = dens * mix(1.0, smoothstep(0.0, 0.3, h), u.persp);
  // light from the upper left: a point whose neighbour toward the light is thicker lies in the shade of it
  let towardLight = vec2f(-0.42, -0.62) * (0.16 + 0.1 * u.soft) * depth;
  let nl = field(w + towardLight, 3);
  let thick = smoothstep(t, t + 0.3, n);
  var lit = clamp(0.78 - (nl - n) * 3.4 * u.contrast - thick * 0.3 * u.contrast, 0.0, 1.0);
  if (u.bands > 0.5) {
    let b = max(2.0, u.bands);
    lit = min(floor(lit * b), b - 1.0) / (b - 1.0);
    dens = floor(dens * u.bands + 0.5) / u.bands;
  }
  if (u.mode > 0.5) { return vec4f(dens, dens, dens, 1.0); }
  let cloudCol = mix(${ink.shadow}, ${ink.cloud}, lit);
  var skyT = smoothstep(0.0, 1.0, uv.y);
  if (u.bands > 0.5) { skyT = floor(skyT * (u.bands + 1.0)) / (u.bands + 1.0); }
  let sky = mix(${ink.skyTop}, ${ink.skyHor}, skyT);
  if (u.bg < 0.5) { return vec4f(mix(sky, cloudCol, dens), 1.0); }
  if (u.bg < 1.5) { return premul(vec4f(cloudCol, dens)); }
  return vec4f(mix(${ink.plain}, cloudCol, dens), 1.0);
}`;

export const CLOUDS_WGSL = cloudsWgsl();
