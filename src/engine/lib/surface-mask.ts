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
export const reachKey = (t: SurfaceMaskTerm): string => `${t.where}|${t.where === 'top' || t.where === 'picture' ? 0 : t.width}|${t.where === 'top' || t.where === 'low' || t.where === 'under' ? t.up : ''}`;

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

/** The two vec4 of a term: (threshold, border half width, breakup, 1 / breakup size), (up x y z times how much of it is squeezed, seed; negative = inverted). `up` is a unit vector in the part's frame. */
export function termNumbers(t: SurfaceMaskTerm, up: V3): number[] {
  const b = clamp01(t.breakup), s = 0.02 + 0.4 * clamp01(t.softness);
  const strength = clamp01(t.strength);
  // strength 0: above anything the reach can give; 1: just above nothing
  const at = strength <= 0 ? 9 : (1 + b + s) * (1 - strength) + (s + 0.02) * strength;
  // drawn out: the pattern is read up to 12 times slower along up
  const k = 1 - 1 / (1 + 11 * clamp01(t.streaks));
  const seed = 1 + (Math.abs(Math.round(t.seed)) % 997);
  return [at, s, b, 1 / Math.max(1e-4, t.breakupSize), up[0] * k, up[1] * k, up[2] * k, t.invert ? -seed : seed];
}

/**
 * How much of the mask is at a place: 0..1. `reach` = the term's reach there, `n` = `termNumbers`, `p` = the place, `push` = what a
 * height map under it adds to the reach (0 = none).
 */
export function maskAmount(reach: number, n: readonly number[], p: V3, push = 0): number {
  let v = 0;
  if (reach > 0) {
    const l2 = n[4] * n[4] + n[5] * n[5] + n[6] * n[6];
    // k * up, with k in 0..1: p - up * (p . up) * k
    const d = l2 > 0 ? (p[0] * n[4] + p[1] * n[5] + p[2] * n[6]) / Math.sqrt(l2) : 0;
    const f = n[3], seed = Math.abs(n[7]) * 17.13;
    const x = (p[0] - n[4] * d) * f + seed, y = (p[1] - n[5] * d) * f + seed * 0.7, z = (p[2] - n[6] * d) * f - seed * 1.3;
    const noise = noise3(x, y, z) * 0.55 + noise3(x * 2.3 + 11.5, y * 2.3, z * 2.3) * 0.29 + noise3(x * 5.1, y * 5.1 + 7.5, z * 5.1) * 0.16;
    v = smooth(n[0] - n[1], n[0] + n[1], reach * (1 + n[2] * (clamp01(noise * 1.6 - 0.3) * 2 - 1) + push));
  }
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
/** As maskAmount in lib/surface-mask.ts: a, b = the term's two vec4. */
fn maskAmount(reach: f32, a: vec4f, b: vec4f, p: vec3f, push: f32) -> f32 {
  var v = 0.0;
  if (reach > 0.0) {
    let l2 = dot(b.xyz, b.xyz);
    var d = 0.0;
    if (l2 > 0.0) { d = dot(p, b.xyz) / sqrt(l2); }
    let seed = abs(b.w) * 17.13;
    let q = (p - b.xyz * d) * a.w + vec3f(seed, seed * 0.7, -seed * 1.3);
    let n = smNoise(q) * 0.55 + smNoise(q * 2.3 + vec3f(11.5, 0.0, 0.0)) * 0.29 + smNoise(q * 5.1 + vec3f(0.0, 7.5, 0.0)) * 0.16;
    v = smoothstep(a.x - a.y, a.x + a.y, reach * (1.0 + a.z * (clamp(n * 1.6 - 0.3, 0.0, 1.0) * 2.0 - 1.0) + push));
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
