import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc, type ModelPart } from '../types';
import { addLight, inNoScene, lightWithLamps, stageOf, THREE_POINT, threePointLamps, threePointLight } from './light-setup';
import { relightThis } from './relight-setup';

const reg = new Registry();
registerBuiltins(reg);
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });
const valid = (g: GraphDoc) => {
  for (const e of g.edges) expect(connectError({ ...g, edges: g.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
};
const lamps = (g: GraphDoc) => g.nodes.filter((n) => n.type === 'light-3d');

describe('lamp setups', () => {
  it('adds a Light to a 3D Scene and to a Relight', () => {
    for (const [type, port] of [['scene-3d', 'models'], ['relight', 'lights']] as const) {
      const host = addNode(empty(), reg, type, { x: 0, y: 0 });
      const r = addLight(host.graph, reg, host.node.id);
      expect(r.graph.edges).toMatchObject([{ from: { node: r.lightId, port: 'model' }, to: { node: host.node.id, port } }]);
      valid(r.graph);
    }
  });

  it('adds a Light to either depth smoke node', () => {
    for (const type of ['smoke-from-depth', 'depth-fire-smoke']) {
      const host = addNode(empty(), reg, type, { x: 0, y: 0 });
      const r = addLight(host.graph, reg, host.node.id);
      expect(r.graph.edges).toMatchObject([{ to: { node: host.node.id, port: 'lights' } }]);
      valid(r.graph);
    }
  });

  it('three-point light on a 3D Scene: three named lamps, sun off, and a second press adds nothing', () => {
    const scene = addNode(empty(), reg, 'scene-3d', { x: 0, y: 0 });
    const r = threePointLight(scene.graph, reg, scene.node.id);
    expect(lamps(r.graph).map((n) => n.label)).toEqual([...THREE_POINT]);
    expect(lamps(r.graph).map((n) => n.params.kind)).toEqual(['area', 'point', 'spot']);
    expect(lamps(r.graph)[1].params.shadows).toBe(false);
    expect(r.graph.edges.filter((e) => e.to.node === scene.node.id && e.to.port === 'models')).toHaveLength(3);
    expect(r.graph.nodes.find((n) => n.id === scene.node.id)!.params).toMatchObject({ sun: 0, ambient: 0.1 });
    expect(r.graph.nodes.find((n) => n.id === r.keyId)!.label).toBe('Key light');
    valid(r.graph);
    const again = threePointLight(r.graph, reg, scene.node.id);
    expect(again).toMatchObject({ created: false, keyId: r.keyId });
    expect(again.graph).toBe(r.graph);
  });

  it('after "Relight this" the untouched lamp becomes the Key light', () => {
    const src = addNode(empty(), reg, 'media-in', { x: 0, y: 0 });
    const a = relightThis(src.graph, reg, src.node.id);
    const r = threePointLight(a.graph, reg, a.relightId);
    expect(lamps(r.graph)).toHaveLength(3);
    expect(r.keyId).toBe(a.lightId);
    // the rim of a picture stays close behind it
    expect(Number(lamps(r.graph).find((n) => n.label === 'Rim light')!.params.posZ)).toBeCloseTo(0.5, 2);
    // a lamp that was moved is left alone
    const moved = { ...a.graph, nodes: a.graph.nodes.map((n) => (n.id === a.lightId ? { ...n, params: { ...n.params, posX: 1 } } : n)) };
    expect(lamps(threePointLight(moved, reg, a.relightId).graph)).toHaveLength(4);
  });

  it('sizes and aims them from what stands in the scene, not from the floor', () => {
    const part = (min: number[], max: number[], at: number[]) => ({ mesh: { triangleCount: 2, bounds: { min, max } }, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at, 1] }) as unknown as ModelPart;
    const figure = part([-1, -2, -1], [1, 2, 1], [5, 0, 0]);
    const floor = part([-20, -0.01, -20], [20, 0.01, 20], [0, -2, 0]);
    const stage = stageOf([floor, figure]);
    expect(stage.center).toEqual([5, 0, 0]);
    expect(stage.size).toBe(2);
    const [key, fill, rim] = threePointLamps(stage, false).map((l) => l.params as Record<string, number>);
    for (const l of [key, fill, rim]) expect(l.aimX).toBe(5);
    // key front left and high, fill front right, rim behind and high
    expect([key.posX < 5, key.posZ < 0, key.posY > 2]).toEqual([true, true, true]);
    expect([fill.posX > 5, fill.posZ < 0]).toEqual([true, true]);
    expect([rim.posZ > 0, rim.posY > 2]).toEqual([true, true]);
  });

  it('"Light with lamps" puts a model in a 3D Scene with one Light', () => {
    const obj = addNode(empty(), reg, 'object-3d', { x: 0, y: 0 });
    const out = addNode(obj.graph, reg, 'image-out', { x: 300, y: 0 });
    const g = connect(out.graph, reg, { node: obj.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
    expect(inNoScene(g, obj.node.id)).toBe(true);
    const r = lightWithLamps(g, reg, obj.node.id);
    expect(lamps(r.graph)).toHaveLength(1);
    expect(r.graph.edges.filter((e) => e.to.node === r.sceneId && e.to.port === 'models')).toHaveLength(2);
    expect(r.graph.edges.find((e) => e.to.node === out.node.id)!.from.node).toBe(r.sceneId);
    expect(inNoScene(r.graph, obj.node.id)).toBe(false);
    valid(r.graph);
  });
});
