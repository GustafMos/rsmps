import { describe, expect, it } from 'vitest';
import { MAX_PARTICLES, MAX_PARTICLES_LIGHT, particleGrid, scatterStride } from '../../lib/particle-reveal';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

const T = 120_000;
const picture = (x: number, y: number): [number, number, number, number] => [40 + ((x * 7) % 200), 30 + ((y * 9) % 200), 220 - ((x + y) % 150), 255];
const sprite = (x: number, y: number): [number, number, number, number] => (Math.hypot(x - 48, y - 27) < 14 ? [250, 180, 40, 255] : [0, 0, 0, 0]);

async function setup() {
  const t = await harness();
  const run = async (params: Record<string, unknown>, inputs: Record<string, ImageValue>, seconds = 0) =>
    t.pixels((await t.run('particle-reveal', params, inputs, { seconds, project: { duration: 4, loop: true } })).image as ImageValue);
  return { t, run, src: t.fromFn(96, 54, picture) };
}
const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

describe('particle-reveal', () => {
  it('Amount 1 is exactly the picture, also with From and depth wired', async () => {
    const { t, run, src } = await setup();
    const want = (await t.pixels(src)).data;
    const from = t.solid(96, 54, [10, 200, 30, 255]);
    const depth = t.solid(96, 54, [128, 128, 128, 255]);
    for (const look of ['cloud', 'discs']) {
      expect((await run({ amount: 1, look }, { image: src })).data).toEqual(want);
      expect((await run({ amount: 1, look }, { image: src, from, depth })).data).toEqual(want);
    }
  }, T);

  it('Amount 0 is nothing without From, and exactly the From picture with it (filled like Morph)', async () => {
    const { t, run, src } = await setup();
    expect((await run({ amount: 0 }, { image: src })).data.every((v) => v === 0)).toBe(true);
    const same = t.fromFn(96, 54, (x, y) => picture(y, x));
    expect((await run({ amount: 0 }, { image: src, from: same })).data).toEqual((await t.pixels(same)).data);
    // another shape: the same crop as Morph / Transition at progress 0.000001 (its B, filled)
    const wide = t.fromFn(64, 64, (x, y) => picture(x, y));
    const got = await run({ amount: 0 }, { image: src, from: wide });
    const b = await t.pixels((await t.run('transition', { mode: 'crossfade', progress: 1 }, { a: src, b: wide })).image as ImageValue);
    expect([got.width, got.height]).toEqual([96, 54]);
    expect(diff(got.data, b.data)).toBeLessThan(1);
  }, T);

  it('a see-through picture makes no particles where it is empty', async () => {
    const { t, run } = await setup();
    const empty = t.solid(96, 54, [0, 0, 0, 0]);
    for (const amount of [0.3, 0.6, 0.9]) expect((await run({ amount }, { image: empty })).data.every((v) => v === 0)).toBe(true);
    const s = t.fromFn(96, 54, sprite);
    const px = await run({ amount: 0.97, spread: 0 }, { image: s });
    expect(px.at(2, 2)[3]).toBe(0);
    expect(px.at(48, 27)[3]).toBeGreaterThan(240);
  }, T);

  it('the same frame twice is identical, the loop closes and the loose particles move', async () => {
    const { run, src } = await setup();
    for (const look of ['cloud', 'discs']) {
      const p = { amount: 0.4, look };
      const a = await run(p, { image: src }, 0);
      expect((await run(p, { image: src }, 0)).data).toEqual(a.data);
      expect(diff((await run(p, { image: src }, 4)).data, a.data)).toBeLessThan(0.05);
      expect(diff((await run(p, { image: src }, 4 / 3)).data, a.data)).toBeGreaterThan(0.3);
    }
  }, T);

  it('halfway is far from both the empty picture and the whole one, and there is no hole when nearly done', async () => {
    const { t, run, src } = await setup();
    const want = (await t.pixels(src)).data;
    const half = (await run({ amount: 0.5 }, { image: src })).data;
    expect(diff(half, want)).toBeGreaterThan(3);
    expect(diff(half, new Uint8ClampedArray(half.length))).toBeGreaterThan(20);
    for (const look of ['cloud', 'discs']) {
      const late = await run({ amount: 0.95, look }, { image: src });
      let low = 255;
      for (let i = 3; i < late.data.length; i += 4) low = Math.min(low, late.data[i]);
      expect(low).toBeGreaterThan(225);
    }
  }, T);

  it('never draws more than the most particles, fewer on a light device', () => {
    for (const [w, h] of [[1920, 1080], [2048, 2048], [8192, 512], [33, 17]]) {
      for (const size of [0.25, 1, 6]) {
        expect(particleGrid(w, h, size, false).count).toBeLessThanOrEqual(MAX_PARTICLES);
        expect(particleGrid(w, h, size, true).count).toBeLessThanOrEqual(MAX_PARTICLES_LIGHT);
      }
    }
    expect(particleGrid(2048, 2048, 0.25, false).count).toBeGreaterThan(MAX_PARTICLES * 0.9);
    expect(particleGrid(1920, 1080, 1, false).cols).toBe(220);
    for (const n of [1, 2, 7919, 15838, 60000]) {
      const stride = scatterStride(n);
      expect(new Set(Array.from({ length: n }, (_, i) => (i * stride) % n)).size).toBe(n);
    }
  });
});
