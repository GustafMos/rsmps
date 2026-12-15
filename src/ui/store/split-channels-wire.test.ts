import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect, createGraph } from '../../engine/graph';
import { registerBuiltins } from '../../engine/nodes';
import { harness } from '../../engine/testing';
import { canSplitIntoChannels, splitIntoChannels } from './split-channels-wire';

const registry = new Registry();
registerBuiltins(registry);

function chain(gap = 900) {
  let g = createGraph('t');
  const a = addNode(g, registry, 'noise', { x: 0, y: 0 });
  const b = addNode(a.graph, registry, 'blur', { x: gap, y: 0 });
  g = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  return { g, a: a.node.id, b: b.node.id, edge: g.edges[0].id };
}

describe('Split into channels (wire menu)', () => {
  it('puts Split and Join on a picture wire with four wires between them and reconnects the target', () => {
    const { g, a, b, edge } = chain();
    expect(canSplitIntoChannels(g, registry, edge)).toBe(true);
    const n = splitIntoChannels(g, registry, edge);
    const split = n.nodes.find((x) => x.type === 'split-channels')!;
    const join = n.nodes.find((x) => x.type === 'join-channels')!;
    expect(n.nodes).toHaveLength(4);
    expect(n.edges).toHaveLength(1 + 4 + 1);
    const has = (f: string, fp: string, t: string, tp: string) => n.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);
    expect(has(a, 'image', split.id, 'image')).toBe(true);
    for (const ch of ['red', 'green', 'blue', 'alpha']) expect(has(split.id, ch, join.id, ch)).toBe(true);
    expect(has(join.id, 'image', b, 'image')).toBe(true);
    // Split right of the source, Join left of the target, room between them
    expect(split.x).toBeGreaterThan(0 + 216);
    expect(join.x + 216).toBeLessThan(900);
    expect(join.x).toBeGreaterThan(split.x + 216);
    // the old wire is gone and the input graph is untouched
    expect(n.edges.some((e) => e.id === edge)).toBe(false);
    expect(g.nodes).toHaveLength(2);
  });

  it('places the pair below when the two nodes are close', () => {
    const { g, edge } = chain(260);
    const n = splitIntoChannels(g, registry, edge);
    const split = n.nodes.find((x) => x.type === 'split-channels')!;
    const join = n.nodes.find((x) => x.type === 'join-channels')!;
    expect(split.y).toBeGreaterThan(0);
    expect(join.x).toBeGreaterThan(split.x + 216);
  });

  it('does nothing on a wire that is not a picture into a picture', () => {
    let g = createGraph('t');
    const a = addNode(g, registry, 'math', { x: 0, y: 0 });
    const m = addNode(a.graph, registry, 'color-adjust', { x: 400, y: 0 });
    g = connect(m.graph, registry, { node: a.node.id, port: Object.keys(registry.get('math')!.outputs)[0] }, { node: m.node.id, port: 'brightness' });
    expect(canSplitIntoChannels(g, registry, g.edges[0].id)).toBe(false);
    expect(splitIntoChannels(g, registry, g.edges[0].id)).toBe(g);
  });

  it('the picture looks the same right after', async () => {
    const t = await harness();
    const src = t.fromFn(16, 16, (x, y) => [x * 16, 255 - y * 16, (x * 7 + y * 11) % 256, x < 8 ? 255 : 160]);
    let g = createGraph('t');
    const s = addNode(g, t.registry, t.source(src), { x: 0, y: 0 });
    const c = addNode(s.graph, t.registry, 'color-adjust', { x: 700, y: 0 });
    g = connect(c.graph, t.registry, { node: s.node.id, port: 'out' }, { node: c.node.id, port: 'image' });
    const before = await t.pixels((await t.evalGraph(g, c.node.id)) as never);
    const after = await t.pixels((await t.evalGraph(splitIntoChannels(g, t.registry, g.edges[0].id), c.node.id)) as never);
    let worst = 0;
    for (let i = 0; i < before.data.length; i++) worst = Math.max(worst, Math.abs(before.data[i] - after.data[i]));
    expect(worst).toBeLessThanOrEqual(2);
  });
});
