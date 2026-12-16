import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import edgeBlend, { blendCurve } from './edge-blend.node';

const W = 100;
const H = 20;
const white = (t: Awaited<ReturnType<typeof harness>>) => t.solid(W, H, [255, 255, 255, 255]);
const lin = (v: number, gamma = 2.2) => Math.pow(v / 255, gamma);

describe('edge-blend', () => {
  it('with every side at 0 the picture comes back untouched', async () => {
    const t = await harness();
    const src = t.fromFn(W, H, (x, y) => [x * 2, y * 10, 90, 255]);
    expect((await t.run('edge-blend', { right: 0 }, { image: src })).image).toBe(src);
    expect(edgeBlend.summary!({ right: 0, left: 0, top: 0, bottom: 0 } as never)).toBe('No edge is faded: raise a side');
  });

  it('right 20: full at the inner end, about pow(0.5, 1/2.2) in the middle, dark at the edge', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('edge-blend', { right: 20 }, { image: white(t) })).image as never);
    // zone = 20 px, from x = 80 (inner end) to x = 100 (edge)
    expect(px.at(60, 10)[0]).toBe(255);
    expect(px.at(79, 10)[0]).toBeGreaterThan(250);
    const mid = px.at(89, 10)[0] / 255; // t = 0.5 -> f = 0.5
    expect(mid).toBeGreaterThan(Math.pow(0.5, 1 / 2.2) - 0.04);
    expect(mid).toBeLessThan(Math.pow(0.5, 1 / 2.2) + 0.04);
    expect(px.at(99, 10)[0]).toBeLessThan(20);
    expect(px.at(99, 10)[3]).toBe(255); // alpha untouched
    expect(blendCurve(0.5, 2)).toBeCloseTo(0.5, 6);
  });

  it('a left ramp and the mirrored right ramp add up to full brightness in linear light', async () => {
    const t = await harness();
    const l = await t.pixels((await t.run('edge-blend', { left: 20, right: 0 }, { image: white(t) })).image as never);
    const r = await t.pixels((await t.run('edge-blend', { left: 0, right: 20 }, { image: white(t) })).image as never);
    for (const x of [0, 3, 8, 12, 17, 19]) {
      const sum = lin(l.at(x, 10)[0]) + lin(r.at(80 + x, 10)[0]);
      expect(sum).toBeGreaterThan(0.95);
      expect(sum).toBeLessThan(1.05);
    }
  });

  it('guides draw a line at the inner end of the zone', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('edge-blend', { right: 20, guides: true }, { image: t.solid(W, H, [0, 0, 255, 255]) })).image as never);
    expect(px.at(80, 10)[0]).toBeGreaterThan(150); // yellow line over blue
    expect(px.at(50, 10)[0]).toBe(0);
  });

  it('a side can reach 100%: no NaN, dark at the edge, full at the far side, and opposite zones multiply', async () => {
    const t = await harness();
    const full = await t.pixels((await t.run('edge-blend', { right: 100, left: 0 }, { image: white(t) })).image as never);
    expect(full.at(0, 10)[0]).toBe(255);
    expect(full.at(99, 10)[0]).toBeLessThan(10);
    expect(full.at(50, 10)[0]).toBeGreaterThan(Math.pow(0.5, 1 / 2.2) * 255 - 12);
    expect(full.at(50, 10)[3]).toBe(255);
    // left 100 and right 100 overlap everywhere: both fades multiply, still finite, black at both edges and darker than either alone in the middle
    const both = await t.pixels((await t.run('edge-blend', { left: 100, right: 100, top: 100, bottom: 100 }, { image: white(t) })).image as never);
    const one = await t.pixels((await t.run('edge-blend', { left: 100, right: 0 }, { image: white(t) })).image as never);
    for (const [x, y] of [[0, 0], [50, 10], [99, 19], [0, 10], [99, 10]]) {
      for (const c of both.at(x, y)) expect(Number.isFinite(c)).toBe(true);
      expect(both.at(x, y)[3]).toBe(255);
    }
    expect(both.at(0, 10)[0]).toBeLessThan(10);
    expect(both.at(99, 10)[0]).toBeLessThan(10);
    expect(both.at(50, 10)[0]).toBeLessThan(one.at(50, 10)[0]);
  });

  it('guides still draw with a 100% zone', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('edge-blend', { right: 100, guides: true }, { image: t.solid(W, H, [0, 0, 255, 255]) })).image as never);
    expect(px.at(0, 10)[0]).toBeGreaterThan(100); // the inner end of the zone is on the far (left) edge
    expect(px.at(50, 10)[0]).toBeGreaterThan(0); // the faint middle line
    expect(px.at(25, 10)[0]).toBe(0);
  });
});
