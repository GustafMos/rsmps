import { expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { harness } from '../testing';
import type { ImageValue, PointsValue } from '../types';

// The rulebook converts a 3D Model wire into a Points input on its own (docs/ENGINE.md "Wiring rulebook").
it('a 3D Object wired straight into Draw Points draws its points, in its color', async () => {
  const t = await harness();
  let g = createGraph('t');
  g.project = { ...g.project, width: 64, height: 64 };
  const a = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { baseColor: [1, 0, 0, 1] });
  const b = addNode(a.graph, t.registry, 'draw-points', { x: 0, y: 0 });
  g = connect(b.graph, t.registry, { node: a.node.id, port: 'model' }, { node: b.node.id, port: 'points' });
  const pts = (await t.evalGraph(g, a.node.id, { port: 'model' }));
  expect(pts).not.toBeNull();
  const img = (await t.evalGraph(g, b.node.id, { port: 'image' })) as ImageValue;
  expect(img).not.toBeNull();
  const px = await t.pixels(img as never);
  let lit = 0, red = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const p = px.at(x, y); if (p[3] > 0) { lit++; if (p[0] > 2 * p[2] && p[0] > 2 * p[1]) red++; } }
  expect(lit).toBeGreaterThan(20);
  expect(red / lit).toBeGreaterThan(0.5);
});

it('To Points from a 3D Object keeps the object color', async () => {
  const t = await harness();
  let g = createGraph('t');
  const a = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { baseColor: [1, 0, 0, 1] });
  const b = addNode(a.graph, t.registry, 'to-points', { x: 0, y: 0 }, { from: 'model' });
  g = connect(b.graph, t.registry, { node: a.node.id, port: 'model' }, { node: b.node.id, port: 'model' });
  const p = (await t.evalGraph(g, b.node.id, { port: 'points' })) as PointsValue;
  expect(p.count).toBeGreaterThan(100);
  const cd = p.attrs.Cd?.data;
  expect(cd).toBeDefined();
  expect(cd![0]).toBeGreaterThan(0.5);
  expect(cd![1]).toBeLessThan(0.3);
});
