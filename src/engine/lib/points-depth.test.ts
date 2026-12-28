import { describe, expect, it } from 'vitest';
import { pointsFromPixels } from './points';
import { pixelsFromPoints } from './points-rebuild';
import { liftByDepth, type DepthLiftOptions } from './points-depth';

const W = 40;
const H = 40;
const image = (at: (x: number, y: number) => [number, number, number]) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...at(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const inBox = (x: number, y: number) => x >= 12 && x < 28 && y >= 12 && y < 28;
// a red box in front of a blue wall
const picture = image((x, y) => (inBox(x, y) ? [255, 0, 0] : [0, 0, 255]));
const depth = image((x, y) => (inBox(x, y) ? [255, 255, 255] : [0, 0, 0]));
const flat = pointsFromPixels(picture.data, W, H, 1);
const lift = (o: Partial<DepthLiftOptions> = {}) => liftByDepth(flat, depth, { amount: 0.25, invert: false, fill: 'off', ...o }, true);
const zs = (p: ReturnType<typeof lift>) => Array.from({ length: p.count }, (_, i) => p.P[i * 3 + 2]);
const red = (p: ReturnType<typeof lift>, i: number) => p.attrs.Cd.data[i * 4] > 0.5;

describe('picture points in depth', () => {
  it('puts near things closer to the camera and keeps x and y', () => {
    const p = lift();
    expect(p.count).toBe(W * H);
    for (let i = 0; i < p.count; i++) {
      expect(p.P[i * 3 + 2]).toBeCloseTo(red(p, i) ? -0.5 : 0.5);
      expect(p.P[i * 3]).toBe(flat.P[i * 3]);
    }
    expect(zs(lift({ invert: true })).filter((z) => z > 0)).toHaveLength(16 * 16);
  });

  it('gives a thing a short side in its own colour, not a tube back to the wall', () => {
    const p = lift({ fill: 'sides' });
    const between = zs(p).map((z, i) => ({ z, i })).filter(({ z }) => Math.abs(z) < 0.45);
    expect(between.length).toBeGreaterThanOrEqual(16 * 4);
    for (const { z, i } of between) {
      expect(red(p, i)).toBe(true);
      expect(z).toBeLessThanOrEqual(-0.5 + 0.12 + 1e-6);
    }
  });

  it('carries the background on behind a thing', () => {
    const p = lift({ fill: 'behind' });
    expect(p.count).toBeGreaterThan(W * H);
    for (let i = 0; i < p.count - W * H; i++) {
      expect(red(p, i)).toBe(false);
      expect(p.P[i * 3 + 2]).toBeCloseTo(0.5);
      expect(Math.abs(p.P[i * 3])).toBeLessThan(0.9);
    }
  });

  it('snaps a soft edge to the thing or the background, not half way', () => {
    const soft = image((x) => (x < 18 ? [0, 0, 0] : x > 21 ? [255, 255, 255] : [(x - 17) * 51, (x - 17) * 51, (x - 17) * 51]));
    const p = liftByDepth(flat, soft, { amount: 0.25, invert: false, fill: 'off' }, true);
    for (const z of zs(p)) expect(Math.abs(z)).toBeCloseTo(0.5);
  });

  it('still rebuilds the picture from the front', () => {
    const back = pixelsFromPoints(lift({ fill: 'both' }))!;
    expect(Array.from(back.data)).toEqual(Array.from(picture.data));
  });
});
