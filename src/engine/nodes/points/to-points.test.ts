import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { pointsFromPixels } from '../../lib/points';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, PointsValue } from '../../types';

const graph = (nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 64, height: 64, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

describe('to-points node', () => {
  it('shows a ball of points with nothing wired, and a picture of it', { timeout: 120_000 }, async () => {
    const t = await harness();
    const g = graph([['p', 'to-points', {}]], []);
    const pts = (await t.evalGraph(g, 'p', { port: 'points' })) as PointsValue;
    expect(pts.kind).toBe('points');
    expect(pts.count).toBe(2000);
    const img = (await t.evalGraph(g, 'p', { port: 'image' })) as ImageValue;
    const px = await t.pixels(img);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(500);
  });

  it('turns a picture into upright coloured points at the step asked for', { timeout: 120_000 }, async () => {
    const t = await harness();
    const src = t.source(t.fromFn(40, 20, (x) => (x < 20 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
    const g = graph([['s', src, {}], ['p', 'to-points', { step: 2 }]], [['s', 'out', 'p', 'picture']]);
    const pts = (await t.evalGraph(g, 'p', { port: 'points' })) as PointsValue;
    expect(pts.count).toBe(20 * 10);
    expect(pts.from).toMatchObject({ kind: 'picture', step: 2 });
    let reds = 0;
    for (let i = 0; i < pts.count; i++) {
      const left = pts.P[i * 3] < 0;
      reds += left && pts.attrs.Cd.data[i * 4] > 0.99 ? 1 : 0;
      expect(pts.P[i * 3 + 2]).toBe(0);
    }
    expect(reds).toBe(100);
    // drawn from the front it looks like the picture: left half red, right half blue
    const d = graph([['s', src, {}], ['p', 'to-points', { step: 1 }], ['d', 'draw-points', {}]], [['s', 'out', 'p', 'picture'], ['p', 'points', 'd', 'points']]);
    const px = await t.pixels((await t.evalGraph(d, 'd')) as ImageValue);
    // (round dots of about a pixel leave tiny gaps: look at the brightest pixel of a short stretch)
    const best = (x0: number, ch: number) => Math.max(...[0, 1, 2, 3, 4].map((k) => px.at(x0 + k, 32)[ch]));
    expect(best(14, 0)).toBeGreaterThan(200);
    expect(best(14, 2)).toBeLessThan(50);
    expect(best(46, 2)).toBeGreaterThan(200);
    expect(best(46, 0)).toBeLessThan(50);
  });

  it('makes points from a 3D model: its corners, or spread over its surface; and a model comes back', { timeout: 180_000 }, async () => {
    const t = await harness();
    const corners = graph([['o', 'object-3d', { shape: 'torus' }], ['p', 'to-points', { where: 'corners' }], ['f', 'from-points', {}]], [['o', 'model', 'p', 'model'], ['p', 'points', 'f', 'points']]);
    const model = (await t.evalGraph(corners, 'o', { port: 'model' })) as ModelValue;
    const pts = (await t.evalGraph(corners, 'p', { port: 'points' })) as PointsValue;
    expect(pts.count).toBe(model.parts.reduce((s, p) => s + p.mesh.vertexCount, 0));
    expect(pts.tris!.length).toBeGreaterThan(0);
    const back = (await t.evalGraph(corners, 'f', { port: 'model' })) as ModelValue;
    expect(back.parts).toHaveLength(model.parts.length);
    expect(back.parts[0].mesh.vertexCount).toBe(model.parts[0].mesh.vertexCount);
    const surface = graph([['o', 'object-3d', { shape: 'torus' }], ['p', 'to-points', { where: 'surface', count: 1234 }]], [['o', 'model', 'p', 'model']]);
    const s = (await t.evalGraph(surface, 'p', { port: 'points' })) as PointsValue;
    expect(s.count).toBe(1234);
    expect(s.attrs.N).toBeDefined();
  });
});

describe('to-points: where on picture', () => {
  // 40 x 40, a white square (10..29) on transparent
  const square = () => {
    const d = new Uint8ClampedArray(40 * 40 * 4);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) d.fill(255, (y * 40 + x) * 4, (y * 40 + x) * 4 + 4);
    return d;
  };
  const unit = 4 / 40;
  const top = (20 - 10) * unit; // y of the square's top edge

  it('Top edges of a square: points only on its top side, directions pointing up', () => {
    const pts = pointsFromPixels(square(), 40, 40, 2, 'top');
    expect(pts.count).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < pts.count; i++) {
      expect(pts.P[i * 3 + 1]).toBeGreaterThan(top - 4 * unit);
      expect(pts.attrs.N.data[i * 3 + 1]).toBeGreaterThanOrEqual(0.5);
      expect(pts.P[i * 3 + 2]).toBe(0);
    }
    const mid = [...Array(pts.count).keys()].filter((i) => Math.abs(pts.P[i * 3]) < 0.5);
    expect(mid.length).toBeGreaterThan(0);
    for (const i of mid) expect(pts.attrs.N.data[i * 3 + 1]).toBeGreaterThan(0.95);
  });

  it('Edges: all four sides, directions pointing away from the shape; Every pixel is unchanged', () => {
    const e = pointsFromPixels(square(), 40, 40, 2, 'edges');
    const top = pointsFromPixels(square(), 40, 40, 2, 'top');
    expect(e.count).toBeGreaterThan(top.count * 2);
    for (let i = 0; i < e.count; i++) {
      const out = e.P[i * 3] * e.attrs.N.data[i * 3] + e.P[i * 3 + 1] * e.attrs.N.data[i * 3 + 1];
      expect(out).toBeGreaterThan(0); // away from the centre of the square
    }
    expect(pointsFromPixels(square(), 40, 40, 2).count).toBe(10 * 10);
  });

  it('a picture with no transparency uses brightness: a white square on black', () => {
    const d = new Uint8ClampedArray(40 * 40 * 4);
    for (let i = 0; i < 1600; i++) d.set([0, 0, 0, 255], i * 4);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) d.set([255, 255, 255, 255], (y * 40 + x) * 4);
    const pts = pointsFromPixels(d, 40, 40, 2, 'top');
    expect(pts.count).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < pts.count; i++) expect(pts.P[i * 3 + 1]).toBeGreaterThan(top - 4 * unit);
  });
});

