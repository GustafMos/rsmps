import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canRainInScene, rainInScene } from './rain-depth-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('rain in this scene (one-step setup)', () => {
  it('adds Live Depth fed by the camera and Rain with Picture and Depth wired, all valid', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    expect(canRainInScene(cam.node, reg)).toBe(true);
    const r = rainInScene(cam.graph, reg, cam.node.id);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['camera-in', 'depth-live', 'rain-on-depth']);
    expect(r.graph.edges).toHaveLength(3);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    expect(r.graph.edges.filter((e) => e.to.node === r.rainId).map((e) => e.to.port).sort()).toEqual(['depth', 'image']);
  });

  it('adds nothing twice, and reuses a Live Depth the source already feeds', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    const a = rainInScene(cam.graph, reg, cam.node.id);
    const b = rainInScene(a.graph, reg, cam.node.id);
    expect(b).toMatchObject({ created: false, rainId: a.rainId });
    expect(b.graph).toBe(a.graph);
    const noRain = { ...a.graph, nodes: a.graph.nodes.filter((n) => n.id !== a.rainId), edges: a.graph.edges.filter((e) => e.to.node !== a.rainId) };
    const c = rainInScene(noRain, reg, cam.node.id);
    expect(c.graph.nodes.filter((n) => n.type === 'depth-live')).toHaveLength(1);
  });

  it('is offered on picture sources only', () => {
    const reg = registry();
    const rain = addNode(empty(), reg, 'rain-on-depth', { x: 0, y: 0 }, {});
    expect(canRainInScene(rain.node, reg)).toBe(false);
    expect(() => rainInScene(rain.graph, reg, rain.node.id)).toThrow();
  });
});
