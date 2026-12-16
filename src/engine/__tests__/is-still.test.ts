/** Engine.isStill: true when the last clean evaluation found nothing that depends on time (Fill cache has nothing to cache then). */
import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../graph';
import { harness } from '../testing';

describe('Engine.isStill', () => {
  it('is true for a still picture, and false for a graph that moves or has been edited', async () => {
    const t = await harness();
    const src = addNode(createGraph('still'), t.registry, t.source(t.solid(16, 16, [200, 100, 50, 255])));
    const out = addNode(src.graph, t.registry, 'image-out', { x: 0, y: 0 }, {});
    const g = connect(out.graph, t.registry, { node: src.node.id, port: 'out' }, { node: out.node.id, port: 'image' });
    expect(t.engine.isStill(g)).toBe(false); // nothing evaluated yet
    await t.evalGraph(g, out.node.id, { seconds: 0 });
    expect(t.engine.isStill(g)).toBe(true);
    expect(t.engine.isStill(g, out.node.id)).toBe(true);
    expect(t.engine.isStill(g, 'other')).toBe(false);

    // wire a time-varying Noise in: a new document, and it moves
    const n = addNode(g, t.registry, 'noise', { x: 0, y: 0 }, { evolution: 1 });
    const out2 = addNode(n.graph, t.registry, 'image-out', { x: 0, y: 0 }, {});
    const g2 = connect(out2.graph, t.registry, { node: n.node.id, port: 'image' }, { node: out2.node.id, port: 'image' });
    expect(t.engine.isStill(g2)).toBe(false);
    await t.evalGraph(g2, out2.node.id, { seconds: 0.3 });
    expect(t.engine.isStill(g2)).toBe(false);
    expect(t.engine.isStill(g)).toBe(false); // the earlier document is no longer the remembered one
  });
});
