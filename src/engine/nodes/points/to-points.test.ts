import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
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
    const l = px.at(16, 32);
    const r = px.at(48, 32);
    expect(l[0]).toBeGreaterThan(200);
    expect(l[2]).toBeLessThan(50);
    expect(r[2]).toBeGreaterThan(200);
    expect(r[0]).toBeLessThan(50);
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
