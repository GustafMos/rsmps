import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { isOrbitable } from '../../ui/viewer/orbitView';
import { canRelight, relightThis } from './relight-setup';

const registry = (): Registry => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

describe('relight this (one-step setup)', () => {
  it('adds Live Depth, Relight and Light, all wired and valid', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    expect(canRelight(cam.node, reg)).toBe(true);
    const r = relightThis(cam.graph, reg, cam.node.id);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['depth-live', 'light-3d', 'media-in', 'relight']);
    expect(r.graph.edges).toHaveLength(4);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
    expect(r.graph.edges.filter((e) => e.to.node === r.relightId).map((e) => e.to.port).sort()).toEqual(['depth', 'image', 'lights']);
    expect(r.graph.nodes.find((n) => n.id === r.lightId)?.type).toBe('light-3d');
  });

  it('does not offer Orbit view on the relit picture', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    const r = relightThis(cam.graph, reg, cam.node.id);
    expect(isOrbitable(r.graph, r.relightId, reg)).toBe(false);
  });

  it('adds nothing the second time', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'camera-in', { x: 0, y: 0 }, {});
    const a = relightThis(cam.graph, reg, cam.node.id);
    const b = relightThis(a.graph, reg, cam.node.id);
    expect(b).toMatchObject({ created: false, relightId: a.relightId, lightId: a.lightId });
    expect(b.graph).toBe(a.graph);
  });

  it('reuses an AI Depth the source already feeds', () => {
    const reg = registry();
    const cam = addNode(empty(), reg, 'media-in', { x: 0, y: 0 }, {});
    const ai = addNode(cam.graph, reg, 'depth-ai', { x: 0, y: 0 }, {});
    const wired = connect(ai.graph, reg, { node: cam.node.id, port: 'image' }, { node: ai.node.id, port: 'image' });
    const r = relightThis(wired, reg, cam.node.id);
    expect(r.graph.nodes.filter((n) => n.type === 'depth-live')).toHaveLength(0);
    expect(r.graph.edges.find((e) => e.to.node === r.relightId && e.to.port === 'depth')?.from.node).toBe(ai.node.id);
  });

  it('is offered on picture sources only', () => {
    const reg = registry();
    const lamp = addNode(empty(), reg, 'light-3d', { x: 0, y: 0 }, {});
    expect(canRelight(lamp.node, reg)).toBe(false);
    expect(() => relightThis(lamp.graph, reg, lamp.node.id)).toThrow();
  });
});
