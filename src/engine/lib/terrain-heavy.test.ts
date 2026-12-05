import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { createGraph } from '../graph';
import { bestQualityGraph, liveWarnings } from './work-mode';
import type { GraphDoc, NodeInstance } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const graphOf = (nodes: NodeInstance[]): GraphDoc => ({ ...createGraph('t'), nodes });

describe('terrain heavy entries', () => {
  it('raises generator Detail to Ultra and leaves simulations alone', () => {
    const g = graphOf([node('m', 'terrain-mountains', { detail: '512' }), node('e', 'terrain-erosion')]);
    const r = bestQualityGraph(g, registry);
    expect(r.graph.nodes[0].params.detail).toBe('4096');
    expect(r.graph.nodes[1].params).toEqual({});
    expect(r.changes.map((c) => c.nodeId)).toEqual(['m']);
    expect(g.nodes[0].params.detail).toBe('512');
  });

  it('never lowers a Huge or Ultra Detail, and defaults (Medium) are raised', () => {
    const g = graphOf([node('a', 'terrain-hills', { detail: '8192' }), node('b', 'terrain-dunes', { detail: '4096' }), node('c', 'terrain-shape')]);
    const r = bestQualityGraph(g, registry);
    expect(r.graph.nodes[0].params.detail).toBe('8192');
    expect(r.graph.nodes[1].params.detail).toBe('4096');
    expect(r.graph.nodes[2].params.detail).toBe('4096');
  });

  it('raises the triangle Detail of Terrain to 3D Model to its highest', () => {
    const r = bestQualityGraph(graphOf([node('t', 'terrain-model')]), registry);
    expect(r.graph.nodes[0].params.detail).toBe('512');
  });

  it('warns for a simulation only when its trigger is on', () => {
    const sims = ['terrain-snow', 'terrain-glacier', 'terrain-coastline', 'terrain-lakes', 'terrain-crumble', 'terrain-erosion'];
    const on = liveWarnings(graphOf(sims.map((t) => node(t, t, { seamless: true }))), registry);
    expect(on.map((w) => w.nodeId).sort()).toEqual([...sims].sort());
    const off = liveWarnings(graphOf(sims.map((t) => node(t, t, { seamless: false }))), registry);
    expect(off).toEqual([]);
    const long = liveWarnings(graphOf([node('e', 'terrain-erosion', { time: 1 })]), registry);
    expect(long[0].text).toMatch(/Long erosion/);
  });
});
