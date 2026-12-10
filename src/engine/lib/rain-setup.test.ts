import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canRainOnPicture, rainOnPicture } from './rain-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('rain onto this picture (one-step setup)', () => {
  it('wires a picture to To Points (Top edges), Simulate Points (bump into the same picture), Draw Points, the dotted portrait and a Stack, all valid', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    expect(canRainOnPicture(t.node, reg)).toBe(true);
    const r = rainOnPicture(t.graph, reg, t.node.id);
    const types = r.graph.nodes.map((n) => n.type).sort();
    expect(types).toEqual(['camera', 'color', 'draw-points', 'draw-points', 'gradient-map', 'simulate-points', 'stack', 'text', 'to-points', 'to-points']);
    expect(r.graph.edges).toHaveLength(12);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    // one flat camera feeds both Draw Points
    const cam = r.graph.nodes.find((n) => n.type === 'camera')!;
    expect(cam.params.projection).toBe('orthographic');
    const camWires = r.graph.edges.filter((e) => e.from.node === cam.id);
    expect(camWires.map((e) => r.graph.nodes.find((n) => n.id === e.to.node)?.type)).toEqual(['draw-points', 'draw-points']);
    expect(camWires.every((e) => e.to.port === 'camera')).toBe(true);
    const sim = r.graph.nodes.find((n) => n.type === 'simulate-points')!;
    expect(r.graph.edges.some((e) => e.from.node === t.node.id && e.to.node === sim.id && e.to.port === 'collide')).toBe(true);
    expect(r.graph.nodes.find((n) => n.type === 'to-points' && n.params.places === 'top')).toBeTruthy();
    expect(r.graph.nodes.find((n) => n.id === r.stackId)?.type).toBe('stack');
    // the first wire is the bottom layer, the last the top one: black, the portrait, the rain
    const stackEdges = r.graph.edges.filter((e) => e.to.node === r.stackId);
    expect(r.graph.nodes.find((n) => n.id === stackEdges[stackEdges.length - 1].from.node)?.params.look).toBe('square');
    // the portrait is tinted orange by its own brightness, and a black colour is the bottom layer
    const warm = r.graph.nodes.find((n) => n.type === 'gradient-map')!;
    expect(stackEdges.some((e) => e.from.node === warm.id)).toBe(true);
    expect(r.graph.edges.some((e) => e.to.node === warm.id && r.graph.nodes.find((n) => n.id === e.from.node)?.params.look === 'round')).toBe(true);
    const last = r.graph.nodes.find((n) => n.id === stackEdges[0].from.node)!;
    expect(last.type).toBe('color');
    expect(last.params.color).toEqual([0, 0, 0, 1]);
  });

  it('does not add a second one when the picture already rains', () => {
    const reg = registry();
    const t = addNode(empty(), reg, 'text', { x: 0, y: 0 }, {});
    const a = rainOnPicture(t.graph, reg, t.node.id);
    const b = rainOnPicture(a.graph, reg, t.node.id);
    expect(b.created).toBe(false);
    expect(b.graph.nodes).toHaveLength(a.graph.nodes.length);
  });

  it('refuses a node with no picture', () => {
    const reg = registry();
    const s = addNode(empty(), reg, 'simulate-points', { x: 0, y: 0 }, {});
    expect(() => rainOnPicture(s.graph, reg, s.node.id)).toThrow();
  });
});
