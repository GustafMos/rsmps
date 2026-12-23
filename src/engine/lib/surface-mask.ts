/**
 * Surface masks (Wear Mask): which places of a model are worn, dirty or overgrown, worked out from its shape.
 *
 * Two steps, so that a sharp ragged border needs no fine mesh:
 *  1. the REACH, a smooth number per place (1 at the edge / ground / ledge, 0 where the width ends): lib/surface-reach.ts, per vertex;
 *  2. the AMOUNT, 0..1, from the reach and a noise fixed to the model, per pixel. `maskAmount` here and `maskAmount` in
 *     `SURFACE_MASK_WGSL` are the same sum; keep them in step (surface-mask.test.ts compares them).
 *
 * Places are in the PART's own frame in scene units (its position times the part's size), so the pattern stays on a model that moves.
 */
import type { MaterialLayer, MaterialValue, SurfaceMaskTerm, SurfaceMaskValue } from '../types';

export type V3 = [number, number, number];

/** Different terms one part's material can have over all its layers (one number each per vertex). Further ones are left out. */
export const MAX_TERMS = 4;
/** vec4s per term in the shaders. */
export const TERM_VEC4 = 2;

export const MASK_DEFAULTS: SurfaceMaskTerm = {
  where: 'edges', width: 0.08, strength: 0.6, breakup: 0.5, breakupSize: 0.08, streaks: 0, softness: 0.2, seed: 1, invert: false, up: 'model',
};

