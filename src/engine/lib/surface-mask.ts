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
export const reachKey = (t: SurfaceMaskTerm): string => `${t.where}|${t.where === 'top' || t.where === 'picture' ? 0 : t.width}|${t.where === 'edges' || t.where === 'picture' ? '' : t.up}${t.near ? '|near' : ''}`;

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function bits3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d);
  return (h ^ (h >>> 16)) >>> 0;
}
const hash3 = (x: number, y: number, z: number): number => (bits3(x, y, z) & 0xffff) / 65535;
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
  // edges are chips (`chipped`): held against 0.5, and the third number carries the strength too (2 + percent + half the breakup)
  if (t.where === 'edges') return [strength <= 0 ? 9 : 0.5, s, 2 + Math.round(strength * 100) + b * 0.5, 1 / Math.max(1e-4, t.breakupSize), up[0] * k, up[1] * k, up[2] * k, t.invert ? -seed : seed];
  return [isRuns(t) ? -(0.001 + strength) : at, s, b, (band ? -1 : 1) / Math.max(1e-4, t.breakupSize), up[0] * k, up[1] * k, up[2] * k, t.invert ? -seed : seed];
}

/** Below a ledge with Streaks at half or more: separate thin runs of water dirt that fade out downward, not one band with a border. */
export const isRuns = (t: SurfaceMaskTerm): boolean => t.where === 'under' && t.streaks >= 0.5;

/** The numbers of an edges term: it is chips, and there is something to show even where the reach is 0 (flecks, scratches). */
const isChips = (n: readonly number[]): boolean => n[2] >= 2 && n[0] >= 0;

/**
 * The runs below a ledge: their amount (0..1) at a place. `reach` is 1 right under the ledge and falls off going down.
 * As rain leaves them: a faint uneven film under the ledge, wide clean gaps, and soft runs in groups, each with its own width,
 * length and darkness. At strength 0.5 the darkest is about 0.6.
 */
function runs(reach: number, n: readonly number[], p: V3, push: number): number {
  const l = Math.hypot(n[4], n[5], n[6]) || 1;
  const u: V3 = [n[4] / l, n[5] / l, n[6] / l];
  const d = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
  const f = Math.abs(n[3]), seed = Math.abs(n[7]) * 17.13, strength = Math.min(1, -n[0]), soft = n[1] * 0.4;
  // across the wall only: one value all the way down, so what is picked out is a line. It wanders a very little
  const x = (p[0] - u[0] * d) * f, y = (p[1] - u[1] * d) * f, z = (p[2] - u[2] * d) * f, w = d * f * 0.05;
  // the columns are squeezed and stretched sideways, or they would stand at even spaces
  const bent = (noise3(x * 0.7 + seed + 19.7, y * 0.7, z * 0.7) - 0.5) * 1.6 + w;
  const a = x + bent, b = y + bent, c = z - bent;
  const group = smooth(0.34, 0.6, noise3(a * 0.45 + seed + 3.3, b * 0.45, c * 0.45));
  const broad = smooth(0.42 - soft, 0.72 + soft, noise3(a * 1.15 + seed, b * 1.15, c * 1.15))
    * (0.45 + 0.55 * smooth(0.3, 0.7, noise3(a * 0.8 + 71.3, b * 0.8, c * 0.8 + seed)));
  const thin = 0.7 * smooth(0.52 - soft, 0.78 + soft, noise3(a * 2.9 + seed, b * 2.9 + 7.5, c * 2.9));
  // each run has its own length, and breaks now and then
  const length = 0.12 + smooth(0.25, 0.75, noise3(x * 1.35 + 31.7 + seed, y * 1.35, z * 1.35)) * (0.65 + 0.4 * n[2]);
  const depth = 1 - clamp01(reach / 0.75);
  const left = clamp01(1 - depth / length);
  const gap = 0.45 + 0.55 * smooth(0.3, 0.55, noise3(x * 2 + u[0] * d * f * 0.8 + 53.1, y * 2 + u[1] * d * f * 0.8, z * 2 + u[2] * d * f * 0.8 + seed));
  // a faint film right under the ledge, where the runs start
  const film = smooth(0.62, 1, reach) * (0.04 + 0.4 * noise3(x * 0.9 + 11.5, y * 0.9 + seed, z * 0.9));
  const run = Math.min(1, 1.7 * Math.max(broad, thin) * group * left * Math.sqrt(left) * gap);
  return clamp01((run + film * 0.5 * (1 - run)) * strength * 1.2 * (1 + push));
}

