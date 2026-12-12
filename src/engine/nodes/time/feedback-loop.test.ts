import { describe, expect, it } from 'vitest';
import { fadingSource } from '../../lib/video-art-testutil';
import { sourceChain } from '../../lib/util-testsource';
import { loopEffectOf, loopThroughEffect } from '../../lib/feedback-loop-setup';
import { addNode, connect, connectError } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

const c = (f: number) => 0.1 + 0.05 * f;
const GAIN = 0.5;
const project = { loop: false, duration: 10, width: 4, height: 4 };

async function build(spy = { n: 0 }) {
  const t = await harness([fadingSource('fl-fade', c, spy)]);
  const { graph, node } = sourceChain(t, 'fl-fade', 'feedback', { decay: GAIN, zoom: 1 }, project);
  const r = loopThroughEffect(graph, t.registry, node);
  // a Blur of radius 0 passes the picture through unchanged: the loop is then easy to compute by hand
  const g = { ...r.graph, nodes: r.graph.nodes.map((n) => (n.id === r.effectId ? { ...n, params: { ...n.params, radius: 0 } } : n)) };
  return { t, graph: g, node, blur: r.effectId, spy };
}

// out[0] = c(0); out[f] = over(c(f), gain * out[f-1])
const expected = (f: number) => {
  let acc = c(0);
  for (let g = 1; g <= f; g++) acc = c(g) + GAIN * acc * (1 - c(g));
  return acc;
};
const alpha = async (t: Awaited<ReturnType<typeof harness>>, g: never, node: string, f: number, quality: 'preview' | 'final') =>
  (await t.pixels((await t.evalGraph(g, node, { quality, seconds: f / 10 })) as ImageValue)).at(1, 1)[3];

describe('feedback loop through other nodes', () => {
  it('accepts a loop that passes through the delayed Last result, and still refuses one that does not', async () => {
    const { t, graph, node, blur } = await build();
    expect(loopEffectOf(graph, node)).toBe(blur);
    expect(graph.edges.some((e) => e.from.port === 'lastResult' && e.to.port === 'image')).toBe(true);
    expect(graph.edges.some((e) => e.from.node === blur && e.to.node === node && e.to.port === 'loopBack')).toBe(true);
    // Image -> Blur -> Loop back would be a loop with no delay in it
    const b2 = addNode(graph, t.registry, 'blur');
    const g2 = connect(b2.graph, t.registry, { node, port: 'image' }, { node: b2.node.id, port: 'image' });
    expect(connectError(g2, t.registry, { node: b2.node.id, port: 'image' }, { node, port: 'loopBack' })).toBe('That would create a loop');
    expect(connectError(g2, t.registry, { node, port: 'lastResult' }, { node: b2.node.id, port: 'image' })).toBeNull();
  });

  it('the setup makes real wires, and asking twice changes nothing', async () => {
    const { t, graph, node } = await build();
    const again = loopThroughEffect(graph, t.registry, node);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(graph);
  });

  it('exact (export) frames equal the frame-by-frame reference, in any order', async () => {
    const { t, graph, node } = await build();
    for (const f of [0, 1, 2, 5, 3, 9]) {
      expect(Math.abs((await alpha(t, graph as never, node, f, 'final')) - Math.round(expected(f) * 255)), `frame ${f}`).toBeLessThanOrEqual(2);
    }
    // a cold engine asked for a late frame first (recursion all the way back) gives the same pixels
    const cold = await build();
    expect(Math.abs((await alpha(cold.t, cold.graph as never, cold.node, 7, 'final')) - Math.round(expected(7) * 255))).toBeLessThanOrEqual(2);
  });

  it('a cold preview stays bounded: at most 4 frames of the source are rendered', async () => {
    const spy = { n: 0 };
    const { t, graph, node } = await build(spy);
    await alpha(t, graph as never, node, 9, 'preview');
    expect(spy.n).toBeLessThanOrEqual(4);
    // playing forward from there stays bounded too (each frame is asked at its own history depth, so the chain is re-run, the source mostly is not)
    spy.n = 0;
    await alpha(t, graph as never, node, 10, 'preview');
    expect(spy.n).toBeLessThanOrEqual(2);
  });

  it('without Loop back the node works as before and viewing Last result shows the previous frame', async () => {
    const t = await harness([fadingSource('fl-fade', c)]);
    const { graph, node } = sourceChain(t, 'fl-fade', 'feedback', { decay: GAIN, zoom: 1, memory: 2 }, project);
    const out = (await t.evalGraph(graph, node, { quality: 'final', seconds: 0.3, port: 'lastResult' })) as ImageValue;
    const img = (await t.evalGraph(graph, node, { quality: 'final', seconds: 0.2 })) as ImageValue;
    expect((await t.pixels(out)).at(1, 1)).toEqual((await t.pixels(img)).at(1, 1));
    expect((await t.pixels(out)).at(1, 1)[3]).toBeGreaterThan(0);
  });

  it('Memory limits the loop history', async () => {
    const t = await harness([fadingSource('fl-fade', c)]);
    const { graph, node } = sourceChain(t, 'fl-fade', 'feedback', { decay: GAIN, zoom: 1, memory: 2 }, project);
    const r = loopThroughEffect(graph, t.registry, node);
    const g = { ...r.graph, nodes: r.graph.nodes.map((n) => (n.id === r.effectId ? { ...n, params: { ...n.params, radius: 0 } } : n)) };
    // memory 2: this frame laid over last frame's single-frame picture
    const want = c(6) + GAIN * c(5) * (1 - c(6));
    expect(Math.abs((await alpha(t, g as never, node, 6, 'final')) - Math.round(want * 255))).toBeLessThanOrEqual(2);
  });

  it('with Loop on the seam closes: frame 0 follows the last frame', async () => {
    const t = await harness([fadingSource('fl-fade', c)]);
    const loopProject = { loop: true, duration: 1, width: 4, height: 4 }; // 10 frames at 10 fps
    const { graph, node } = sourceChain(t, 'fl-fade', 'feedback', { decay: GAIN, zoom: 1, memory: 3 }, loopProject);
    const r = loopThroughEffect(graph, t.registry, node);
    const g = { ...r.graph, nodes: r.graph.nodes.map((n) => (n.id === r.effectId ? { ...n, params: { ...n.params, radius: 0 } } : n)) };
    // frame 0 carries a trail from frames 8 and 9 (memory 3), so it is brighter than the source alone
    const f0 = await alpha(t, g as never, node, 0, 'final');
    expect(f0).toBeGreaterThan(Math.round(c(0) * 255) + 3);
    const w1 = c(8);
    const w2 = c(9) + GAIN * w1 * (1 - c(9));
    const w3 = c(0) + GAIN * w2 * (1 - c(0));
    expect(Math.abs(f0 - Math.round(w3 * 255))).toBeLessThanOrEqual(2);
  });
});
