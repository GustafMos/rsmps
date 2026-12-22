import { describe, expect, it } from 'vitest';
import { harness } from '../testing';
import { projectorSlices } from './projector-slices';

describe('projectorSlices', () => {
  it('2 projectors with 15% overlap: equal slices that cover 0..1 and overlap by 15% of one slice', () => {
    const s = projectorSlices(2, 15);
    expect(s).toHaveLength(2);
    expect(s[0].w).toBeCloseTo(1 / 1.85, 9);
    expect(s[0].x).toBe(0);
    expect(s[1].x + s[1].w).toBeCloseTo(1, 9);
    expect(s[0].x + s[0].w - s[1].x).toBeCloseTo(0.15 * s[0].w, 9);
  });
  it('3 projectors: step = w * (1 - o), last slice ends at 1', () => {
    const s = projectorSlices(3, 20);
    expect(s[0].w).toBeCloseTo(1 / (3 - 2 * 0.2), 9);
    expect(s[1].x).toBeCloseTo(s[0].w * 0.8, 9);
    expect(s[2].x + s[2].w).toBeCloseTo(1, 9);
  });
  it('no overlap gives plain equal parts; bad numbers are clamped', () => {
    expect(projectorSlices(4, 0).map((x) => x.x)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(projectorSlices(9, 99)).toHaveLength(4);
    expect(projectorSlices(1, 10)).toHaveLength(2);
  });
});

const lin = (v: number, gamma = 2.2) => Math.pow(v / 255, gamma);

describe('projector slices on the GPU', () => {
  it('slices of a horizontal gradient cover the expected ranges, and the blended overlap adds up to 1 in linear light', async () => {
    const t = await harness();
    const W = 400;
    const H = 8;
    const [a, b] = projectorSlices(2, 20);
    const grad = t.fromFn(W, H, (x) => [Math.round((x / (W - 1)) * 255), 0, 0, 255]);
    const crop = async (sl: { x: number; w: number }, img: unknown) => (await t.run('crop', { mode: 'rect', position: [sl.x, 0], size: [sl.w, 1] }, { image: img as never })).image as never;
    const c0 = await crop(a, grad);
    const c1 = await crop(b, grad);
    const p0 = await t.pixels(c0);
    const p1 = await t.pixels(c1);
    expect(p0.at(0, 4)[0]).toBe(0);
    expect(p0.at(Math.round(a.w * W) - 1, 4)[0] / 255).toBeCloseTo((a.w * W - 1) / (W - 1), 1);
    expect(p1.at(0, 4)[0] / 255).toBeCloseTo((b.x * W) / (W - 1), 1);
    expect(p1.at(Math.round(b.w * W) - 1, 4)[0]).toBe(255);
    // overlap: blend white slices and compare the same picture column
    const white = t.solid(W, H, [255, 255, 255, 255]);
    const w0 = (await t.run('edge-blend', { left: 0, right: 20 }, { image: await crop(a, white) })).image as never;
    const w1 = (await t.run('edge-blend', { left: 20, right: 0 }, { image: await crop(b, white) })).image as never;
    const q0 = await t.pixels(w0);
    const q1 = await t.pixels(w1);
    const off1 = Math.round(b.x * W);
    const ovStart = off1;
    const ovEnd = Math.round(a.w * W);
    expect(ovEnd - ovStart).toBeGreaterThan(30);
    for (const px of [ovStart + 3, Math.round((ovStart + ovEnd) / 2), ovEnd - 4]) {
      const sum = lin(q0.at(px, 4)[0]) + lin(q1.at(px - off1, 4)[0]);
      expect(sum).toBeGreaterThan(0.88);
      expect(sum).toBeLessThan(1.12);
    }
    expect(q0.at(ovStart - 5, 4)[0]).toBe(255); // outside the overlap: full
    expect(q1.at(ovEnd - off1 + 5, 4)[0]).toBe(255);
  });
});
