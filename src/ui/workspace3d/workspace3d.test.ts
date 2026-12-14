import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { Editor } = await import('../store/editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
const { lensOf } = await import('../viewer/gizmoMath');
const { frameCamera, pickObject, targetOf, workspaceGraph, workspaceMembers, opensWorkspace } = await import('./model');
const { popOutPart, mergeBack, canMergeBack } = await import('./pop');
const { moveDrag, turnDrag, sizePatch, depthDrag } = await import('./gizmo');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);
const def = registry.get('object-3d')!;

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const doc: GraphDoc = {
    ...createGraph('t'),
    nodes: [
      { id: 'a', type: 'object-3d', x: 0, y: 0, params: { posX: -1 } },
      { id: 'b', type: 'object-3d', x: 0, y: 100, params: { posX: 1 } },
      { id: 'sc', type: 'scene-3d', x: 300, y: 0, params: {} },
      { id: 'stray', type: 'object-3d', x: 0, y: 300, params: {} },
    ],
    edges: [
      { id: 'e1', from: { node: 'a', port: 'model' }, to: { node: 'sc', port: 'models' } },
      { id: 'e2', from: { node: 'b', port: 'model' }, to: { node: 'sc', port: 'models' } },
    ],
  } as GraphDoc;
  ed.loadGraph(doc);
  return ed;
}

