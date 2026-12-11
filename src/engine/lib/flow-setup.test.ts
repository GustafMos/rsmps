import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canFlowThroughPicture, flowThroughPicture } from './flow-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('flow through this picture (one-step setup)', () => {
  it('wires the picture to a dot portrait and a flow that is slowed down by the same picture, all valid', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    expect(canFlowThroughPicture(t.node, reg)).toBe(true);
    const r = flowThroughPicture(t.graph, reg, t.node.id);
    expect(r.created).toBe(true);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['camera', 'color', 'draw-points', 'draw-points', 'gradient-map', 'simulate-points', 'stack', 'text', 'to-points', 'to-points']);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    const sim = r.graph.nodes.find((n) => n.type === 'simulate-points')!;
    // the picture is wired into Slow down (a real wire), and the flow is born from To Points "Brighter parts more"
    expect(r.graph.edges.some((e) => e.from.node === t.node.id && e.to.node === sim.id && e.to.port === 'slow')).toBe(true);
    const born = r.graph.edges.find((e) => e.to.node === sim.id && e.to.port === 'points')!;
    expect(r.graph.nodes.find((n) => n.id === born.from.node)?.params.places).toBe('bright');
    // the dot portrait goes through the Gradient Map first
    const warm = r.graph.nodes.find((n) => n.type === 'gradient-map')!;
    expect(r.graph.edges.some((e) => e.from.node === t.node.id && e.to.node === warm.id)).toBe(true);
    // one flat camera feeds both Draw Points
    const cam = r.graph.nodes.find((n) => n.type === 'camera')!;
    expect(r.graph.edges.filter((e) => e.from.node === cam.id).map((e) => r.graph.nodes.find((n) => n.id === e.to.node)?.type)).toEqual(['draw-points', 'draw-points']);
    // black is the bottom layer, the flow the top one
    const stackEdges = r.graph.edges.filter((e) => e.to.node === r.stackId);
    expect(r.graph.nodes.find((n) => n.id === stackEdges[0].from.node)?.type).toBe('color');
    expect(r.graph.edges.some((e) => e.from.node === sim.id && r.graph.nodes.find((n) => n.id === e.to.node)?.type === 'draw-points')).toBe(true);
    expect(stackEdges).toHaveLength(3);
  });

  it('is pure: the input graph is not changed, so the editor can undo it in one step', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    const before = JSON.stringify(t.graph);
    flowThroughPicture(t.graph, reg, t.node.id);
    expect(JSON.stringify(t.graph)).toBe(before);
  });

  it('what the picture fed before now comes from the stack', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    const o = addNode(t.graph, reg, 'image-out', { x: 400, y: 0 }, {});
    const g = connect(o.graph, reg, { node: t.node.id, port: 'image' }, { node: o.node.id, port: 'image' });
    const r = flowThroughPicture(g, reg, t.node.id);
    const feed = r.graph.edges.filter((e) => e.to.node === o.node.id);
    expect(feed).toHaveLength(1);
    expect(feed[0].from.node).toBe(r.stackId);
  });

  it('does not add a second one when the picture already flows', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    const a = flowThroughPicture(t.graph, reg, t.node.id);
    const b = flowThroughPicture(a.graph, reg, t.node.id);
    expect(b.created).toBe(false);
    expect(b.stackId).toBe(a.stackId);
    expect(b.graph.nodes).toHaveLength(a.graph.nodes.length);
  });

  it('refuses a node with no picture', () => {
    const reg = registry();
    const s = addNode(empty(), reg, 'simulate-points', { x: 0, y: 0 }, {});
    expect(() => flowThroughPicture(s.graph, reg, s.node.id)).toThrow();
  });
});
