import { describe, expect, it } from 'vitest';
import { depthRegion, mergeRegion, nearCurve, nearStart, passRegion, smoothHalfSteps, splitDepth } from './depth-near-pass';

const W = 100;
const H = 60;
/** A near square (a little relief in it) on a far slope. */
const scene = () => Float32Array.from({ length: W * H }, (_, i) => {
  const x = i % W;
  const y = (i / W) | 0;
  return x >= 20 && x < 60 && y >= 10 && y < 50 ? 0.9 + (x - 20) / 1000 : 0.1 + y / 600;
});

describe('depth passes by range', () => {
  it('splits near from far and boxes the near piece', () => {
    const d = scene();
    const t = splitDepth(d);
    expect(t).toBeGreaterThan(0.2);
    expect(t).toBeLessThan(0.9);
    const r = depthRegion(d, W, H, t, Infinity)!;
    expect(r.mask.reduce((a, b) => a + b, 0)).toBe(1600);
    expect(r.box).toEqual({ x: 17, y: 7, width: 46, height: 46 });
    expect(depthRegion(d, W, H, 2, 3)).toBeNull();
  });

  it('adds the detail of the cut-out inside the region, whatever its scale and offset, and moves nothing outside', () => {
    const d = scene();
    const region = depthRegion(d, W, H, 0.5, Infinity)!;
    const { box } = region;
    // the second look sees a bump in the middle the first one missed
    const bump = (x: number, y: number) => 0.02 * Math.max(0, 1 - Math.hypot(x - 40, y - 30) / 8);
    const crop = Float32Array.from({ length: box.width * box.height }, (_, i) => {
      const x = box.x + (i % box.width);
      const y = box.y + ((i / box.width) | 0);
      return (d[y * W + x] + bump(x, y)) * 3 + 7;
    });
    const out = mergeRegion(d, W, H, crop, box.width, box.height, region);
    expect(out[30 * W + 40] - d[30 * W + 40]).toBeGreaterThan(0.015);
    for (let i = 0; i < d.length; i++) if (!region.mask[i]) expect(out[i]).toBe(d[i]);
  });

  it('closes in on the subject when the near side still covers most of the picture', () => {
    // ground from half way down up to the camera, a subject standing nearer than all of it
    const d = Float32Array.from({ length: W * H }, (_, i) => {
      const x = i % W;
      const y = (i / W) | 0;
      if (x >= 30 && x < 50 && y >= 5) return 0.97;
      return y < 10 ? 0.05 : 0.3 + (y - 10) / 110;
    });
    const { region } = passRegion(d, W, H);
    expect(region!.box.width).toBeLessThan(W / 2);
  });

  it('takes the half-precision steps out of a slope without moving a value further than the rounding, and keeps edges', () => {
    const truth = (x: number) => (x < 50 ? 2.5 + x * 0.0002 : 0.5);
    const d = Float32Array.from({ length: W * H }, (_, i) => Math.round(truth(i % W) * 512) / 512);
    const said = d.slice();
    smoothHalfSteps(d, W, H);
    const err = (a: Float32Array) => Array.from({ length: 30 }, (_, k) => Math.abs(a[30 * W + 10 + k] - truth(10 + k))).reduce((p, q) => p + q);
    expect(err(d)).toBeLessThan(err(said) / 2);
    for (let i = 0; i < d.length; i++) expect(Math.abs(d[i] - said[i])).toBeLessThanOrEqual(2 ** -10 + 1e-6);
  });

  it('gives the near subject more of the range without changing the order', () => {
    const d = scene();
    const from = nearStart(d, W, H)!;
    expect(from).toBeGreaterThan(0.89);
    const out = nearCurve(d.slice(), from, 1);
    expect(out[30 * W + 59] - out[30 * W + 25]).toBeGreaterThan(3 * (d[30 * W + 59] - d[30 * W + 25]));
    const order = Array.from(d.keys()).sort((a, b) => d[a] - d[b]);
    for (let i = 1; i < order.length; i++) expect(out[order[i]]).toBeGreaterThanOrEqual(out[order[i - 1]] - 1e-6);
    expect(nearCurve(d.slice(), from, 0)).toEqual(d);
  });
});