/**
 * The nearest two of the jittered points, one in every unit cell (Worley): what paint chips are cut along. Only the 8 cells round the
 * place are asked, enough with this jitter. Written to `cell`: distance to the nearest and the second, a random number of each
 * cell (two for the nearest) and the way from the place to the nearest point.
 */
const cell = { d1: 0, d2: 0, r1: 0, r2: 0, s1: 0, x: 0, y: 0, z: 0 };
function cells(x: number, y: number, z: number): typeof cell {
  const i = Math.floor(x - 0.5), j = Math.floor(y - 0.5), k = Math.floor(z - 0.5);
  let d1 = 9, d2 = 9, h1 = 0, h2 = 0;
  for (let c = 0; c < 8; c++) {
    const a = i + (c & 1), b = j + ((c >> 1) & 1), e = k + (c >> 2);
    const h = bits3(a, b, e);
    const dx = a + 0.2 + ((h & 255) / 255) * 0.6 - x, dy = b + 0.2 + (((h >>> 8) & 255) / 255) * 0.6 - y, dz = e + 0.2 + (((h >>> 16) & 255) / 255) * 0.6 - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < d1) {
      d2 = d1; h2 = h1; d1 = d; h1 = h;
      cell.x = dx; cell.y = dy; cell.z = dz;
    } else if (d < d2) {
      d2 = d; h2 = h;
    }
  }
  const g1 = Math.imul(h1, 0x9e3779b1) >>> 0;
  cell.d1 = Math.sqrt(d1);
  cell.d2 = Math.sqrt(d2);
  cell.r1 = (g1 >>> 16) / 65535;
  cell.s1 = (Math.imul(g1, 0x5bd1e995) >>> 16) / 65535;
  cell.r2 = (Math.imul(h2, 0x9e3779b1) >>> 16) / 65535;
  return cell;
}

/** The three sizes of chip, per Breakup size: cells per length, how often one is chipped, and how near the edge it has to be. */
const CHIPS: [freq: number, often: number, lo: number, hi: number][] = [[1.4, 1, 0.2, 0.75], [3.4, 0.55, 0.4, 0.9], [8.5, 0.25, 0.7, 0.95]];
/** How far (in Breakup sizes) the chips' number takes to go up by 1: sets how sharp their borders are. */
const CHIP_RAMP = 0.12;

/**
 * Edges: paint chipped as paint does. A number held against 0.5, above it the paint is gone. `raw` is 1 - distance / width beside an
 * edge and goes on above 1 where edges meet (lib/surface-reach.ts). (x, y, z) = the place in Breakup sizes. A chip is a cell, gone
 * or not as a whole; on top of those a knocked patch at the corners, a hairline along stretches of the edge, and a few loose flecks
 * and scratches away from it. Breakup 0 is an even band.
 */
