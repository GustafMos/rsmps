/**
 * A graph with a loop through a delayed output (Feedback "Last result" -> effect -> "Loop back") must not hang or crash any of the
 * code that walks wires: ordering, upstream / downstream walks, layout, bake, groups, signatures, saving / opening and sharing.
 */
import { describe, expect, it } from 'vitest';
import { fadingSource } from '../../lib/video-art-testutil';
import { sourceChain } from '../../lib/util-testsource';
import { loopThroughEffect } from '../../lib/feedback-loop-setup';
import { downstreamOf } from '../../lib/boolean-setup';
import { flattenGraph, makeGroup, ungroupNode } from '../../group';
import { upstream, validateGraph } from '../../graph';
import { harness } from '../../testing';
import { frozenNodes, insertCacheNodes } from '../../../ui/lib/bake';
import { autoLayout } from '../../../ui/lib/autolayout';
import { nodeRect } from '../../../ui/lib/layout';
import { feedsFromSignals } from '../../../io/signal-scope';
import { parseProjectText } from '../../../io/projects';
import { parseShared, prepareShare } from '../../../io/share';
import type { GraphDoc } from '../../types';

async function loopGraph() {
  const t = await harness([fadingSource('fl-fade', (f) => 0.1 + 0.05 * f)]);
  const { graph, node } = sourceChain(t, 'fl-fade', 'feedback', {}, { loop: true, duration: 1, width: 4, height: 4 });
  const r = loopThroughEffect(graph, t.registry, node);
  return { t, g: r.graph, fb: node, blur: r.effectId };
}

describe('walkers survive a loop through a delayed output', () => {
  it('graph walks, layout, bake, groups, signatures', async () => {
    const { t, g, fb, blur } = await loopGraph();
    expect(validateGraph(g, t.registry)).toEqual([]);
    expect(upstream(g, fb).has(blur)).toBe(true);
    expect(downstreamOf(g, fb).has(blur)).toBe(true);
    expect(feedsFromSignals(g, fb, new Set([blur]))).toBe(true);
    expect(frozenNodes(g, new Set()).size).toBe(0);
    expect(insertCacheNodes(g, t.registry, [fb, blur]).graph.nodes.length).toBeGreaterThanOrEqual(g.nodes.length);
    // layout: the loop lays out left to right, the back wire returns right to left
    const laid = autoLayout(g, t.registry);
    const at = (gr: GraphDoc, id: string) => gr.nodes.find((n) => n.id === id)!;
    expect(at(laid, blur).x).toBeGreaterThanOrEqual(at(laid, fb).x);
    expect(nodeRect(laid, at(laid, fb), t.registry.get('feedback')).w).toBeGreaterThan(0);
    // groups
    const made = makeGroup(g, t.registry, [fb, blur]);
    expect(flattenGraph(made.graph).graph.edges.length).toBe(g.edges.length);
    expect(ungroupNode(made.graph, made.group.id).graph.edges.length).toBe(g.edges.length);
    // signatures (structure) and an actual preview render
    expect(typeof t.engine.signatureOf(g, fb, 'image')).toBe('string');
    expect(typeof t.engine.signatureOf(made.graph, made.group.id, 'image')).toBe('string');
    expect(await t.evalGraph(g, fb, { quality: 'preview', seconds: 0.5 })).toBeTruthy();
  });

  it('a saved file with the loop opens, and shares', async () => {
    const { t, g, fb } = await loopGraph();
    const back = parseProjectText(JSON.stringify(g));
    expect(back.edges.length).toBe(g.edges.length);
    expect(validateGraph(back, t.registry)).toEqual([]);
    const shared = prepareShare(g, t.registry);
    const opened = parseShared(shared.doc, t.registry);
    expect(opened.graph.edges.some((e) => e.from.port === 'lastResult')).toBe(true);
    expect(opened.graph.edges.some((e) => e.to.node === fb && e.to.port === 'loopBack')).toBe(true);
  });
});
