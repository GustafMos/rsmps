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
const { moveDrag, turnDrag, sizePatch, depthDrag, axisMoveDrag, axisTurnDrag, axisDepth, ringTurnDrag, pivotDrag, pivotAt, pivotIsMiddle } = await import('./gizmo');
const { numberChoices, clampChoice } = await import('../lib/inputValue');
const { partNames, modelValue } = await import('../../engine/lib/model-value');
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

describe('axis lock', () => {
  const lens = lensOf(frameCamera([[0, 0, 0]]), 800, 600);
  it('a locked move writes only that one Move value, and the whole drag is one undo step', () => {
    for (const ax of ['x', 'y'] as const) {
      const ed = setup();
      const before = ed.state.graph;
      ed.beginHold();
      for (let i = 1; i <= 6; i++) ed.setObjectPose('a', axisMoveDrag(def, lens, [-1, 0, 0], ax, i * 15, -i * 9, 800, 600), 'ws:a:move');
      ed.endHold();
      const a = ed.level.nodes.find((n) => n.id === 'a')!;
      const keys = ['posX', 'posY', 'posZ'];
      const k = keys['xyz'.indexOf(ax)];
      expect(a.params[k]).not.toBe(ax === 'x' ? -1 : undefined);
      for (const o of keys.filter((x) => x !== k)) expect(a.params[o]).toBe(o === 'posX' ? -1 : undefined);
      ed.undo();
      expect(ed.state.graph).toBe(before);
    }
  });
  it('a locked turn changes only that Turn value; locked push / pull moves only along the axis', () => {
    const t = axisTurnDrag(def, lens, [10, 20, 30], 'y', 0.5);
    expect(Object.keys(t)).toEqual(['rotY']);
    expect(Math.abs(t.rotY - 20)).toBeGreaterThan(10);
    const d = axisDepth(def, [1, 2, 3], 'z', 2);
    expect(Object.keys(d)).toEqual(['posZ']);
    expect(d.posZ).toBeGreaterThan(3);
  });
  it('a ring drag writes only its own Rotate value, by the angle gone round the ring', () => {
    for (const ax of ['x', 'y', 'z'] as const) {
      const t = ringTurnDrag(def, [10, 20, 30], ax, Math.PI / 6);
      expect(Object.keys(t)).toEqual([`rot${ax.toUpperCase()}`]);
      expect(t[`rot${ax.toUpperCase()}`]).toBeCloseTo([10, 20, 30]['xyz'.indexOf(ax)] + 30, 1);
    }
  });
  it('a locked move never writes the other two axes, whatever the pointer does', () => {
    const patch = axisMoveDrag(def, lens, [0, 0, 0], 'z', 50, 50, 800, 600);
    expect(Object.keys(patch)).toEqual(['posZ']);
  });
});

describe('pivot', () => {
  it('Middle / Bottom-style changes move the pivot and Move together, so the object stays put', () => {
    const ed = setup();
    const a0 = ed.level.nodes.find((n) => n.id === 'a')!.params;
    expect(pivotIsMiddle(a0)).toBe(true);
    ed.setObjectPose('a', pivotAt(a0, [0, -0.5, 0]), 'ws:a:pivot');
    const a1 = ed.level.nodes.find((n) => n.id === 'a')!.params;
    expect(a1.pivotY).toBe(-0.5);
    expect(a1.posY).toBeCloseTo(-0.5, 3); // Move follows: the middle of the object did not move
    expect(pivotIsMiddle(a1)).toBe(false);
    ed.setObjectPose('a', pivotAt(a1, [0, 0, 0]), 'ws:a:pivot');
    const a2 = ed.level.nodes.find((n) => n.id === 'a')!.params;
    expect(pivotIsMiddle(a2)).toBe(true);
    expect(a2.posY).toBeCloseTo(0, 3);
  });
  it('dragging the pivot to a point keeps the object where it is', () => {
    const lens = lensOf(frameCamera([[0, 0, 0]]), 800, 600);
    const patch = pivotDrag({ posX: -1 }, lens, [-1, 0, 0], { x: 0.5, y: 0.5 }, { x: 0.55, y: 0.5 });
    expect(patch).not.toBeNull();
    expect(Object.keys(patch!).sort()).toEqual(['pivotX', 'pivotY', 'pivotZ', 'posX', 'posY', 'posZ']);
    expect(patch!.posX - patch!.pivotX).toBeCloseTo(-1, 2); // the middle is still at -1
  });
});

describe('names of the items of a wired value (dropdown for Part)', () => {
  const mk = (names: (string | undefined)[]) => modelValue(names.map((name) => ({ name, mesh: {} as never, matrix: [] })));
  it('lists the part names, with Part N where a part has none', () => {
    expect(partNames(mk(['Wheel', undefined, ' Body ']))).toEqual(['Wheel', 'Part 2', 'Body']);
  });
  it('Model Part asks for those names from its model wire only', () => {
    const p = (registry.get('model-part')!.params as Record<string, { namesFrom?: { input: string; list: (v: unknown) => string[] } }>).part;
    expect(p.namesFrom!.input).toBe('model');
    expect(p.namesFrom!.list(mk(['Wheel', 'Body']))).toEqual(['Wheel', 'Body']);
    expect(p.namesFrom!.list(null)).toEqual([]);
  });
  it('the options are numbered, and a number past the end picks the last one', () => {
    expect(numberChoices(['Wheel', 'Body'])).toEqual([{ value: '1', label: '1: Wheel' }, { value: '2', label: '2: Body' }]);
    expect(clampChoice(9, 2)).toBe('2');
    expect(clampChoice(0, 2)).toBe('1');
  });
});

function require_gizmo() {
  return gizmoMath;
}
import * as gizmoMath from '../viewer/gizmoMath';