/** Everything that decides a term's REACH (not its amount): equal strings may share one number per vertex. */
export const reachKey = (t: SurfaceMaskTerm): string => `${t.where}|${t.where === 'top' || t.where === 'picture' ? 0 : t.width}|${t.where === 'edges' || t.where === 'picture' ? '' : t.up}`;

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d);
  return ((h ^ (h >>> 16)) & 0xffff) / 65535;
}
function noise3(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (dj: number, dk: number) => mix(hash3(i, j + dj, k + dk), hash3(i + 1, j + dj, k + dk), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** Which way is up for a term, in the part's frame: the model's own y, or the scene's turned into that frame. `m` = where the part stands. */
export const upOf = (t: SurfaceMaskTerm, m: readonly number[], size: V3): V3 => (t.up !== 'world' ? [0, 1, 0] : [m[1] / size[0], m[5] / size[1], m[9] / size[2]]);

/**
 * The two vec4 of a term: (threshold, border half width, breakup, 1 / breakup size; negative = the breakup moves the border of a band
 * up and down), (up x y z times how much of it is squeezed, seed; negative = inverted). `up` is a unit vector in the part's frame.
 * A threshold below 0 says that the term is RUNS (`isRuns`): then it is minus the strength, and `maskValue` gives the amount itself.
 */
export function termNumbers(t: SurfaceMaskTerm, up: V3): number[] {
  const b = clamp01(t.breakup), s = 0.02 + 0.4 * clamp01(t.softness);
  const strength = clamp01(t.strength);
  // strength 0: above anything the reach can give; 1: just above nothing
  // low and under are bands: their breakup moves the border (tongues, rising damp) and never lifts the reach over its own top
  const band = t.where === 'low' || t.where === 'under';
  const at = strength <= 0 ? 9 : (1 + (band ? 0 : b) + s) * (1 - strength) + (s + 0.02) * strength;
  // drawn out: the pattern is read up to 12 times slower along up
  // (a band is always drawn out somewhat, so that its border goes up and down rather than breaking into islands)
  const k = Math.max(band ? 0.65 : 0, 1 - 1 / (1 + 11 * clamp01(t.streaks)));
  const seed = 1 + (Math.abs(Math.round(t.seed)) % 997);
  return [isRuns(t) ? -(0.001 + strength) : at, s, b, (band ? -1 : 1) / Math.max(1e-4, t.breakupSize), up[0] * k, up[1] * k, up[2] * k, t.invert ? -seed : seed];
}

/** Below a ledge with Streaks at half or more: separate thin runs of water dirt that fade out downward, not one band with a border. */
export const isRuns = (t: SurfaceMaskTerm): boolean => t.where === 'under' && t.streaks >= 0.5;

/** The runs below a ledge: their amount (0..1) at a place. `reach` is 1 right under the ledge and falls off going down. */
function runs(reach: number, n: readonly number[], p: V3, push: number): number {
  const l = Math.hypot(n[4], n[5], n[6]) || 1;
  const u: V3 = [n[4] / l, n[5] / l, n[6] / l];
  const d = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
  const f = Math.abs(n[3]), seed = Math.abs(n[7]) * 17.13, strength = Math.min(1, -n[0]), soft = n[1] * 0.4;
  // across the wall only: one value all the way down, so what is picked out is a line. It wanders a very little
  const x = (p[0] - u[0] * d) * f, y = (p[1] - u[1] * d) * f, z = (p[2] - u[2] * d) * f, w = d * f * 0.05;
  const line = Math.max(
    smooth(0.56 - soft, 0.74 + soft, noise3(x * 2.1 + seed + w, y * 2.1, z * 2.1 - w)),
    0.7 * smooth(0.62 - soft, 0.8 + soft, noise3(x * 5.3 - w + seed, y * 5.3 + 7.5, z * 5.3 + w)),
  );
  // each run has its own length, and breaks now and then
  const length = 0.25 + smooth(0.25, 0.75, noise3(x * 1.7 + 31.7 + seed, y * 1.7, z * 1.7)) * (0.55 + 0.4 * n[2]);
  const depth = 1 - clamp01(reach / 0.75);
  const fade = clamp01(1 - depth / length);
  const gap = 0.25 + 0.75 * smooth(0.3, 0.55, noise3(x * 2 + u[0] * d * f * 0.8 + 53.1, y * 2 + u[1] * d * f * 0.8, z * 2 + u[2] * d * f * 0.8 + seed));
  // a soft film right under the ledge, where the runs start
  const top = smooth(0.7, 1, reach) * (0.25 + 0.5 * noise3(x * 0.9 + 11.5, y * 0.9 + seed, z * 0.9));
  return clamp01((line * fade * gap + top * 0.6) * strength * 1.5 * (1 + push));
}

/** The curve of the edges' and inner corners' reach (see `raw` in lib/surface-reach.ts). */
export const bendCurve = (raw: number): number => {
  const near = 1 - (1 - clamp01(raw)) * (1 - clamp01(raw));
  return smooth(0.12, 0.75, near * Math.sqrt(near));
};

/**
 * The number that is held against a term's threshold: its reach, made ragged. Three things move it, all fixed to the model: a middle
 * sized noise (the raggedness itself), a much larger one (long stretches that are barely worn next to wide ones) and small sharp chips.
 * A band (low, under) has its border moved; the others have their reach scaled. A border half width below 0 says that `reach` is the
 * finer mesh's raw number, still to be bent into the reach (lib/surface-mask-parts.ts turns it so for edges and inner corners).
 */
export function maskValue(raw: number, n: readonly number[], p: V3, push = 0): number {
  const reach = n[1] < 0 ? bendCurve(raw) : raw;
  if (!(reach > 0)) return 0;
  if (n[0] < 0) return runs(reach, n, p, push);
  const l2 = n[4] * n[4] + n[5] * n[5] + n[6] * n[6];
  // k * up, with k in 0..1: p - up * (p . up) * k
  const d = l2 > 0 ? (p[0] * n[4] + p[1] * n[5] + p[2] * n[6]) / Math.sqrt(l2) : 0;
  const f = Math.abs(n[3]), seed = Math.abs(n[7]) * 17.13;
  const x = (p[0] - n[4] * d) * f + seed, y = (p[1] - n[5] * d) * f + seed * 0.7, z = (p[2] - n[6] * d) * f - seed * 1.3;
  const noise = noise3(x, y, z) * 0.55 + noise3(x * 2.3 + 11.5, y * 2.3, z * 2.3) * 0.29 + noise3(x * 5.1, y * 5.1 + 7.5, z * 5.1) * 0.16;
  const mid = clamp01(noise * 1.6 - 0.3) * 2 - 1;
  const long = Math.max(-1, Math.min(1, (noise3(x * 0.21 + 31.7, y * 0.21, z * 0.21) - 0.5) * 3));
  const at = noise3(x * 4.3, y * 4.3 + 19.3, z * 4.3);
  const chip = smooth(0.72, 0.76, at) - smooth(0.72, 0.76, 1 - at);
  const b = n[2];
  if (n[3] < 0) return reach + b * (mid + 0.6 * long + 0.25 * chip) * clamp01(reach * 3) * clamp01(1 - reach) + reach * push;
  // breaks, and a fine waver: without them a border next to a long straight edge can run ruler straight along it
  const cut = 1 - 0.65 * b * smooth(0.55, 0.68, noise3(x * 1.7 + 5.2, y * 1.7 + 13.1, z * 1.7 + 2.9));
  const waver = 1 + 0.45 * b * (noise3(x * 3.1 + 41.3, y * 3.1 + 3.7, z * 3.1) - 0.5);
  return reach * ((1 + b * (0.7 * mid + 0.25 * chip)) * (1 + 0.85 * b * long) * cut * waver + push);
}

/**
 * How much of the mask is at a place: 0..1. `reach` = the term's reach there, `n` = `termNumbers`, `p` = the place, `push` = what a
 * height map under it adds to the reach (0 = none).
 */
export function maskAmount(reach: number, n: readonly number[], p: V3, push = 0): number {
  const v = !(reach > 0) ? 0 : n[0] < 0 ? maskValue(reach, n, p, push) : smooth(n[0] - Math.abs(n[1]), n[0] + Math.abs(n[1]), maskValue(reach, n, p, push));
  return n[7] < 0 ? 1 - v : v;
}

export const SURFACE_MASK_WGSL = /* wgsl */ `
fn smHash(p: vec3i) -> f32 {
  var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u) ^ (bitcast<u32>(p.z) * 0xcb1ab31fu);
  h = (h ^ (h >> 13u)) * 0x5bd1e995u;
  h = (h ^ (h >> 15u)) * 0x27d4eb2du;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
fn smNoise(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = p - floor(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(smHash(i), smHash(i + vec3i(1, 0, 0)), w.x), mix(smHash(i + vec3i(0, 1, 0)), smHash(i + vec3i(1, 1, 0)), w.x), w.y),
    mix(mix(smHash(i + vec3i(0, 0, 1)), smHash(i + vec3i(1, 0, 1)), w.x), mix(smHash(i + vec3i(0, 1, 1)), smHash(i + vec3i(1, 1, 1)), w.x), w.y), w.z);
}
/** As runs in lib/surface-mask.ts. */
fn smRuns(reach: f32, a: vec4f, b: vec4f, p: vec3f, push: f32) -> f32 {
  var l = length(b.xyz);
  if (l <= 0.0) { l = 1.0; }
  let u = b.xyz / l;
  let d = dot(p, u);
  let f = abs(a.w);
  let seed = abs(b.w) * 17.13;
  let strength = min(1.0, -a.x);
  let soft = a.y * 0.4;
  let h = (p - u * d) * f;
  let w = d * f * 0.05;
  let line = max(
    smoothstep(0.56 - soft, 0.74 + soft, smNoise(h * 2.1 + vec3f(seed + w, 0.0, -w))),
    0.7 * smoothstep(0.62 - soft, 0.8 + soft, smNoise(h * 5.3 + vec3f(seed - w, 7.5, w))));
  let len = 0.25 + smoothstep(0.25, 0.75, smNoise(h * 1.7 + vec3f(31.7 + seed, 0.0, 0.0))) * (0.55 + 0.4 * a.z);
  let depth = 1.0 - clamp(reach / 0.75, 0.0, 1.0);
  let fade = clamp(1.0 - depth / len, 0.0, 1.0);
  let gap = 0.25 + 0.75 * smoothstep(0.3, 0.55, smNoise(h * 2.0 + u * (d * f * 0.8) + vec3f(53.1, 0.0, seed)));
  let top = smoothstep(0.7, 1.0, reach) * (0.25 + 0.5 * smNoise(h * 0.9 + vec3f(11.5, seed, 0.0)));
  return clamp((line * fade * gap + top * 0.6) * strength * 1.5 * (1.0 + push), 0.0, 1.0);
}
/** As maskValue in lib/surface-mask.ts: a, b = the term's two vec4. chips 0 leaves the sharp chips out (for a smooth height). */
fn maskValue(raw: f32, a: vec4f, b: vec4f, p: vec3f, push: f32, chips: f32) -> f32 {
  var reach = raw;
  if (a.y < 0.0) {
    let near = 1.0 - (1.0 - clamp(raw, 0.0, 1.0)) * (1.0 - clamp(raw, 0.0, 1.0));
    reach = smoothstep(0.12, 0.75, near * sqrt(near));
  }
  if (!(reach > 0.0)) { return 0.0; }
  if (a.x < 0.0) { return smRuns(reach, a, b, p, push); }
  let l2 = dot(b.xyz, b.xyz);
  var d = 0.0;
  if (l2 > 0.0) { d = dot(p, b.xyz) / sqrt(l2); }
  let seed = abs(b.w) * 17.13;
  let q = (p - b.xyz * d) * abs(a.w) + vec3f(seed, seed * 0.7, -seed * 1.3);
  let n = smNoise(q) * 0.55 + smNoise(q * 2.3 + vec3f(11.5, 0.0, 0.0)) * 0.29 + smNoise(q * 5.1 + vec3f(0.0, 7.5, 0.0)) * 0.16;
  let mid = clamp(n * 1.6 - 0.3, 0.0, 1.0) * 2.0 - 1.0;
  let long = clamp((smNoise(q * 0.21 + vec3f(31.7, 0.0, 0.0)) - 0.5) * 3.0, -1.0, 1.0);
  let at = smNoise(q * 4.3 + vec3f(0.0, 19.3, 0.0));
  let chip = chips * (smoothstep(0.72, 0.76, at) - smoothstep(0.72, 0.76, 1.0 - at));
  if (a.w < 0.0) { return reach + a.z * (mid + 0.6 * long + 0.25 * chip) * clamp(reach * 3.0, 0.0, 1.0) * clamp(1.0 - reach, 0.0, 1.0) + reach * push; }
  let cut = 1.0 - 0.65 * a.z * smoothstep(0.55, 0.68, smNoise(q * 1.7 + vec3f(5.2, 13.1, 2.9)));
  let waver = 1.0 + 0.45 * a.z * (smNoise(q * 3.1 + vec3f(41.3, 3.7, 0.0)) - 0.5);
  return reach * ((1.0 + a.z * (0.7 * mid + 0.25 * chip)) * (1.0 + 0.85 * a.z * long) * cut * waver + push);
}
/** As maskAmount in lib/surface-mask.ts. */
fn maskAmount(reach: f32, a: vec4f, b: vec4f, p: vec3f, push: f32) -> f32 {
  var v = 0.0;
  if (reach > 0.0) {
    let value = maskValue(reach, a, b, p, push, 1.0);
    if (a.x < 0.0) { v = value; } else { v = smoothstep(a.x - abs(a.y), a.x + abs(a.y), value); }
  }
  return select(v, 1.0 - v, b.w < 0.0);
}
`;

/** The distinct reaches of a material's layers (at most MAX_TERMS), and for each layer which terms it multiplies: `slot` = the number per vertex it reads. */
export function layerTerms(layers: readonly MaterialLayer[]): { reaches: SurfaceMaskTerm[]; layers: { layer: MaterialLayer; terms: { term: SurfaceMaskTerm; slot: number }[] }[] } {
  const reaches: SurfaceMaskTerm[] = [];
  const slotOf = (t: SurfaceMaskTerm): number => {
    const k = reaches.findIndex((r) => reachKey(r) === reachKey(t) && r.picture === t.picture);
    return k >= 0 ? k : reaches.length < MAX_TERMS ? reaches.push(t) - 1 : -1;
  };
  return {
    layers: layers.map((layer) => ({ layer, terms: layer.mask.terms.slice(0, MAX_TERMS).map((term) => ({ term, slot: slotOf(term) })).filter((t) => t.slot >= 0) })),
    reaches,
  };
}

/** Both masks at once (multiplied). */
export const maskAnd = (a: SurfaceMaskValue, b: SurfaceMaskValue): SurfaceMaskValue => ({ kind: 'surfaceMask', terms: [...a.terms, ...b.terms] });

/** A material without its layers. */
export function bottomOf(m: MaterialValue): MaterialValue {
  if (!m.layers) return m;
  const { layers: _layers, ...rest } = m;
  return rest;
}