describe('3D workspace', () => {
  it('opens for the four 3D node types only', () => {
    for (const t of ['scene-3d', 'object-3d', 'model-3d', 'modeler-3d']) expect(opensWorkspace({ type: t })).toBe(true);
    expect(opensWorkspace({ type: 'output' })).toBe(false);
  });

  it('lists only what is wired into the scene', () => {
    const ed = setup();
    expect(workspaceMembers(ed.level, 'sc', registry).map((m) => m.id)).toEqual(['a', 'b']);
    expect(workspaceMembers(ed.level, 'a', registry).map((m) => m.id)).toEqual(['a']);
  });

  it('draws a copy at its own size and leaves the project alone', () => {
    const ed = setup();
    const g = workspaceGraph(ed.state.graph, 'sc', frameCamera([[0, 0, 0]]), 777, 555, registry);
    expect(g.project.width).toBe(777);
    expect(g.project.height).toBe(555);
    expect(ed.state.graph.project.width).not.toBe(777);
  });

  it('a click picks the nearest object under it, or nothing', () => {
    const cam = frameCamera([[-1, 0, 0], [1, 0, 0]]);
    const lens = lensOf(cam, 800, 600);
    const targets = [targetOf('a', { posX: -1 }), targetOf('b', { posX: 1 })];
    // aim at each object's own centre
    const { projectPoint } = require_gizmo();
    const pa = projectPoint(lens, targets[0].pos);
    const pb = projectPoint(lens, targets[1].pos);
    expect(pickObject(lens, targets, pa.x, pa.y)).toBe('a');
    expect(pickObject(lens, targets, pb.x, pb.y)).toBe('b');
    expect(pickObject(lens, targets, 0.02, 0.02)).toBeNull();
  });

  it('a move drag changes Position only, and the whole drag is one undo step', () => {
    const ed = setup();
    const lens = lensOf(frameCamera([[-1, 0, 0], [1, 0, 0]]), 800, 600);
    const before = ed.state.graph;
    ed.beginHold();
    for (let i = 1; i <= 8; i++) {
      const patch = moveDrag(def, lens, [-1, 0, 0], { x: 0.5, y: 0.5 }, { x: 0.5 + i * 0.02, y: 0.5 });
      ed.setObjectPose('a', patch!, 'ws:a:move');
    }
    ed.endHold();
    const a = ed.level.nodes.find((n) => n.id === 'a')!;
    expect(a.params.posX).not.toBe(-1);
    expect(a.params.rotX).toBeUndefined();
    expect(ed.level.nodes.find((n) => n.id === 'b')!.params.posX).toBe(1);
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('turn, size and push/pull write their own params, one undo step each', () => {
    const ed = setup();
    const lens = lensOf(frameCamera([[0, 0, 0]]), 800, 600);
    const before = ed.state.graph;
    ed.beginHold();
    const t = turnDrag(def, lens, [0, 0, 0], [0, 0, 0], 40, 10, 60);
    ed.setObjectPose('b', t.patch, 'ws:b:turn');
    ed.endHold();
    expect(Object.keys(t.patch)).toEqual(['rotX', 'rotY', 'rotZ']);
    expect(ed.level.nodes.find((n) => n.id === 'b')!.params.rotY).not.toBe(0);
    ed.beginHold();
    ed.setParams('b', sizePatch(def, 1, 50, 100), 'ws:b:size');
    ed.endHold();
    expect(ed.level.nodes.find((n) => n.id === 'b')!.params.objectScale).toBeCloseTo(2, 1);
    ed.beginHold();
    ed.setObjectPose('b', depthDrag(def, lens, [1, 0, 0], 60), 'ws:b:move');
    ed.endHold();
    ed.undo();
    ed.undo();
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('size stays inside the limits of the setting', () => {
    const p = sizePatch(def, 1, 10, 100000);
    expect(p.objectScale).toBeLessThanOrEqual((def.params.objectScale as { max: number }).max);
  });
});

describe('pop out a part, merge it back', () => {
  const edgeOf = (ed: InstanceType<typeof Editor>) => ed.level.edges.find((e) => e.to.node === 'sc' && e.from.node === 'a')!;

  it('puts a Model Part between the model and the scene, with Part and Rest both wired into it', () => {
    const ed = setup();
    let id = '';
    ed.editLevel((g) => {
      const r = popOutPart(g, registry, edgeOf(ed).id, 2);
      id = r.nodeId;
      return r.graph;
    });
    const l = ed.level;
    const wires = l.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(wires).toContain(`a.model>${id}.model`);
    expect(wires).toContain(`${id}.part>sc.models`);
    expect(wires).toContain(`${id}.rest>sc.models`);
    expect(wires).not.toContain('a.model>sc.models');
    expect(l.nodes.find((n) => n.id === id)!.params.part).toBe(2);
    expect(workspaceMembers(l, 'sc', registry).map((m) => m.id)).toEqual([id, 'b']);
    expect(workspaceMembers(l, 'sc', registry)[0].wires.map((w) => w.port)).toEqual(['part', 'rest']);
  });

  it('pop out is one undo step, merge back is one undo step, and merge back restores the original wire', () => {
    const ed = setup();
    const before = ed.state.graph;
    let id = '';
    ed.editLevel((g) => {
      const r = popOutPart(g, registry, edgeOf(ed).id, 1);
      id = r.nodeId;
      return r.graph;
    });
    const popped = ed.state.graph;
    expect(canMergeBack(ed.level, ed.level.nodes.find((n) => n.id === id))).toBe(true);
    ed.editLevel((g) => mergeBack(g, registry, id).graph);
    const l = ed.level;
    expect(l.nodes.some((n) => n.id === id)).toBe(false);
    expect(l.edges.filter((e) => e.to.node === 'sc').map((e) => `${e.from.node}.${e.from.port}`).sort()).toEqual(['a.model', 'b.model']);
    expect(l.edges.length).toBe(before.edges.length);
    ed.undo();
    expect(ed.state.graph).toBe(popped);
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('a second pop out from the Rest wire chains, and merging it back leaves the first alone', () => {
    const ed = setup();
    let first = '';
    ed.editLevel((g) => {
      const r = popOutPart(g, registry, edgeOf(ed).id, 1);
      first = r.nodeId;
      return r.graph;
    });
    const rest = ed.level.edges.find((e) => e.from.node === first && e.from.port === 'rest')!;
    let second = '';
    ed.editLevel((g) => {
      const r = popOutPart(g, registry, rest.id, 1);
      second = r.nodeId;
      return r.graph;
    });
    ed.editLevel((g) => mergeBack(g, registry, second).graph);
    const wires = ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(wires).toContain(`${first}.rest>sc.models`);
    expect(wires).toContain(`${first}.part>sc.models`);
    expect(ed.level.nodes.some((n) => n.id === second)).toBe(false);
  });
});

function require_gizmo() {
  return gizmoMath;
}
import * as gizmoMath from '../viewer/gizmoMath';
