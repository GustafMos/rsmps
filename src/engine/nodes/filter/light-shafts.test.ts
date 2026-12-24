import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

describe('Light Shafts', () => {
  it('only adds light, mostly near the light, and Amount 0 changes nothing', async () => {
    const t = await harness();
    const grey = t.solid(128, 128, [90, 90, 90, 255]);
    const same = (await t.run('light-shafts', { amount: 0 }, { image: grey })).image as ImageValue;
    expect(await t.diff(same, grey)).toBe(0);
    const lit = await t.pixels((await t.run('light-shafts', { amount: 1, at: [0.9, 0.1], length: 0.8 }, { image: grey })).image as ImageValue);
    let near = 0;
    let far = 0;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const [r] = lit.at(x, y);
        expect(r).toBeGreaterThanOrEqual(89);
        const d = r - 90;
        if (Math.hypot(x - 115, y - 13) < 60) near += d;
        if (Math.hypot(x - 13, y - 115) < 60) far += d;
      }
    }
    expect(near).toBeGreaterThan(far + 100);
  });

  it('Vignette darkens the corners and Grain speckles, in the same pass', async () => {
    const t = await harness();
    const grey = t.solid(128, 128, [128, 128, 128, 255]);
    const dark = await t.pixels((await t.run('light-shafts', { amount: 0, vignette: 0.45 }, { image: grey })).image as ImageValue);
    expect(dark.at(64, 64)[0]).toBeGreaterThanOrEqual(127);
    expect(dark.at(1, 1)[0]).toBeLessThan(100);
    const noisy = await t.pixels((await t.run('light-shafts', { amount: 0, grain: 0.1 }, { image: grey })).image as ImageValue);
    const values = new Set(Array.from({ length: 64 }, (_, x) => noisy.at(x, 40)[0]));
    expect(values.size).toBeGreaterThan(5);
  });
});
