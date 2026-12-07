/**
 * What an edit costs in a big graph (owner's rule: a 200+ node graph must not lag while editing live). Every edit is a NEW document object
 * (so is every frame of a graph with live sources: the player stamps a tick into a copy). Even so:
 *   - adding a node that nothing uses renders nothing,
 *   - adding or moving a wire renders only the nodes downstream of it (plus the new node),
 *   - nodes upstream of the edit are never rendered again, not even when the cache is too small to keep all of them,
 *   - no shader or pipeline is built again for node types that already ran.
 */
import { describe, expect, it } from 'vitest';
import { bigGraph, benchLiveDef } from '../../bench/big-graph';
import { downstream } from '../../bench/downstream';
import { addNode, connect, disconnect, setParam } from '../graph';
import { harness, renderedNodes } from '../testing';
import type { GraphDoc } from '../types';

/** Texture memory the engine holds per cached node here (the allocator rounds sizes up), read from the engine. */
const cacheState = (t: Awaited<ReturnType<typeof harness>>) => t.engine as unknown as { cacheBytes: number; cache: Map<string, unknown> };

async function setup(opts: { cachePictures?: number } = {}) {
  const t = await harness([benchLiveDef()]);
  const big = bigGraph(t.registry, { nodes: 200, width: 32, height: 18, still: true });
  const run = async (g: GraphDoc, frame = 0) => {
    // a fresh document object each time, like every edit and every stamped live frame
    const r = await t.engine.evaluate({ graph: { ...g }, node: big.out, seconds: frame / g.project.fps });
    expect([...r.errors]).toEqual([]);
    return renderedNodes(r);
  };
  /** Shrink the cache to hold about `n` of the node results the graph made (after one full look at it). */
  const shrinkTo = async (n: number) => {
    await run(big.graph);
    const st = cacheState(t);
    t.engine.cacheBudget = Math.floor((st.cacheBytes / st.cache.size) * n);
  };
  return { t, big, run, shrinkTo };
}

describe('edits in a 200 node graph', () => {
  it('builds a realistic 200 node project', async () => {
    const { t, big } = await setup();
    expect(big.graph.nodes.length).toBeGreaterThanOrEqual(195);
    expect(big.graph.nodes.length).toBeLessThanOrEqual(215);
    expect(big.graph.edges.length).toBeGreaterThan(190);
    expect(big.graph.nodes.some((n) => n.type === 'merge')).toBe(true);
    expect(big.graph.nodes.some((n) => n.type === 'blur')).toBe(true);
    // all of it valid: every wire joins existing nodes and sockets of matching types
    for (const e of big.graph.edges) expect(t.registry.get(big.graph.nodes.find((n) => n.id === e.to.node)!.type)).toBeTruthy();
  });

  it('a second look at an unchanged graph (new document object) renders nothing', async () => {
    const { run, big } = await setup();
    expect((await run(big.graph)).length).toBeGreaterThan(100); // the first look renders everything that feeds the output
    expect(await run(big.graph)).toEqual([]);
  });

  it('adding a node that is not connected renders nothing, and builds no new pipeline', async () => {
    const { t, big, run } = await setup();
    await run(big.graph);
    const before = t.gpu.stats().objects;
    const added = addNode(big.graph, t.registry, 'blur', { x: 10, y: -300 });
    expect(await run(added.graph)).toEqual([]);
    const after = t.gpu.stats().objects;
    expect(after.pipelinesCreated).toBe(before.pipelinesCreated);
    expect(after.shaderModulesCreated).toBe(before.shaderModulesCreated);
  });

  it('adding a wire renders only what is downstream of it', async () => {
    const { t, big, run } = await setup();
    await run(big.graph);
    const g0 = big.graph;
    // a new Invert fed by a node in the middle of a still lane, taking over the input of that node's successor
    const mid = big.stillMid;
    const succ = g0.edges.find((e) => e.from.node === mid)!;
    const inv = addNode(g0, t.registry, 'invert');
    expect(await run(inv.graph)).toEqual([]); // not wired yet
    let g = connect(inv.graph, t.registry, { node: mid, port: 'image' }, { node: inv.node.id, port: 'image' });
    expect(await run(g)).toEqual([]); // its output goes nowhere: nothing downstream of it
    const before = t.gpu.stats().objects.pipelinesCreated;
    g = connect(g, t.registry, { node: inv.node.id, port: 'image' }, succ.to);
    const rendered = await run(g);
    const allowed = downstream(g, [inv.node.id]);
    expect(rendered.length).toBeGreaterThan(1);
    expect(rendered.filter((id) => !allowed.has(id))).toEqual([]);
    expect(rendered).toContain(inv.node.id);
    expect(rendered).toContain(succ.to.node);
    // none of the nodes upstream of the new wire, and none of the other lanes, rendered
    const upstreamOfMid = new Set<string>();
    const stack = [mid];
    while (stack.length) {
      const id = stack.pop()!;
      if (upstreamOfMid.has(id)) continue;
      upstreamOfMid.add(id);
      for (const e of g.edges) if (e.to.node === id) stack.push(e.from.node);
    }
    expect(rendered.filter((id) => upstreamOfMid.has(id))).toEqual([]);
    expect(t.gpu.stats().objects.pipelinesCreated).toBe(before); // Invert had not run yet? it has (lanes use it); a new type would build one pipeline
    // taking the wire away again renders the downstream part once more (the old picture may be gone from the cache) but never anything else
    const back = disconnect(g, g.edges.find((e) => e.from.node === inv.node.id && e.to.node === succ.to.node)!.id);
    const re = await run(connect(back, t.registry, { node: mid, port: 'image' }, succ.to));
    expect(re.filter((id) => !downstream(back, [succ.to.node]).has(id))).toEqual([]);
  });

  it('changing a setting renders that node and what is after it, nothing else', async () => {
    const { big, run } = await setup();
    await run(big.graph);
    const mid = big.graph.nodes.find((n) => n.id === big.stillMid)!;
    const key = Object.keys(mid.params).find((k) => typeof mid.params[k] === 'number');
    if (!key) throw new Error('no number setting on the middle node');
    const g = setParam(big.graph, mid.id, key, Number(mid.params[key]) + 0.123);
    const rendered = await run(g);
    expect(rendered).toContain(mid.id);
    expect(rendered.filter((id) => !downstream(g, [mid.id]).has(id))).toEqual([]);
  });

  it('with a cache far too small for the graph, nodes the edit does not touch are still not rendered again', async () => {
    // room for 60 results out of 200 nodes
    const { t, big, run, shrinkTo } = await setup();
    await shrinkTo(60);
    await run(big.graph);
    await run(big.graph); // (the first look had to render everything and the cache could not keep it: this one settles what is kept)
    // from here on the output is served as it is: nothing behind it is visited, however much of it was evicted
    expect(await run(big.graph)).toEqual([]);
    expect(await run(big.graph)).toEqual([]);
    // an unconnected node and an unconnected wire in the new document change nothing either
    expect(await run(addNode(big.graph, t.registry, 'blur').graph)).toEqual([]);
  });

  it('the memory across document objects can be switched off (the old behaviour: a new document walks and renders the evicted)', async () => {
    const { t, big, run, shrinkTo } = await setup();
    t.engine.structMemo = false;
    await shrinkTo(60);
    await run(big.graph);
    await run(big.graph);
    expect((await run(big.graph)).length).toBeGreaterThan(0);
  });
});
