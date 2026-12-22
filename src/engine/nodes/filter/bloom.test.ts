import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';

const lamp = (w: number, h: number) => (x: number, y: number): [number, number, number, number] =>
  Math.hypot(x / w - 0.5, y / h - 0.5) < 0.1 ? [255, 255, 255, 255] : [30, 30, 30, 255];

it('bloom spreads light from bright areas onto dark neighbours', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, lamp(64, 64));
  const px = await t.pixels((await t.run('bloom', { radius: 6, intensity: 1 }, { image: src })).image as never);
  expect(px.at(32 + 10, 32)[0]).toBeGreaterThan(60); // was 30
  expect(px.at(32, 32)[0]).toBe(255);
  expect(px.at(2, 2)[0]).toBeLessThan(50);
});

it('bloom lights up transparent surroundings of a bright sprite and keeps far alpha at 0', async () => {
  const t = await harness();
  const src = t.fromFn(64, 64, (x, y) => (Math.hypot(x - 32, y - 32) < 5 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
  const px = await t.pixels((await t.run('bloom', { radius: 4, intensity: 1.5 }, { image: src })).image as never);
  expect(px.at(32 + 8, 32)[3]).toBeGreaterThan(5);
  expect(px.at(0, 0)[3]).toBe(0);
});

it('bloom with no intensity returns the input; radius scales with resolution', async () => {
  const t = await harness();
  const src = t.solid(8, 8, [255, 255, 255, 255]);
  expect((await t.run('bloom', { intensity: 0 }, { image: src })).image).toBe(src);
  expect(await resolutionDiff(t, 'bloom', { radius: 4, intensity: 1 }, lamp)).toBeLessThan(6);
});

it('a picture wired into Glow color tints each glow with the picture under it', async () => {
  const t = await harness();
  const lamps = (x: number, y: number): [number, number, number, number] => (Math.hypot(x - 16, y - 32) < 4 || Math.hypot(x - 48, y - 32) < 4 ? [255, 255, 255, 255] : [20, 20, 20, 255]);
  const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const px = await t.pixels((await t.run('bloom', { radius: 8, intensity: 3 }, { image: t.fromFn(64, 64, lamps), tint: pic })).image as never);
  const l = px.at(16 + 7, 32);
  const r = px.at(48 + 7, 32);
  expect(l[0]).toBeGreaterThan(l[2] + 30);
  expect(r[2]).toBeGreaterThan(r[0] + 30);
});

it('bloom stays within 9 passes at 960 x 540 (no blur-up copies; a small downscale before each wide blur)', async () => {
  const t = await harness();
  const gpu = t.gpu as any;
  const src = t.fromFn(960, 540, lamp(960, 540));
  const before = gpu.stats().objects.submits;
  await t.pixels((await t.run('bloom', {}, { image: src })).image as never);
  expect(gpu.stats().objects.submits - before).toBeLessThanOrEqual(9);
});
