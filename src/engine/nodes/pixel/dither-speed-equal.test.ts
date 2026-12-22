/** The faster ordered / palette-blend / nearest shader must give the same bytes as the straightforward one it replaced (kept here as the reference). */
import { describe, expect, it } from 'vitest';
import { thresholdMatrix, algorithmFamily } from '../../lib/pixel-dither-data';
import type { DitherSpace, Rgb } from '../../lib/pixel-color';
import { PALETTE_WGSL, SPACE_INDEX, clampPalette, matrixTexture, paletteTexture } from '../../lib/pixel-gpu';
import { runWithPalettes } from '../../lib/pixel-test-utils';
import { harness, type Harness } from '../../testing';
import type { ImageValue, NodeGpu } from '../../types';

const REFERENCE = /* wgsl */ `
${PALETTE_WGSL}

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

fn threshold(cell: vec2i) -> f32 {
  if (i32(u.kind) == 1) {
    let h = pcg(pcg(u32(cell.x) + 0x9e3779b9u * u32(u.seed + 1.0)) + u32(cell.y));
    return (f32(h >> 8u) + 0.5) / 16777216.0;
  }
  let mw = i32(u.matW);
  let mh = i32(u.matH);
  return textureLoad(mat, vec2i(cell.x % mw, cell.y % mh), 0).r;
}

fn clampWork(c: vec3f) -> vec3f {
  if (i32(u.colorSpace) == 0) { return vec3f(clamp(c.x, 0.0, 1.0), clamp(c.yz, vec2f(-0.5), vec2f(0.5))); }
  return clamp(c, vec3f(0.0), vec3f(1.0));
}

fn knoll(tgt: vec3f, t: f32) -> i32 {
  var cand: array<i32, 16>;
  var err = vec3f(0.0);
  for (var i = 0; i < 16; i++) {
    let q = nearestIdx(clampWork(tgt + err * u.strength));
    cand[i] = q;
    err += tgt - palSpace(q);
  }
  for (var i = 1; i < 16; i++) {
    let v = cand[i];
    let k = palKey(v);
    var j = i - 1;
    loop {
      if (j < 0) { break; }
      if (palKey(cand[j]) <= k) { break; }
      cand[j + 1] = cand[j];
      j = j - 1;
    }
    cand[j + 1] = v;
  }
  return cand[clamp(i32(floor(t * 16.0)), 0, 15)];
}

fn yliluoma(tgt: vec3f, t: f32) -> i32 {
  let n = i32(u.palCount);
  var ids = array<i32, 4>(0, 0, 0, 0);
  var ds = array<f32, 4>(1e30, 1e30, 1e30, 1e30);
  for (var i = 0; i < n; i++) {
    let d = spaceDist(tgt, palSpace(i));
    if (d < ds[3]) {
      ds[3] = d;
      ids[3] = i;
      var j = 3;
      loop {
        if (j == 0) { break; }
        if (ds[j - 1] <= ds[j]) { break; }
        let td = ds[j - 1]; ds[j - 1] = ds[j]; ds[j] = td;
        let ti = ids[j - 1]; ids[j - 1] = ids[j]; ids[j] = ti;
        j = j - 1;
      }
    }
  }
  let m = min(4, n);
  var wv = vec3f(0.3, 0.59, 0.11);
  if (i32(u.colorSpace) == 0) { wv = vec3f(1.0, 1.6, 1.6); }
  var bestErr = 1e30;
  var bestA = ids[0];
  var bestB = ids[0];
  var bestR = 0.0;
  for (var a = 0; a < m; a++) {
    for (var b = a + 1; b < m; b++) {
      let pa = palSpace(ids[a]);
      let pb = palSpace(ids[b]);
      let v = pb - pa;
      let denom = max(dot(wv * v, v), 1e-9);
      let r = clamp(dot(wv * (tgt - pa), v) / denom, 0.0, 1.0);
      let e = spaceDist(tgt, pa + v * r) + 0.08 * spaceDist(pa, pb);
      if (e < bestErr) { bestErr = e; bestA = ids[a]; bestB = ids[b]; bestR = r; }
    }
  }
  var lo = bestA;
  var hi = bestB;
  var ratio = bestR;
  if (palKey(bestA) > palKey(bestB)) { lo = bestB; hi = bestA; ratio = 1.0 - bestR; }
  let soft = mix(step(0.5, ratio), ratio, u.strength);
  if (t < soft) { return hi; }
  return lo;
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  if (s.a <= 0.0001) { return s; }
  let tgt = toSpace(s.rgb / s.a);
  let kind = i32(u.kind);
  var idx = 0;
  if (kind == 2) {
    idx = nearestIdx(tgt);
  } else {
    let t = threshold(vec2i(floor(px / u.scale)));
    if (kind == 3) { idx = yliluoma(tgt, t); } else { idx = knoll(tgt, t); }
  }
  return premul(vec4f(palSrgb(idx), s.a));
}
`;

interface Case { algorithm: string; colorSpace: DitherSpace; strength: number; colors: Rgb[]; scale?: number }

