import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, connectError, setParam } from '../graph';
import { nodeRects, rectsIntersect } from '../../ui/lib/geometry';
import { registerBuiltins } from '../nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../types';
import { addWear, canChooseGrowth, canWear, chooseGrowth, WEAR_KINDS } from './wear-setup';

const reg = new Registry();
registerBuiltins(reg);
const measure = (g: GraphDoc) => nodeRects(g, reg);
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });
const valid = (g: GraphDoc) => {
  for (const e of g.edges) expect(connectError({ ...g, edges: g.edges.filter((x) => x.id !== e.id) }, reg, e.from, e.to)).toBeNull();
};
const wired = () => {
  const mat = addNode(empty(), reg, 'material', { x: 0, y: 0 });
  const obj = addNode(mat.graph, reg, 'object-3d', { x: 320, y: 0 });
  return { graph: connect(obj.graph, reg, { node: mat.node.id, port: 'material' }, { node: obj.node.id, port: 'material' }), mat: mat.node, obj: obj.node };
};

describe('wear setups', () => {
  it('is offered only for a material that is wired into something', () => {
    const alone = addNode(empty(), reg, 'material', { x: 0, y: 0 });
    expect(canWear(alone.graph, reg, alone.node)).toBe(false);
    const w = wired();
    expect(canWear(w.graph, reg, w.mat)).toBe(true);
    expect(canWear(w.graph, reg, w.obj)).toBe(false);
  });

  it('each kind puts a Mix Material between the material and what it fed, with a Wear Mask into Where', () => {
    for (const kind of WEAR_KINDS) {
      const w = wired();
      const r = addWear(w.graph, reg, w.mat.id, kind, measure);
      const into = (id: string) => Object.fromEntries(r.graph.edges.filter((e) => e.to.node === id).map((e) => [e.to.port, e.from.node]));
      expect(into(w.obj.id)).toEqual({ material: r.mixId });
      expect(into(r.mixId)).toMatchObject({ a: w.mat.id, where: r.maskId });
      expect(into(r.mixId).b).toBeTruthy();
      expect(r.graph.nodes.find((n) => n.id === w.obj.id)!.x).toBeGreaterThan(w.obj.x);
      valid(r.graph);
      // the two new nodes: left of the Mix Material, one under the other
      const at = (id: string) => r.graph.nodes.find((n) => n.id === id)!;
      const b = r.graph.edges.find((e) => e.to.node === r.mixId && e.to.port === 'b')!.from.node;
      expect(at(b).x).toBeLessThan(at(r.mixId).x);
      expect(at(r.maskId).x).toBe(at(b).x);
      expect(at(r.maskId).y).toBeGreaterThan(at(b).y);
      expect(at(r.mixId).params.raise).toBe({ edges: -0.0015, corners: 0.003, moss: 0.02, grime: 0.003 }[kind]);
    }
  });

  it('the new nodes lie on no other node, even on a crowded graph', () => {
    const w = wired();
    let g = w.graph;
    for (const [x, y] of [[0, 200], [0, 520], [320, 100], [300, 700]]) g = addNode(g, reg, 'wear-mask', { x, y }).graph;
    let r = addWear(g, reg, w.mat.id, 'moss', measure);
    r = addWear(r.graph, reg, r.mixId, 'edges', measure);
    const added = r.graph.nodes.filter((n) => !g.nodes.some((o) => o.id === n.id)).map((n) => n.id);
    const rects = measure(r.graph);
    for (const id of added) for (const [other, rect] of rects) if (other !== id) expect(rectsIntersect(rects.get(id)!, rect)).toBe(false);
  });

  it('worn edges show bare metal on a metal, and they stack on a Mix Material', () => {
    const w = wired();
    const metal = setParam(w.graph, w.mat.id, 'metallic', 1);
    const first = addWear(metal, reg, w.mat.id, 'edges', measure);
    const second = addWear(first.graph, reg, first.mixId, 'edges', measure);
    for (const r of [first, second]) {
      const b = r.graph.edges.find((e) => e.to.node === r.mixId && e.to.port === 'b')!;
      expect(r.graph.nodes.find((n) => n.id === b.from.node)!.params.metallic).toBe(1);
    }
    valid(second.graph);
  });

  it('choose where they grow: a Wear Mask of the upward faces into Where, once', () => {
    const s = addNode(empty(), reg, 'scatter-surface', { x: 400, y: 0 });
    const r = chooseGrowth(s.graph, reg, s.node.id);
    expect(r.graph.edges).toMatchObject([{ from: { node: r.maskId, port: 'mask' }, to: { node: s.node.id, port: 'where' } }]);
    expect(r.graph.nodes.find((n) => n.id === r.maskId)!.params.where).toBe('top');
    expect(canChooseGrowth(r.graph, reg, s.node)).toBe(true);
    expect(chooseGrowth(r.graph, reg, s.node.id)).toMatchObject({ created: false, maskId: r.maskId });
  });
});
