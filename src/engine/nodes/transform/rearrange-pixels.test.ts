import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, PointsValue } from '../../types';

const project = { width: 64, height: 64, duration: 4, loop: true };
const bands = (flip: boolean) => (x: number, y: number): [number, number, number, number] => {
  const u = flip ? 63 - x : x;
  const band = Math.floor(u / 16);
  return [[230, 40, 40, 255], [240, 200, 40, 255], [40, 180, 80, 255], [40, 90, 220, 255]][band].map((v, i) => (i < 3 ? Math.min(255, v + (y > 32 ? 10 : 0)) : v)) as [number, number, number, number];
};

describe('rearrange-pixels node', () => {
  it('shows an example at once with nothing wired, with no gaps', { timeout: 120_000 }, async () => {
    const t = await harness();
    const out = await t.run('rearrange-pixels', { play: 'slider', progress: 0.5, detail: 32, background: [0, 0, 0, 0] }, {}, { project, quality: 'final' });
    const px = await t.pixels(out.image as ImageValue);
    let clear = 0;
    let lit = 0;
    for (let i = 0; i < px.data.length; i += 4) {
      if (px.data[i + 3] < 255) clear++;
      if (px.data[i] + px.data[i + 1] + px.data[i + 2] > 60) lit++;
    }
    expect(clear).toBe(0); // the nearest-pixel colouring covers every pixel, even over a see-through background
    expect(lit).toBeGreaterThan(64 * 64 * 0.5);
  });

  it('starts as the first picture and ends as the second', { timeout: 120_000 }, async () => {
    const t = await harness();
    const a = t.fromFn(64, 64, bands(false));
    const b = t.fromFn(64, 64, bands(true));
    const run = (progress: number) => t.run('rearrange-pixels', { play: 'slider', progress, detail: 32, keepNear: 0 }, { from: a, into: b }, { project, quality: 'final' });
    const start = (await run(0)).image as ImageValue;
    const end = (await run(1)).image as ImageValue;
    expect(await t.diff(start, a)).toBeLessThan(10);
    expect(await t.diff(end, b)).toBeLessThan(14);
    expect(await t.diff(start, b)).toBeGreaterThan(40); // the two really differ
  });

  it('plays across the loop: first picture at the start, second at the end', { timeout: 120_000 }, async () => {
    const t = await harness();
    const a = t.fromFn(64, 64, bands(false));
    const b = t.fromFn(64, 64, bands(true));
    const at = async (seconds: number) => (await t.run('rearrange-pixels', { detail: 32, keepNear: 0 }, { from: a, into: b }, { project, seconds, quality: 'final' })).image as ImageValue;
    expect(await t.diff(await at(0), a)).toBeLessThan(10);
    expect(await t.diff(await at(3.6), b)).toBeLessThan(14);
  });

  it('gives the pixels as points when asked', { timeout: 120_000 }, async () => {
    const t = await harness();
    const out = await t.run('rearrange-pixels', { play: 'slider', progress: 0, detail: 32, givePoints: true }, {}, { project, quality: 'final' });
    const pts = out.points as PointsValue;
    expect(pts.kind).toBe('points');
    expect(pts.count).toBe(32 * 32);
    expect(pts.attrs.Cd.size).toBe(4);
  });

  it('squares leave the background showing between flying pixels', { timeout: 120_000 }, async () => {
    const t = await harness();
    const out = await t.run('rearrange-pixels', { play: 'slider', progress: 0.5, detail: 32, look: 'squares', keepNear: 0, background: [0, 0, 0, 1] }, {}, { project, quality: 'final' });
    const px = await t.pixels(out.image as ImageValue);
    let black = 0;
    for (let i = 0; i < px.data.length; i += 4) if (px.data[i] + px.data[i + 1] + px.data[i + 2] < 6) black++;
    expect(black).toBeGreaterThan(20);
  });
});