function chipped(raw: number, k: number, b: number, soft: number, x: number, y: number, z: number, push: number): number {
  const at = clamp01(raw) * (1 + push);
  const corner = clamp01((raw - 1) / 0.45);
  const band = 0.5 + (at - (1 - k)) * 8;
  // the borders are bent, so that no chip is a clean polygon
  const wa = noise3(x * 2.6 + 7.1, y * 2.6, z * 2.6) - 0.5, wb = noise3(x * 2.6, y * 2.6 + 3.9, z * 2.6 + 17.3) - 0.5;
  const fray = noise3(x * 11, y * 11 + 5.5, z * 11) - 0.5;
  // out on the faces there are only flecks and scratches: the rest is not worked out there
  const beside = at > 0 || corner > 0;
  const long = beside ? noise3(x * 0.55 + 31.7, y * 0.55, z * 0.55) : 0;
  const px = x + wa * 0.3, py = y + wb * 0.3, pz = z + (wa - wb) * 0.3;
  const near = at + wa * 0.3 + fray * 0.1;
  const all = clamp01((k - 0.6) / 0.4);
  const often = k < 0.6 ? k * 0.36 : 0.216 + (k - 0.6) * 1.96;
  // long stretches with none, and places where several come together
  const many = Math.min(2.6, Math.max(0, (long - 0.45) * 8));
  const clump = many + (1 - many) * all;
  const close = clamp01((1 - k) / 0.4);
  let v = -1;
  for (let i = 0; i < 3; i++) {
    const [freq, part, lo, hi] = CHIPS[i];
    if (i === 1 && !beside) continue;
    const c = cells(px * freq + i * 19.19, py * freq, pz * freq);
    const p = often * part * clump;
    const on1 = c.r1 < p, on2 = c.r2 < p;
    const rim = (c.d2 - c.d1) / 2 / freq / CHIP_RAMP;
    if ((on1 || on2) && at > 0) {
      const t = (lo + (hi - lo) * ((on1 ? c.r1 : c.r2) / p)) * close;
      const side = on1 ? (on2 ? 1.5 : 0.5 + rim) : 0.5 - rim;
      v = Math.max(v, Math.min(side, 0.5 + (near - t) * 6));
    }
    if (i === 1 && corner > 0) {
      // where three edges meet: a large irregular bare patch, its outline stepped by the cells
      const knocked = corner * (0.6 + 0.8 * long) * Math.min(1.6, k / 0.6) + wa * 0.6 + wb * 0.3;
      v = Math.max(v, 0.5 + (knocked - 0.3 - 0.5 * c.s1) * 4);
    }
    // a few small flecks and thin scratches out on the faces
    if (i === 2 && c.s1 < 0.012 * k * b) v = Math.max(v, 0.5 + (0.18 + 0.25 * c.r1 - c.d1) / freq / CHIP_RAMP);
    if (i === 0 && c.s1 > 1 - 0.07 * k * b) {
      // (a direction out of the cell's own number; no sine, which the two processors round apart)
      const a = c.r1 - 0.5, e = ((c.r1 * 7.31) % 1) - 0.5, f = ((c.r1 * 13.77) % 1) - 0.5;
      const off = Math.abs(c.x * a + c.y * e + c.z * f) / (Math.sqrt(a * a + e * e + f * f) || 1);
      v = Math.max(v, Math.min(0.5 + (0.014 - off) / freq / CHIP_RAMP, 0.5 + (0.6 - c.d1) * 8));
    }
  }
  // a hairline along some stretches of the edge
  const hair = at > 0.6 ? 0.1 * Math.min(2, k / 0.6) * smooth(0.54, 0.68, noise3(x * 0.9 + 11.3, y * 0.9 + 23.9, z * 0.9)) : 0;
  if (hair > 0.004) v = Math.max(v, 0.5 + (at - 1 + hair + fray * 0.08) * 14);
  v = Math.min(1.5, v) + fray * (0.25 + 1.8 * soft);
  const broken = smooth(0, 0.4, b);
  return Math.max(0, Math.min(1.5, band) * (1 - broken) + v * broken);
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
  const chips = isChips(n);
  const reach = n[1] < 0 && !chips ? bendCurve(raw) : raw;
  if (!(reach > 0) && !chips) return 0;
  if (n[0] < 0) return runs(reach, n, p, push);
  const l2 = n[4] * n[4] + n[5] * n[5] + n[6] * n[6];
  // k * up, with k in 0..1: p - up * (p . up) * k
  const d = l2 > 0 ? (p[0] * n[4] + p[1] * n[5] + p[2] * n[6]) / Math.sqrt(l2) : 0;
  const f = Math.abs(n[3]), far = Math.abs(n[7]) * 17.13;
  // (the chips read much finer noise: a seed kept small, or the two processors round apart)
  const seed = chips ? far % 61 : far;
  const x = (p[0] - n[4] * d) * f + seed, y = (p[1] - n[5] * d) * f + seed * 0.7, z = (p[2] - n[6] * d) * f - seed * 1.3;
  const noise = noise3(x, y, z) * 0.55 + noise3(x * 2.3 + 11.5, y * 2.3, z * 2.3) * 0.29 + noise3(x * 5.1, y * 5.1 + 7.5, z * 5.1) * 0.16;
  const mid = clamp01(noise * 1.6 - 0.3) * 2 - 1;
  const long = Math.max(-1, Math.min(1, (noise3(x * 0.21 + 31.7, y * 0.21, z * 0.21) - 0.5) * 3));
  const at = noise3(x * 4.3, y * 4.3 + 19.3, z * 4.3);
  const chip = smooth(0.72, 0.76, at) - smooth(0.72, 0.76, 1 - at);
  if (chips) {
    const v = n[2] - 2, percent = Math.floor(v);
    return chipped(raw, percent / 100, (v - percent) * 2, (Math.abs(n[1]) - 0.02) / 0.4, x, y, z, push);
  }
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
  const v = !(reach > 0) && !isChips(n) ? 0 : n[0] < 0 ? maskValue(reach, n, p, push) : smooth(n[0] - Math.abs(n[1]), n[0] + Math.abs(n[1]), maskValue(reach, n, p, push));
  return n[7] < 0 ? 1 - v : v;
}

