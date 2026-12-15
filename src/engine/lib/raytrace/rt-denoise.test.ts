import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { toHalf } from '../sky';
import { RT_ACCUM_BYTES, RT_COVER_BYTES } from './rt-layout';
import { resolveAndDenoise, rtDenoiseAmount } from './rt-denoise';
import type { Gpu } from '../../gpu/gpu';

const T = { timeout: 120_000 };
const W = 64, H = 64;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  return e === 0 ? s * m * 2 ** -24 : s * (1 + m / 1024) * 2 ** (e - 15);
}

interface Scene {
  /** Mean radiance (grey) per pixel, noise sd per sample, normal / depth / albedo / coverage per pixel. */
  mean: (x: number, y: number) => number;
  noise: number;
  normal: (x: number, y: number) => [number, number, number];
  depth: (x: number, y: number) => number;
  albedo: (x: number, y: number) => number;
  cover: (x: number, y: number) => number;
}
const flat = (m: number, noise: number): Scene => ({ mean: () => m, noise, normal: () => [0, 0, 1], depth: () => 5, albedo: () => 0.5, cover: () => 1 });

async function setup(gpu: Gpu, sc: Scene, passes: number, seed = 1) {
  const r = rng(seed);
  const acc = new Float32Array(W * H * 4);
  const cover = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0, sq = 0;
    for (let p = 0; p < passes; p++) {
      const v = Math.max(0, sc.mean(x, y) + (r() - 0.5) * 2 * Math.sqrt(3) * sc.noise);
      sum += v; sq += v * v;
    }
    const o = (y * W + x) * 4;
    // the sum holds colour x coverage (a miss adds 0): scale by the coverage so the resolve divides it out again
    const cv = sc.cover(x, y);
    acc.set([sum * cv, sum * cv, sum * cv, sq * cv], o); // lum of a grey sample = the value
    cover[y * W + x] = passes * cv;
  }
  const buffer = gpu.createBuffer({ size: W * H * RT_ACCUM_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }, 'test accum');
  gpu.device.queue.writeBuffer(buffer, 0, acc);
  const coverBuf = gpu.createBuffer({ size: W * H * RT_COVER_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }, 'test cover');
  gpu.device.queue.writeBuffer(coverBuf, 0, cover);
  const mk = (f: (x: number, y: number) => number[]) => {
    const img = gpu.alloc(W, H, 1, 'rgba16float');
    const d = new Uint16Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y).forEach((v, i) => (d[(y * W + x) * 4 + i] = toHalf(v)));
    gpu.device.queue.writeTexture({ texture: img.texture }, d, { bytesPerRow: W * 8 }, [W, H]);
    return img;
  };
  const normalDepth = mk((x, y) => [...sc.normal(x, y), sc.depth(x, y)]);
  const albedo = mk((x, y) => [sc.albedo(x, y), sc.albedo(x, y), sc.albedo(x, y), sc.cover(x, y)]);
  return { accum: { buffer, cover: coverBuf, width: W, height: H }, guides: { normalDepth, albedo } };
}

const srgb = (c: number) => { const x = Math.min(1, Math.max(0, c)); return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055; };
const sd = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
const red = (px: Uint8ClampedArray, x: number, y: number) => px[(y * W + x) * 4];