function reference(t: Harness, src: ImageValue, c: Case): ImageValue {
  const colors = clampPalette(c.colors);
  const family = algorithmFamily(c.algorithm);
  const matrix = thresholdMatrix(c.algorithm);
  const kind = family === 'none' ? 2 : c.algorithm === 'white-noise' ? 1 : c.algorithm === 'yliluoma' ? 3 : 0;
  const mat = matrix ? matrixTexture(t.gpu as unknown as NodeGpu, matrix.width, matrix.height, matrix.data) : matrixTexture(t.gpu as unknown as NodeGpu, 1, 1, new Float32Array([0.5]));
  return t.gpu.pass({
    label: 'dither-reference',
    size: src,
    textures: { src, pal: paletteTexture(t.gpu as unknown as NodeGpu, colors, c.colorSpace), mat: { texture: mat.texture } },
    uniforms: { palCount: colors.length, colorSpace: SPACE_INDEX[c.colorSpace], strength: c.strength, scale: c.scale ?? 1, kind, matW: mat.width, matH: mat.height, seed: 0 },
    wgsl: REFERENCE,
  });
}

/** Repeatable palette of byte-exact colours. From 4 colours up it holds a duplicate, so sorting ties occur. */
function palette(n: number): Rgb[] {
  let s = 7 + n;
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24;
  const out: Rgb[] = [];
  for (let i = 0; i < n; i++) out.push([next() / 255, next() / 255, next() / 255]);
  if (n >= 4) out[n - 1] = out[1];
  return out;
}

const SPACES: DitherSpace[] = ['oklab', 'linear', 'srgb'];
const ALGORITHMS = ['bayer-4', 'bayer-8', 'blue-noise', 'white-noise', 'yliluoma', 'threshold'];
const SIZES = [2, 4, 5, 13, 16, 33, 40, 64, 65];

async function compare(t: Harness, img: ImageValue, cases: Case[]): Promise<string[]> {
  const problems: string[] = [];
  for (const c of cases) {
    const got = await t.pixels(await runWithPalettes(t, 'dither', { algorithm: c.algorithm, colorSpace: c.colorSpace, strength: c.strength, scale: c.scale ?? 1 }, img, { palette: c.colors }));
    const want = await t.pixels(reference(t, img, c));
    let max = 0;
    for (let i = 0; i < want.data.length; i++) max = Math.max(max, Math.abs(got.data[i] - want.data[i]));
    if (max > 0 || got.data.length !== want.data.length) problems.push(`${c.algorithm} ${c.colorSpace} ${c.strength} ${c.colors.length} colours: max diff ${max}`);
  }
  return problems;
}

/** Colour ramps with noise, dark/bright extremes and fully and partly transparent areas. */
const source = (t: Harness) =>
  t.fromFn(96, 64, (x, y) => {
    const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3;
    if (y >= 48) return x < 48 ? [(x * 5) & 255, (x * 5) & 255, (x * 5) & 255, 255] : [h & 255, (h >> 8) & 255, (h >> 16) & 255, 255];
    const a = x < 8 ? 0 : x < 24 ? (y * 5) & 255 : 255;
    return [Math.round((x * 255) / 95), Math.round((y * 255) / 47), h % 256, a];
  });

describe('dither: same bytes as the reference shader', () => {
  it('every algorithm with every palette size', async () => {
    const t = await harness();
    const cases: Case[] = [];
    let i = 0;
    for (const algorithm of ALGORITHMS)
      for (const n of SIZES) {
        cases.push({ algorithm, colorSpace: SPACES[i % 3], strength: i % 2 ? 0.5 : 1, colors: palette(n) });
        i++;
      }
    expect(await compare(t, source(t), cases)).toEqual([]);
  }, 300000);

  it('every colour space and strength, small and large palettes, pattern scale', async () => {
    const t = await harness();
    const cases: Case[] = [];
    for (const colorSpace of SPACES)
      for (const strength of [1, 0.5])
        for (const n of [16, 33]) cases.push({ algorithm: 'bayer-4', colorSpace, strength, colors: palette(n) });
    cases.push({ algorithm: 'bayer-4', colorSpace: 'oklab', strength: 1, colors: palette(32), scale: 2 });
    cases.push({ algorithm: 'dots', colorSpace: 'oklab', strength: 1, colors: palette(1) });
    cases.push({ algorithm: 'bayer-4', colorSpace: 'linear', strength: 0.5, colors: palette(100) });
    cases.push({ algorithm: 'yliluoma', colorSpace: 'oklab', strength: 1, colors: palette(100) });
    cases.push({ algorithm: 'yliluoma', colorSpace: 'srgb', strength: 1, colors: palette(3) });
    cases.push({ algorithm: 'bayer-4', colorSpace: 'srgb', strength: 0, colors: [[0, 0, 0], [1 / 255, 1 / 255, 1 / 255], [1, 1, 1]] });
    expect(await compare(t, source(t), cases)).toEqual([]);
  }, 300000);
});