describe('to-points at a smaller preview size', () => {
  it('Pixel spacing counts full-size pixels: a quarter-size preview makes the same points, so the dots look the same', { timeout: 180_000 }, async () => {
    const t = await harness();
    const base = graph([['s', 'shape', {}], ['p', 'to-points', { step: 10 }], ['d', 'draw-points', {}]], [['s', 'image', 'p', 'picture'], ['p', 'points', 'd', 'points']]);
    const g = { ...base, project: { ...base.project, width: 640, height: 360 } };
    const at = async (proxy: number) => ({
      pts: (await t.evalGraph(g, 'p', { port: 'points', proxy })) as PointsValue,
      px: await t.pixels((await t.evalGraph(g, 'd', { proxy })) as ImageValue),
    });
    const full = await at(1);
    const small = await at(0.25);
    expect(Math.abs(small.pts.count - full.pts.count) / full.pts.count).toBeLessThan(0.05);
    // the full render scaled down (box filter) against the preview: coverage per pixel
    let diff = 0;
    let sum = 0;
    for (let y = 0; y < small.px.height; y++)
      for (let x = 0; x < small.px.width; x++) {
        let a = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) a += full.px.at(x * 4 + i, y * 4 + j)[3] / 16;
        diff += Math.abs(a - small.px.at(x, y)[3]);
        sum += a;
      }
    expect(diff / sum).toBeLessThan(0.6); // dots of a few pixels round differently; the old 4x wider spacing was far off
  });
});
