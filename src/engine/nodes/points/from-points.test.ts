import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, PathValue } from '../../types';

const graph = (nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, width: 64, height: 64, duration: 4, loop: true },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};

describe('from-points node', () => {
  it('makes a small shape per point from the test ball, and a path through the points', { timeout: 180_000 }, async () => {
    const t = await harness();
    const g = graph([['p', 'to-points', {}], ['f', 'from-points', {}]], [['p', 'points', 'f', 'points']]);
    const model = (await t.evalGraph(g, 'f', { port: 'model' })) as ModelValue;
    expect(model.parts).toHaveLength(1);
    expect(model.parts[0].mesh.triangleCount).toBe(2000 * 8);
    const path = (await t.evalGraph(g, 'f', { port: 'path' })) as PathValue;
    expect(path.kind).toBe('path');
    expect(path.pts.length).toBeGreaterThan(1);
    const img = (await t.evalGraph(g, 'f', { port: 'image' })) as ImageValue;
    const px = await t.pixels(img);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
    expect(lit).toBeGreaterThan(300);
  });
});
