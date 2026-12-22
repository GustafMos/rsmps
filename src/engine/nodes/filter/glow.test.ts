import { expect, it } from 'vitest';
import { harness } from '../../testing';

const sprite = (w: number, h: number) => (x: number, y: number): [number, number, number, number] =>
  Math.hypot(x / w - 0.5, y / h - 0.5) < 0.12 ? [255, 120, 40, 255] : [0, 0, 0, 0];
const square = (w: number, h: number) => (x: number, y: number): [number, number, number, number] =>
  Math.abs(x / w - 0.5) < 0.15 && Math.abs(y / h - 0.5) < 0.15 ? [255, 255, 255, 255] : [20, 20, 20, 255];

it('a see-through sprite gets a halo outside and keeps its inside (auto and shape)', async () => {
  const t = await harness();
  const src = t.fromFn(96, 96, sprite(96, 96));
  for (const from of ['auto', 'shape']) {
    const px = await t.pixels((await t.run('glow', { from, size: 6 }, { image: src })).image as never);
    expect(px.at(48 + 14, 48)[3]).toBeGreaterThan(10);
    expect(px.at(0, 0)[3]).toBe(0);
    expect(px.at(48, 48)).toEqual([255, 120, 40, 255]);
  }
});

it('an opaque picture glows along edges in auto', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, square(64, 64));
  const px = await t.pixels((await t.run('glow', { size: 4, strength: 2 }, { image: src })).image as never);
  expect(px.at(32 + 11, 32)[0]).toBeGreaterThan(40); // just outside the square, was 20
  expect(Math.abs(px.at(2, 2)[0] - 20)).toBeLessThan(4); // flat and far
});

it('One color tints the halo', async () => {
  const t = await harness();
  const src = t.fromFn(96, 96, (x, y) => (Math.hypot(x - 48, y - 48) < 8 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const px = await t.pixels((await t.run('glow', { size: 5, colorFrom: 'pick', color: [0, 0, 1, 1] }, { image: src })).image as never);
  const c = px.at(48 + 12, 48);
  expect(c[3]).toBeGreaterThan(10);
  expect(c[2]).toBeGreaterThan(c[0] + 5);
});

it('no strength returns the input', async () => {
  const t = await harness();
  const src = t.solid(8, 8, [255, 255, 255, 255]);
  expect((await t.run('glow', { strength: 0 }, { image: src })).image).toBe(src);
});

it('size scales with resolution (the halo covers the same part of the picture)', async () => {
  const t = await harness();
  const alpha = async (n: number, unit: number) => {
    const src = t.fromFn(n, n, sprite(n, n), unit);
    const px = await t.pixels((await t.run('glow', { size: 4, strength: 1 }, { image: src })).image as never);
    const k = n / 32; // average k x k blocks so both sizes are compared at 32 samples
    return Array.from({ length: 32 }, (_, i) => {
      let m = 0;
      for (let dx = 0; dx < k; dx++) for (let dy = 0; dy < k; dy++) m += px.at(i * k + dx, n / 2 - 8 * k + dy)[3];
      return m / (k * k);
    });
  };
  const a = await alpha(32, 1);
  const b = await alpha(64, 2);
  const diff = a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
  expect(diff).toBeLessThan(6);
});

it('a picture wired into Glow color paints the halo pixel by pixel', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, (x, y) => (Math.hypot(x - 32, y - 32) < 20 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = await t.run('glow', { from: 'shape', size: 6, colorFrom: 'pick' }, { image: src, color: pic });
  const px = await t.pixels(out.image as never);
  const l = px.at(9, 32);
  const r = px.at(55, 32);
  expect(l[0]).toBeGreaterThan(l[2] + 20);
  expect(r[2]).toBeGreaterThan(r[0] + 20);
});

it('glow stays within 11 passes at 960 x 540 in Automatic (includes a small downscale before each wide blur)', async () => {
  const t = await harness();
  const gpu = t.gpu as any;
  const src = t.fromFn(960, 540, (x, y) => (Math.hypot(x - 480, y - 270) < 60 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const before = gpu.stats().objects.submits;
  await t.pixels((await t.run('glow', {}, { image: src })).image as never);
  expect(gpu.stats().objects.submits - before).toBeLessThanOrEqual(11);
});