export const SURFACE_MASK_WGSL = /* wgsl */ `
fn smBits(p: vec3i) -> u32 {
  var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u) ^ (bitcast<u32>(p.z) * 0xcb1ab31fu);
  h = (h ^ (h >> 13u)) * 0x5bd1e995u;
  h = (h ^ (h >> 15u)) * 0x27d4eb2du;
  return h ^ (h >> 16u);
}
fn smHash(p: vec3i) -> f32 { return f32(smBits(p) & 0xffffu) / 65535.0; }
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
  let bent = (smNoise(h * 0.7 + vec3f(seed + 19.7, 0.0, 0.0)) - 0.5) * 1.6 + w;
  let q = h + vec3f(bent, bent, -bent);
  let group = smoothstep(0.34, 0.6, smNoise(q * 0.45 + vec3f(seed + 3.3, 0.0, 0.0)));
  let broad = smoothstep(0.42 - soft, 0.72 + soft, smNoise(q * 1.15 + vec3f(seed, 0.0, 0.0)))
    * (0.45 + 0.55 * smoothstep(0.3, 0.7, smNoise(q * 0.8 + vec3f(71.3, 0.0, seed))));
  let thin = 0.7 * smoothstep(0.52 - soft, 0.78 + soft, smNoise(q * 2.9 + vec3f(seed, 7.5, 0.0)));
  let len = 0.12 + smoothstep(0.25, 0.75, smNoise(h * 1.35 + vec3f(31.7 + seed, 0.0, 0.0))) * (0.65 + 0.4 * a.z);
  let depth = 1.0 - clamp(reach / 0.75, 0.0, 1.0);
  let left = clamp(1.0 - depth / len, 0.0, 1.0);
  let gap = 0.45 + 0.55 * smoothstep(0.3, 0.55, smNoise(h * 2.0 + u * (d * f * 0.8) + vec3f(53.1, 0.0, seed)));
  let film = smoothstep(0.62, 1.0, reach) * (0.04 + 0.4 * smNoise(h * 0.9 + vec3f(11.5, seed, 0.0)));
  let run = min(1.0, 1.7 * max(broad, thin) * group * left * sqrt(left) * gap);
  return clamp((run + film * 0.5 * (1.0 - run)) * strength * 1.2 * (1.0 + push), 0.0, 1.0);
}
/** As cells in lib/surface-mask.ts. */
struct SmCell { d1: f32, d2: f32, r1: f32, r2: f32, s1: f32, to: vec3f }
fn smCells(p: vec3f) -> SmCell {
  let i = vec3i(floor(p - 0.5));
  var d1 = 9.0; var d2 = 9.0; var h1 = 0u; var h2 = 0u;
  var to = vec3f(0.0);
  for (var c = 0; c < 8; c++) {
    let at = i + vec3i(c & 1, (c >> 1u) & 1, c >> 2u);
    let h = smBits(at);
    let w = vec3f(at) + 0.2 + vec3f(f32(h & 255u), f32((h >> 8u) & 255u), f32((h >> 16u) & 255u)) / 255.0 * 0.6 - p;
    let d = dot(w, w);
    if (d < d1) { d2 = d1; h2 = h1; d1 = d; h1 = h; to = w; }
    else if (d < d2) { d2 = d; h2 = h; }
  }
  let g1 = h1 * 0x9e3779b1u;
  return SmCell(sqrt(d1), sqrt(d2), f32(g1 >> 16u) / 65535.0, f32((h2 * 0x9e3779b1u) >> 16u) / 65535.0, f32((g1 * 0x5bd1e995u) >> 16u) / 65535.0, to);
}
/** As chipped in lib/surface-mask.ts. */
fn smChipped(raw: f32, k: f32, b: f32, soft: f32, q: vec3f, push: f32) -> f32 {
  let at = clamp(raw, 0.0, 1.0) * (1.0 + push);
  let corner = clamp((raw - 1.0) / 0.45, 0.0, 1.0);
  let band = 0.5 + (at - (1.0 - k)) * 8.0;
  let wa = smNoise(q * 2.6 + vec3f(7.1, 0.0, 0.0)) - 0.5;
  let wb = smNoise(q * 2.6 + vec3f(0.0, 3.9, 17.3)) - 0.5;
  let fray = smNoise(q * 11.0 + vec3f(0.0, 5.5, 0.0)) - 0.5;
  let beside = at > 0.0 || corner > 0.0;
  var long = 0.0;
  if (beside) { long = smNoise(q * 0.55 + vec3f(31.7, 0.0, 0.0)); }
  let w = q + vec3f(wa, wb, wa - wb) * 0.3;
  let near = at + wa * 0.3 + fray * 0.1;
  let all = clamp((k - 0.6) / 0.4, 0.0, 1.0);
  let often = select(0.216 + (k - 0.6) * 1.96, k * 0.36, k < 0.6);
  let many = min(2.6, max(0.0, (long - 0.45) * 8.0));
  let clump = many + (1.0 - many) * all;
  let close = clamp((1.0 - k) / 0.4, 0.0, 1.0);
  var sizes = array<vec4f, 3>(${CHIPS.map((c) => `vec4f(${c.map((n) => n.toFixed(4)).join(', ')})`).join(', ')});
  var v = -1.0;
  for (var i = 0; i < 3; i++) {
    if (i == 1 && !beside) { continue; }
    let size = sizes[i];
    let freq = size.x;
    let c = smCells(w * freq + vec3f(f32(i) * 19.19, 0.0, 0.0));
    let p = often * size.y * clump;
    let on1 = c.r1 < p; let on2 = c.r2 < p;
    let rim = (c.d2 - c.d1) / 2.0 / freq / ${CHIP_RAMP};
    if ((on1 || on2) && at > 0.0) {
      let t = (size.z + (size.w - size.z) * (select(c.r2, c.r1, on1) / p)) * close;
      let side = select(0.5 - rim, select(0.5 + rim, 1.5, on2), on1);
      v = max(v, min(side, 0.5 + (near - t) * 6.0));
    }
    if (i == 1 && corner > 0.0) {
      let knocked = corner * (0.6 + 0.8 * long) * min(1.6, k / 0.6) + wa * 0.6 + wb * 0.3;
      v = max(v, 0.5 + (knocked - 0.3 - 0.5 * c.s1) * 4.0);
    }
    if (i == 2 && c.s1 < 0.012 * k * b) { v = max(v, 0.5 + (0.18 + 0.25 * c.r1 - c.d1) / freq / ${CHIP_RAMP}); }
    if (i == 0 && c.s1 > 1.0 - 0.07 * k * b) {
      let n = vec3f(c.r1, fract(c.r1 * 7.31), fract(c.r1 * 13.77)) - 0.5;
      let off = abs(dot(c.to, n)) / max(length(n), 1e-6);
      v = max(v, min(0.5 + (0.014 - off) / freq / ${CHIP_RAMP}, 0.5 + (0.6 - c.d1) * 8.0));
    }
  }
  var hair = 0.0;
  if (at > 0.6) { hair = 0.1 * min(2.0, k / 0.6) * smoothstep(0.54, 0.68, smNoise(q * 0.9 + vec3f(11.3, 23.9, 0.0))); }
  if (hair > 0.004) { v = max(v, 0.5 + (at - 1.0 + hair + fray * 0.08) * 14.0); }
  v = min(1.5, v) + fray * (0.25 + 1.8 * soft);
  return max(0.0, mix(min(1.5, band), v, smoothstep(0.0, 0.4, b)));
}
/** As maskValue in lib/surface-mask.ts: a, b = the term's two vec4. flecks 0 leaves the sharp chips out (for a smooth height). */
fn maskValue(raw: f32, a: vec4f, b: vec4f, p: vec3f, push: f32, flecks: f32) -> f32 {
  let chips = a.z >= 2.0 && a.x >= 0.0;
  var reach = raw;
  if (a.y < 0.0 && !chips) {
    let near = 1.0 - (1.0 - clamp(raw, 0.0, 1.0)) * (1.0 - clamp(raw, 0.0, 1.0));
    reach = smoothstep(0.12, 0.75, near * sqrt(near));
  }
  if (!(reach > 0.0) && !chips) { return 0.0; }
  if (a.x < 0.0) { return smRuns(reach, a, b, p, push); }
  let l2 = dot(b.xyz, b.xyz);
  var d = 0.0;
  if (l2 > 0.0) { d = dot(p, b.xyz) / sqrt(l2); }
  var seed = abs(b.w) * 17.13;
  if (chips) { seed = seed % 61.0; }
  let q = (p - b.xyz * d) * abs(a.w) + vec3f(seed, seed * 0.7, -seed * 1.3);
  if (chips) {
    let v = a.z - 2.0;
    let percent = floor(v);
    return smChipped(raw, percent / 100.0, (v - percent) * 2.0, (abs(a.y) - 0.02) / 0.4, q, push);
  }
  let n = smNoise(q) * 0.55 + smNoise(q * 2.3 + vec3f(11.5, 0.0, 0.0)) * 0.29 + smNoise(q * 5.1 + vec3f(0.0, 7.5, 0.0)) * 0.16;
  let mid = clamp(n * 1.6 - 0.3, 0.0, 1.0) * 2.0 - 1.0;
  let long = clamp((smNoise(q * 0.21 + vec3f(31.7, 0.0, 0.0)) - 0.5) * 3.0, -1.0, 1.0);
  let at = smNoise(q * 4.3 + vec3f(0.0, 19.3, 0.0));
  let chip = flecks * (smoothstep(0.72, 0.76, at) - smoothstep(0.72, 0.76, 1.0 - at));
  if (a.w < 0.0) { return reach + a.z * (mid + 0.6 * long + 0.25 * chip) * clamp(reach * 3.0, 0.0, 1.0) * clamp(1.0 - reach, 0.0, 1.0) + reach * push; }
  let cut = 1.0 - 0.65 * a.z * smoothstep(0.55, 0.68, smNoise(q * 1.7 + vec3f(5.2, 13.1, 2.9)));
  let waver = 1.0 + 0.45 * a.z * (smNoise(q * 3.1 + vec3f(41.3, 3.7, 0.0)) - 0.5);
  return reach * ((1.0 + a.z * (0.7 * mid + 0.25 * chip)) * (1.0 + 0.85 * a.z * long) * cut * waver + push);
}
/** As maskAmount in lib/surface-mask.ts. */
fn maskAmount(reach: f32, a: vec4f, b: vec4f, p: vec3f, push: f32) -> f32 {
  var v = 0.0;
  if (reach > 0.0 || (a.z >= 2.0 && a.x >= 0.0)) {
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
