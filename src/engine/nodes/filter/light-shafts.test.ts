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

  it('Soft sheets spreads the light in broad sheets instead of thin beams', async () => {
    const t = await harness();
    const grey = t.solid(128, 128, [90, 90, 90, 255]);
    const at = { amount: 1, at: [0.5, 0.5], smoke: 0 };
    // how often the light changes along a ring round its source
    const ring = async (soft: boolean) => {
      const px = await t.pixels((await t.run('light-shafts', { ...at, soft }, { image: grey })).image as ImageValue);
      const v = Array.from({ length: 360 }, (_, i) => px.at(Math.round(64 + 40 * Math.cos((i * Math.PI) / 180)), Math.round(64 + 40 * Math.sin((i * Math.PI) / 180)))[0]);
      return { lit: v.filter((x) => x > 100).length, jumps: v.reduce((a, x, i) => a + Math.abs(x - v[(i + 359) % 360]), 0) / Math.max(1, Math.max(...v) - 90) };
    };
    const thin = await ring(false);
    const soft = await ring(true);
    expect(soft.lit).toBeGreaterThan(20);
    expect(soft.jumps).toBeLessThan(thin.jumps);
  });
});
