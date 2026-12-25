import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canSetSmokeOnFire, canTurnIntoFireSmoke, canTurnIntoSmoke, setSmokeOnFire, turnIntoFireSmoke, turnIntoSmoke } from './smoke-depth-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('turn into smoke (one-step setup)', () => {
  it('adds Live Depth fed by the camera and Depth Smoke with Picture and Depth wired, all valid', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    expect(canTurnIntoSmoke(cam.node, reg)).toBe(true);
    const r = turnIntoSmoke(cam.graph, reg, cam.node.id);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['camera-in', 'depth-live', 'smoke-from-depth']);
    expect(r.graph.edges).toHaveLength(3);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    expect(r.graph.edges.filter((e) => e.to.node === r.smokeId).map((e) => e.to.port).sort()).toEqual(['depth', 'image']);
  });

  it('adds nothing twice, and reuses a Live Depth the source already feeds', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    const a = turnIntoSmoke(cam.graph, reg, cam.node.id);
    const b = turnIntoSmoke(a.graph, reg, cam.node.id);
    expect(b).toMatchObject({ created: false, smokeId: a.smokeId });
    expect(b.graph).toBe(a.graph);
    const noSmoke = { ...a.graph, nodes: a.graph.nodes.filter((n) => n.id !== a.smokeId), edges: a.graph.edges.filter((e) => e.to.node !== a.smokeId) };
    const c = turnIntoSmoke(noSmoke, reg, cam.node.id);
    expect(c.graph.nodes.filter((n) => n.type === 'depth-live')).toHaveLength(1);
  });

  it('is offered on picture sources only', () => {
    const reg = registry();
    const smoke = addNode(empty(), reg, 'smoke-from-depth', { x: 0, y: 0 }, {});
    expect(canTurnIntoSmoke(smoke.node, reg)).toBe(false);
    expect(() => turnIntoSmoke(smoke.graph, reg, smoke.node.id)).toThrow();
  });
});

describe('turn into fire and smoke (one-step setup)', () => {
  it('adds Live Depth and Depth Fire & Smoke, all wired and valid, and nothing twice', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    expect(canTurnIntoFireSmoke(cam.node, reg)).toBe(true);
    const r = turnIntoFireSmoke(cam.graph, reg, cam.node.id);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['camera-in', 'depth-fire-smoke', 'depth-live']);
    expect(r.graph.edges).toHaveLength(3);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    expect(r.graph.edges.filter((e) => e.to.node === r.fireId).map((e) => e.to.port).sort()).toEqual(['depth', 'image']);
    expect(turnIntoFireSmoke(r.graph, reg, cam.node.id)).toMatchObject({ created: false, fireId: r.fireId });
  });

  it('shares the Live Depth with a Depth Smoke on the same picture, and does not sit on it', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    const a = turnIntoSmoke(cam.graph, reg, cam.node.id);
    const b = turnIntoFireSmoke(a.graph, reg, cam.node.id);
    expect(b.graph.nodes.filter((n) => n.type === 'depth-live')).toHaveLength(1);
    const smoke = b.graph.nodes.find((n) => n.id === a.smokeId)!;
    const fire = b.graph.nodes.find((n) => n.id === b.fireId)!;
    expect(Math.abs(smoke.y - fire.y)).toBeGreaterThanOrEqual(160);
    expect(() => turnIntoFireSmoke(b.graph, reg, fire.id)).toThrow();
  });
});

describe('set it on fire (one step on a Depth Smoke)', () => {
  it('adds Depth Fire & Smoke fed by the same wires and settings; the old node and its wires stay', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    const a = turnIntoSmoke(cam.graph, reg, cam.node.id);
    let g = a.graph;
    const mask = addNode(g, reg, 'person-mask', { x: 0, y: 900 }, {});
    g = connect(mask.graph, reg, { node: mask.node.id, port: 'mask' }, { node: a.smokeId, port: 'mask' });
    for (const y of [1200, 1500]) {
      const l = addNode(g, reg, 'light-3d', { x: 0, y }, {});
      g = connect(l.graph, reg, { node: l.node.id, port: 'model' }, { node: a.smokeId, port: 'lights' });
    }
    const view = addNode(g, reg, 'camera', { x: 0, y: 1800 }, {});
    g = connect(view.graph, reg, { node: view.node.id, port: 'camera' }, { node: a.smokeId, port: 'camera' });
    g = { ...g, nodes: g.nodes.map((n) => (n.id === a.smokeId ? { ...n, params: { ...n.params, far: 0.6 } } : n)) };

    const smoke = g.nodes.find((n) => n.id === a.smokeId)!;
    expect(canSetSmokeOnFire(smoke, reg)).toBe(true);
    const r = setSmokeOnFire(g, reg, a.smokeId);
    expect(r.created).toBe(true);
    const into = (doc: GraphDoc, id: string) => doc.edges.filter((e) => e.to.node === id).map((e) => `${e.from.node}.${e.from.port}>${e.to.port}`);
    expect(into(r.graph, r.fireId)).toEqual(into(g, a.smokeId));
    expect(into(r.graph, a.smokeId)).toEqual(into(g, a.smokeId));
    for (const e of g.edges) expect(r.graph.edges).toContainEqual(e);
    expect(r.graph.nodes.find((n) => n.id === a.smokeId)).toEqual(smoke);
    expect(r.graph.nodes.find((n) => n.id === r.fireId)!.params.far).toBe(0.6);
    expect(setSmokeOnFire(r.graph, reg, a.smokeId)).toMatchObject({ created: false, fireId: r.fireId });
    expect(canSetSmokeOnFire(r.graph.nodes.find((n) => n.id === r.fireId), reg)).toBe(false);
  });
});
