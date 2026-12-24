import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { resolutionDiff } from '../../lib/fx-testutil';

type Rgba = [number, number, number, number];
const photo = (w: number, h: number) => (x: number, y: number): Rgba => {
  const d = Math.hypot(x - w / 2, y - h / 2) / (w * 0.3);
  const v = d < 1 ? Math.round(230 - 180 * (x / w)) : 8;
  return [v, v, v, 255];
};

describe('carrier-loss', () => {
  it('changes the picture, the same way every time for a seed', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, photo(96, 96));
    const a = (await t.run('carrier-loss', { seed: 4 }, { image: src })).image as never;
    const b = (await t.run('carrier-loss', { seed: 4 }, { image: src })).image as never;
    const c = (await t.run('carrier-loss', { seed: 5 }, { image: src })).image as never;
    expect(await t.diff(src, a)).toBeGreaterThan(5);
    expect(await t.diff(a, b)).toBe(0);
    expect(await t.diff(a, c)).toBeGreaterThan(0);
    expect((await t.run('carrier-loss', { damage: 0 }, { image: src })).image).toBeTruthy();
  });

  it('light areas stay cleaner than half tones', async () => {
    const t = await harness();
    const spread = async (v: number) => {
      const px = await t.pixels((await t.run('carrier-loss', { tears: 0 }, { image: t.solid(96, 96, [v, v, v, 255]) })).image as never);
      const vals: number[] = [];
      for (let y = 24; y < 72; y++) for (let x = 24; x < 72; x++) vals.push(px.at(x, y)[0]);
      const mean = vals.reduce((s, n) => s + n, 0) / vals.length;
      return vals.reduce((s, n) => s + (n - mean) ** 2, 0) / vals.length;
    };
    expect(await spread(255)).toBeLessThan((await spread(115)) * 0.5);
  });

  it('blue leaks over the dark next to a white shape', async () => {
    const t = await harness();
    const src = t.fromFn(96, 96, (x, y) => (x > 24 && x < 72 && y > 40 && y < 72 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const px = await t.pixels((await t.run('carrier-loss', { tears: 0 }, { image: src })).image as never);
    let blue = 0;
    let red = 0;
    for (let x = 28; x < 68; x++) for (let y = 32; y < 38; y++) { red += px.at(x, y)[0]; blue += px.at(x, y)[2]; }
    expect(blue / 240).toBeGreaterThan(red / 240 + 10);
  });

  it('transparent input stays transparent', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('carrier-loss', {}, { image: t.fromFn(48, 48, () => [0, 0, 0, 0]) })).image as never);
    for (const [x, y] of [[4, 4], [24, 24], [40, 12]]) expect(px.at(x, y)[3]).toBe(0);
  });

  it('rate 0 holds a still picture; a rate repeats with the loop', async () => {
    const t = await harness();
    const src = t.fromFn(64, 64, photo(64, 64));
    const project = { fps: 10, duration: 1.2, loop: true, width: 64, height: 64, referenceSide: 64 };
    const at = async (rate: number, seconds: number) => (await t.run('carrier-loss', { rate }, { image: src }, { seconds, project })).image as never;
    expect(await t.diff(await at(0, 0), await at(0, 0.7))).toBe(0);
    expect(await t.diff(await at(15, 0), await at(15, 0.7))).toBeGreaterThan(0);
    const r = await t.loopCheck('carrier-loss', { rate: 3.7 }, { image: src }, { frames: 12, size: 64, exact: true });
    expect(r.motion).toBeGreaterThan(0);
    expect(r.exactDiff).toBe(0);
  });

  it('gives about the same picture at 2x with unit 2', async () => {
    const t = await harness();
    const d = await resolutionDiff(t, 'carrier-loss', { lines: 120, tears: 0 }, (w, h) => photo(w, h), 128);
    expect(d).toBeLessThan(10);
  });
});