describe('rt-denoise', () => {
  it('filter strength fades with passes and is zero from 256', () => {
    expect(rtDenoiseAmount(1)).toBe(1);
    expect(rtDenoiseAmount(16)).toBe(1);
    expect(rtDenoiseAmount(64)).toBeGreaterThan(rtDenoiseAmount(128));
    expect(rtDenoiseAmount(256)).toBe(0);
    expect(rtDenoiseAmount(1000)).toBe(0);
    expect(rtDenoiseAmount(16, 0)).toBe(0);
  });

  it('a flat picture is unchanged (colour back from albedo, sRGB curve, opaque), depth in raster convention', T, async () => {
    const gpu = await testGpu();
    gpu.begin('rt-denoise flat');
    const s = await setup(gpu, flat(0.1, 0), 16);
    const { image, depth } = resolveAndDenoise(gpu.facade(), s.accum, s.guides, 16, { sky: false });
    const px = await gpu.read(image, false);
    const want = Math.round(srgb(0.1) * 255); // radiance 0.1 = albedo 0.5 x irradiance 0.2
    for (let i = 0; i < W * H; i++) {
      expect(Math.abs(px[i * 4] - want)).toBeLessThanOrEqual(1);
      expect(px[i * 4 + 3]).toBe(255);
    }
    const d = await gpu.readFloat(depth);
    expect(fromHalf(d[0])).toBeCloseTo(5, 1);
    expect(fromHalf(d[1])).toBeCloseTo(5, 1);
    expect(fromHalf(d[3])).toBe(1);
    gpu.destroyBuffer(s.accum.buffer);
    gpu.destroyBuffer(s.accum.cover);
    gpu.end();
  });

  it('grain on a flat area drops at least 4x', T, async () => {
    const gpu = await testGpu();
    gpu.begin('rt-denoise grain');
    const s = await setup(gpu, flat(0.3, 0.3), 16, 7);
    const raw = await gpu.read(resolveAndDenoise(gpu.facade(), s.accum, s.guides, 16, { sky: false, strength: 0 }).image, false);
    const den = await gpu.read(resolveAndDenoise(gpu.facade(), s.accum, s.guides, 16, { sky: false }).image, false);
    const region = (px: Uint8ClampedArray) => { const v: number[] = []; for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) v.push(red(px, x, y)); return v; };
    const a = sd(region(raw)), b = sd(region(den));
    expect(a).toBeGreaterThan(8);
    expect(a / Math.max(b, 0.01)).toBeGreaterThanOrEqual(4);
    gpu.destroyBuffer(s.accum.buffer);
    gpu.destroyBuffer(s.accum.cover);
    gpu.end();
  });

  it('an edge in the guides keeps 90 % of its contrast', T, async () => {
    const gpu = await testGpu();
    gpu.begin('rt-denoise edge');
    const sc: Scene = { ...flat(0, 0.05), mean: (x) => (x < W / 2 ? 0.1 : 0.5), normal: (x) => (x < W / 2 ? [0, 0, 1] : [1, 0, 0]) };
    const s = await setup(gpu, sc, 16, 3);
    const px = await gpu.read(resolveAndDenoise(gpu.facade(), s.accum, s.guides, 16, { sky: false }).image, false);
    const lo = Math.round(srgb(0.1) * 255), hi = Math.round(srgb(0.5) * 255);
    let l = 0, h = 0, n = 0;
    for (let y = 16; y < 48; y++) { l += red(px, W / 2 - 1, y); h += red(px, W / 2, y); n++; }
    expect((h - l) / n).toBeGreaterThanOrEqual(0.9 * (hi - lo));
    gpu.destroyBuffer(s.accum.buffer);
    gpu.destroyBuffer(s.accum.cover);
    gpu.end();
  });

  it('256 passes returns the plain average, and a missing sky gives transparent sky when not shown behind', T, async () => {
    const gpu = await testGpu();
    gpu.begin('rt-denoise 256');
    const sc: Scene = { ...flat(0.3, 0.2), cover: (x) => (x < W / 2 ? 1 : 0), depth: (x) => (x < W / 2 ? 5 : 0), albedo: (x) => (x < W / 2 ? 0.5 : 0) };
    const s = await setup(gpu, sc, 256, 11);
    const a = await gpu.read(resolveAndDenoise(gpu.facade(), s.accum, s.guides, 256, { sky: false }).image, false);
    const b = await gpu.read(resolveAndDenoise(gpu.facade(), s.accum, s.guides, 256, { sky: false, strength: 0 }).image, false);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a[(10 * W + 5) * 4 + 3]).toBe(255);
    expect(a[(10 * W + 60) * 4 + 3]).toBe(0);
    const { depth } = resolveAndDenoise(gpu.facade(), s.accum, s.guides, 256, { sky: false });
    const d = await gpu.readFloat(depth);
    expect(d[(10 * W + 60) * 4 + 3]).toBe(0);
    gpu.destroyBuffer(s.accum.buffer);
    gpu.destroyBuffer(s.accum.cover);
    gpu.end();
  });
});
