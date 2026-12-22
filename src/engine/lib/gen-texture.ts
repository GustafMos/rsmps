/**
 * The texture makers (Texture Noise / Tiles / Wave / Weave / Scratches): pictures that WRAP on all four sides. One WGSL lib of periodic
 * noise: every lattice index is taken modulo a whole number of cells before it is hashed (integers, so every GPU agrees), and every
 * pattern is a function of uv with period 1. `turns` rotates the lattice gradients / moves the cell points, so whole turns loop exactly.
 */
import type { ImageValue } from '../types';

export const TEX_RESOLUTIONS = [
  { value: '512', label: '512' },
  { value: '1024', label: '1024' },
  { value: '2048', label: '2048' },
] as const;

export const TEX_SIZE_PARAM = { type: 'enum', default: '1024', label: 'Resolution', aka: ['size', 'pixels'] as string[], options: TEX_RESOLUTIONS, hint: 'Square, whatever the canvas is.' } as const;
export const TEX_SEED_PARAM = { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' } as const;
export const TEX_EVOLUTION_PARAM = { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Evolution', hint: '0 = still. Per loop it is whole cycles, so it loops exactly; or per second.' } as const;

export const texSize = (size: string): { width: number; height: number; unit: number } => {
  const n = Number(size) || 1024;
  return { width: n, height: n, unit: 1 };
};
export type TexOut = ImageValue;

export const TEX_WGSL = /* wgsl */ `
fn tw(i: i32, n: i32) -> i32 { return ((i % n) + n) % n; }
fn th(x: i32, y: i32, s: i32) -> f32 {
  var h = (u32(x) * 0x8da6b343u) ^ (u32(y) * 0xd8163841u) ^ (u32(s) * 0xcb1ab31fu);
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  h = h ^ (h >> 16u);
  return f32(h >> 8u) / 16777216.0;
}
/** Gradient noise, about -1..1, repeating every per cells. p = uv * per. */
fn tgn(p: vec2f, per: vec2i, s: i32, turns: f32) -> f32 {
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var v: array<f32, 4>;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let x = tw(i.x + o.x, per.x);
    let y = tw(i.y + o.y, per.y);
    let h = th(x, y, s);
    let a = (h + select(-turns, turns, th(x, y, s + 7717) > 0.5)) * TAU;
    v[k] = dot(vec2f(cos(a), sin(a)), f - vec2f(o));
  }
  return mix(mix(v[0], v[1], w.x), mix(v[2], v[3], w.x), w.y) * 1.414;
}
/** Smooth value noise 0..1 of the same lattice. */
fn tvn(p: vec2f, per: vec2i, s: i32) -> f32 {
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let w = f * f * (3.0 - 2.0 * f);
  var v: array<f32, 4>;
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    v[k] = th(tw(i.x + o.x, per.x), tw(i.y + o.y, per.y), s);
  }
  return mix(mix(v[0], v[1], w.x), mix(v[2], v[3], w.x), w.y);
}
/** Fractal gradient noise at uv, about -1..1. base = cells across at the first octave. Octaves finer than a texel are left out. */
fn tfbm(uv: vec2f, base: vec2i, oct: i32, gain: f32, s: i32, turns: f32) -> f32 {
  var per = base;
  var amp = 1.0;
  var sum = 0.0;
  var norm = 0.0;
  for (var o = 0; o < oct; o++) {
    if (o > 0 && f32(max(per.x, per.y)) * 2.0 > u.size.x) { break; }
    sum += amp * tgn(uv * vec2f(per), per, s + o * 101, turns);
    norm += amp;
    amp *= gain;
    per *= 2;
  }
  return sum / max(norm, 1e-6);
}
struct TCell { f1: f32, f2: f32, id: f32 }
/** Cells: distance to the nearest and second nearest feature point, in cells. p = uv * per. */
fn tcells(p: vec2f, per: vec2i, s: i32, turns: f32) -> TCell {
  let i = vec2i(floor(p));
  let f = p - floor(p);
  var r = TCell(9.0, 9.0, 0.0);
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let cx = tw(i.x + x, per.x);
      let cy = tw(i.y + y, per.y);
      let a = (th(cx, cy, s + 3) + turns) * TAU;
      let j = vec2f(th(cx, cy, s), th(cx, cy, s + 1)) * 0.66 + 0.17 + vec2f(cos(a), sin(a)) * 0.07;
      let d = length(vec2f(f32(x), f32(y)) + j - f);
      if (d < r.f1) { r.f2 = r.f1; r.f1 = d; r.id = th(cx, cy, s + 2); } else if (d < r.f2) { r.f2 = d; }
    }
  }
  return r;
}
/** A warp of uv by periodic noise: the result still repeats. */
fn twarp(uv: vec2f, base: vec2i, amount: f32, oct: i32, s: i32, turns: f32) -> vec2f {
  if (amount <= 0.0) { return uv; }
  return uv + vec2f(tfbm(uv, base, oct, 0.55, s + 911, turns), tfbm(uv, base, oct, 0.55, s + 1823, turns)) * amount;
}
`;
