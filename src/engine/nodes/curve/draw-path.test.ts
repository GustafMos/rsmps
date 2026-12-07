import { describe, expect, it } from 'vitest';
import { harness } from '../../lib/mask-test';
import type { PathValue } from '../../types';

describe('draw-path', () => {
  it('draws a line on a transparent picture and outputs the path', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const out = await t.run('draw-path', { points: [[0.1, 0.5], [0.9, 0.5]], corners: 'sharp', width: 4 }, { reference: ref });
    const px = await t.pixels(out.image as never);
    expect(px.at(32, 32)[3]).toBe(255); // on the line
    expect(px.at(32, 8)[3]).toBe(0); // far away: transparent
    const path = out.path as unknown as PathValue;
    expect(path.kind).toBe('path');
    expect(path.closed).toBe(false);
    expect(path.length).toBeCloseTo(0.8 * 4, 3);
    expect(path.frame?.length).toBe(path.pts.length);
  });

  it('the default shows a curve at once; closed joins the end to the start', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const open = await t.run('draw-path', {}, { reference: ref });
    const opened = await t.pixels(open.image as never);
    let lit = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (opened.at(x, y)[3] > 128) lit++;
    expect(lit).toBeGreaterThan(40);
    const sq = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]];
    const closed = await t.run('draw-path', { points: sq, closed: true, corners: 'sharp' }, { reference: ref });
    const px = await t.pixels(closed.image as never);
    expect(px.at(13, 32)[3]).toBe(255); // the closing side, left edge
    expect((closed.path as unknown as PathValue).closed).toBe(true);
    const o = await t.pixels((await t.run('draw-path', { points: sq, closed: false, corners: 'sharp' }, { reference: ref })).image as never);
    expect(o.at(13, 32)[3]).toBe(0);
  });

  it('no points gives an empty picture and an empty path', async () => {
    const t = await harness();
    const out = await t.run('draw-path', { points: [] }, { reference: t.solid(16, 16, [0, 0, 0, 255]) });
    expect((await t.pixels(out.image as never)).at(8, 8)[3]).toBe(0);
    expect((out.path as unknown as PathValue).pts).toEqual([]);
  });

  it('line width scales with the image unit', async () => {
    const t = await harness();
    const p = { points: [[0.1, 0.5], [0.9, 0.5]], corners: 'sharp', width: 6 };
    const a = await t.pixels((await t.run('draw-path', p, { reference: t.solid(64, 64, [0, 0, 0, 255], 1) })).image as never);
    const b = await t.pixels((await t.run('draw-path', p, { reference: t.solid(128, 128, [0, 0, 0, 255], 2) })).image as never);
    const thick = (px: typeof a, x: number, h: number) => { let c = 0; for (let y = 0; y < h; y++) c += px.at(x, y)[3] / 255; return c; };
    expect(thick(b, 64, 128) / 2).toBeCloseTo(thick(a, 32, 64), 0);
  });
});

it('the line color can be a picture (read pixel by pixel) and honours opacity', async () => {
  const { harness } = await import('../../testing');
  const t = await harness();
  const points = [[0.05, 0.5], [0.95, 0.5]];
  const map = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const px = await t.pixels((await t.run('draw-path', { points, width: 300 }, { color: map }, { project: { width: 64, height: 64 } })).image as never);
  expect(px.at(12, 32)[0]).toBeGreaterThan(200);
  expect(px.at(12, 32)[2]).toBeLessThan(40);
  expect(px.at(52, 32)[2]).toBeGreaterThan(200);
  const half = await t.pixels((await t.run('draw-path', { points, width: 300, color: [1, 1, 1, 0.5] }, {}, { project: { width: 64, height: 64 } })).image as never);
  expect(Math.abs(half.at(32, 32)[3] - 128)).toBeLessThan(6);
});
