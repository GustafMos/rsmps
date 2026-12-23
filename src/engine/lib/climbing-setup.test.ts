import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { canGrowIvy, growIvy } from './climbing-setup';

const reg = new Registry();
registerBuiltins(reg);
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });

const inScene = () => {
  const obj = addNode(empty(), reg, 'object-3d', { x: 0, y: 0 });
  const scene = addNode(obj.graph, reg, 'scene-3d', { x: 320, y: 0 });
  return { graph: connect(scene.graph, reg, { node: obj.node.id, port: 'model' }, { node: scene.node.id, port: 'models' }), obj: obj.node, scene: scene.node };
};

describe('grow ivy on it', () => {
  it('is offered only for a model that stands in a 3D Scene and has no ivy yet', () => {
    const alone = addNode(empty(), reg, 'object-3d', { x: 0, y: 0 });
    expect(canGrowIvy(alone.graph, reg, alone.node)).toBe(false);
    const s = inScene();
    expect(canGrowIvy(s.graph, reg, s.obj)).toBe(true);
    expect(canGrowIvy(s.graph, reg, s.scene)).toBe(false);
    const r = growIvy(s.graph, reg, s.obj.id);
    expect(canGrowIvy(r.graph, reg, s.obj)).toBe(false);
    expect(canGrowIvy(r.graph, reg, r.graph.nodes.find((n) => n.id === r.plantId))).toBe(false);
  });

  it('wires the model into Climbs on and the plant into the same scene', () => {
    const s = inScene();
    const r = growIvy(s.graph, reg, s.obj.id);
    const wires = r.graph.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(wires).toContain(`${s.obj.id}.model>${r.plantId}.surface`);
    expect(wires).toContain(`${r.plantId}.model>${s.scene.id}.models`);
    expect(wires).toContain(`${s.obj.id}.model>${s.scene.id}.models`);
    for (const e of r.graph.edges) expect(connectError({ ...r.graph, edges: r.graph.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
  });
});
