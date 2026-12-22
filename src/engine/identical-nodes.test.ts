import { expect, it } from 'vitest';
import { addNode, connect, createGraph } from './graph';
import { harness } from './testing';

// Two nodes with the same settings share one cache key (a duplicated layer). The second one must not free the first one's picture
// while a node further down is still waiting to draw with it.
it.each([
  ['resize', { mode: 'size', width: 80, height: 80 }],
  ['blur', {}],
])('two identical sources, one of them through %s, stack without losing a picture', async (type, params) => {
  const t = await harness();
  let g = createGraph('t');
  g.project = { ...g.project, width: 192, height: 108 };
  const add = (kind: string, p = {}) => {
    const r = addNode(g, t.registry, kind, { x: 0, y: 0 }, p);
    g = r.graph;
    return r.node.id;
  };
  const a = add('gradient');
  const b = add('gradient');
  const s = add(type, params);
  const st = add('stack');
  g = connect(g, t.registry, { node: b, port: 'image' }, { node: s, port: 'image' });
  g = connect(g, t.registry, { node: a, port: 'image' }, { node: st, port: 'images' });
  g = connect(g, t.registry, { node: s, port: 'image' }, { node: st, port: 'images' });
  for (let i = 0; i < 3; i++) {
    const img = (await t.evalGraph(g, st)) as { width: number; height: number };
    expect([img.width, img.height]).toEqual([192, 108]);
  }
});
