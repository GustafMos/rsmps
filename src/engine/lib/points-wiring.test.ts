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

it('a picture through To Points and Jitter Points wired into a picture input comes out as a picture', { timeout: 120_000 }, async () => {
  const t = await harness();
  const src = t.source(t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  let g = createGraph('t');
  g.project = { ...g.project, width: 64, height: 64 };
  const s = addNode(g, t.registry, src, { x: 0, y: 0 });
  const p = addNode(s.graph, t.registry, 'to-points', { x: 0, y: 0 }, { step: 1 });
  const j = addNode(p.graph, t.registry, 'jitter-points', { x: 0, y: 0 }, { amount: 0 });
  const e = addNode(j.graph, t.registry, 'exposure', { x: 0, y: 0 });
  g = connect(e.graph, t.registry, { node: s.node.id, port: 'out' }, { node: p.node.id, port: 'picture' });
  g = connect(g, t.registry, { node: p.node.id, port: 'points' }, { node: j.node.id, port: 'points' });
  g = connect(g, t.registry, { node: j.node.id, port: 'points' }, { node: e.node.id, port: 'image' });
  const img = (await t.evalGraph(g, e.node.id)) as ImageValue;
  const px = await t.pixels(img);
  expect(px.at(5, 30)[0]).toBeGreaterThan(200);
  expect(px.at(60, 30)[2]).toBeGreaterThan(200);
});

it('the viewer draws a node that only makes points (Jitter Points) like Draw Points', { timeout: 120_000 }, async () => {
  const t = await harness();
  let g = createGraph('t');
  g.project = { ...g.project, width: 64, height: 64 };
  const p = addNode(g, t.registry, 'to-points', { x: 0, y: 0 }, {});
  const j = addNode(p.graph, t.registry, 'jitter-points', { x: 0, y: 0 });
  g = connect(j.graph, t.registry, { node: p.node.id, port: 'points' }, { node: j.node.id, port: 'points' });
  const { EvalGate } = await import('../../io/gate');
  const gate = new EvalGate(t.engine);
  const res = await gate.evaluateHeld({ graph: g, node: j.node.id, asPicture: true });
  const img = res.value as ImageValue;
  expect(img.kind).toBe('image');
  const px = await t.pixels(img);
  let lit = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
  expect(lit).toBeGreaterThan(200);
  gate.drop(res);
  const plain = await gate.evaluateHeld({ graph: g, node: j.node.id });
  expect((plain.value as PointsValue).kind).toBe('points');
  gate.drop(plain);
});
