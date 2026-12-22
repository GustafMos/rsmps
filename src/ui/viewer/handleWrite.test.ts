import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('../store/editor');
const { Registry } = await import('../../engine/define');
const { defaultParams: defaultParamsOf } = await import('../../engine/engine');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph, validateGraph } = await import('../../engine/graph');
const { ensureOffset, offsetSourceOf } = await import('../../engine/lib/offset-setup');
const { keyedSettings } = await import('./keyedHandles');
const { startDrag, writeDrag } = await import('./handleWrite');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);
const def = registry.get('object-3d')!;
let seconds = 0;

/** A 3D Object with `wires` into it: [source type, its output, the object's port]. */
function setup(wires: [string, string, string][] = []) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds }) } } as unknown as Io;
  const ed = new Editor(io);
  const obj = addNode(createGraph('t'), registry, 'object-3d', { x: 900, y: 0 });
  let g = obj.graph;
  wires.forEach(([type, out, port], i) => {
    const src = addNode(g, registry, type, { x: 0, y: i * 300 });
    g = connect(src.graph, registry, { node: src.node.id, port: out }, { node: obj.node.id, port });
  });
  g.project = { ...g.project, duration: 4, fps: 10, loop: true };
  ed.loadGraph(g);
  return { ed, id: obj.node.id };
}
const nodesOf = (ed: InstanceType<typeof Editor>, type: string) => ed.level.nodes.filter((n) => n.type === type);
const srcOf = (g: GraphDoc, node: string, port: string) => g.edges.find((e) => e.to.node === node && e.to.port === port)!.from.node;
const shownOf = (ed: InstanceType<typeof Editor>, id: string, over: Record<string, number>) => ({ ...defaultParamsOf(def), ...ed.level.nodes.find((n) => n.id === id)!.params, ...over });
/** One drag, as XformGizmo does it: the handle started at `shown`, then went through `steps`. */
function dragOf(ed: InstanceType<typeof Editor>, id: string, shown: Record<string, number>, steps: Record<string, number>[], cancel = false) {
  const keyed = keyedSettings(ed.level, id, def);
  const offsets = new Set(Object.keys(shown).filter((k) => !keyed.has(k) && offsetSourceOf(ed.level, registry, id, k)));
  ed.beginHold();
  const drag = startDrag(ed, id, shownOf(ed, id, shown), keyed, offsets);
  for (const s of steps) writeDrag(ed, id, def, drag, s, 'giz:t:move');
  ed.endHold(cancel);
}

describe('a 3D handle on a setting behind another wire', () => {
  it('a drag adds a Math node with real wires, offsets by the movement, and is one undo step', () => {
    const { ed, id } = setup([['animate', 'value', 'posX']]);
    const before = ed.level;
    const lfo = srcOf(before, id, 'posX');
    // the LFO gave 0.3 when the drag started
    dragOf(ed, id, { posX: 0.3 }, [{ posX: 0.5, posY: 0.1 }, { posX: 1.3, posY: 0.2 }]);
    const math = nodesOf(ed, 'math')[0];
    expect(nodesOf(ed, 'math')).toHaveLength(1);
    expect(math.params).toMatchObject({ op: 'add', b: 1 });
    expect(srcOf(ed.level, math.id, 'a')).toBe(lfo);
    expect(srcOf(ed.level, id, 'posX')).toBe(math.id);
    expect(ed.level.nodes.find((n) => n.id === id)!.params.posY).toBe(0.2);
    expect(validateGraph(ed.level, registry)).toEqual([]);
    ed.undo();
    expect(ed.level.edges).toEqual(before.edges);
    expect(ed.level.nodes.map((n) => [n.id, n.params])).toEqual(before.nodes.map((n) => [n.id, n.params]));
    expect(ed.state.canUndo).toBe(false);
  });

  it('a second drag changes the same node; no movement and a cancel leave no trace', () => {
    const { ed, id } = setup([['animate', 'value', 'posX']]);
    dragOf(ed, id, { posX: 0.3 }, [{ posX: 0.30001 }]);
    expect(nodesOf(ed, 'math')).toHaveLength(0);
    expect(ed.state.canUndo).toBe(false);
    dragOf(ed, id, { posX: 0.3 }, [{ posX: 1 }], true);
    expect(nodesOf(ed, 'math')).toHaveLength(0);
    expect(ed.level.edges).toHaveLength(1);
    dragOf(ed, id, { posX: 0.3 }, [{ posX: 0.8 }]);
    // the wire now gives something else than the handle's own number: only the movement is added
    dragOf(ed, id, { posX: -0.2 }, [{ posX: -0.1 }]);
    expect(nodesOf(ed, 'math')).toHaveLength(1);
    expect(nodesOf(ed, 'math')[0].params.b).toBeCloseTo(0.6, 4);
    ed.undo();
    expect(nodesOf(ed, 'math')[0].params.b).toBeCloseTo(0.5, 4);
  });

  it('turn and size take offsets too', () => {
    const { ed, id } = setup([['animate', 'value', 'rotY'], ['animate', 'value', 'objectScale']]);
    dragOf(ed, id, { rotY: 0.5, objectScale: 0.5 }, [{ rotY: 45.5, objectScale: 2 }]);
    expect(nodesOf(ed, 'math').map((n) => n.params.b)).toEqual([45, 1.5]);
  });

  it('a vector wire on Move gets Vector Math plus a Vector for the offset, used again next time', () => {
    const { ed, id } = setup([['vector', 'vector', 'pos@xyz']]);
    dragOf(ed, id, { posX: 0, posY: 0 }, [{ posX: 1, posY: 2 }]);
    expect(nodesOf(ed, 'vector-math')).toHaveLength(1);
    expect(nodesOf(ed, 'vector')).toHaveLength(2);
    const adder = nodesOf(ed, 'vector-math')[0];
    expect(srcOf(ed.level, id, 'pos@xyz')).toBe(adder.id);
    const offset = () => ed.level.nodes.find((n) => n.id === srcOf(ed.level, adder.id, 'b'))!.params;
    expect(offset()).toMatchObject({ x: 1, y: 2 });
    dragOf(ed, id, { posX: 1 }, [{ posX: 1.5 }]);
    expect(nodesOf(ed, 'vector-math')).toHaveLength(1);
    expect(offset()).toMatchObject({ x: 1.5, y: 2 });
    expect(validateGraph(ed.level, registry)).toEqual([]);
  });

  it('an Add node that feeds something else is left alone: a new one is added', () => {
    const { ed, id } = setup([['math', 'value', 'posX']]);
    const math = nodesOf(ed, 'math')[0];
    const shared = connect(ed.level, registry, { node: math.id, port: 'value' }, { node: id, port: 'posY' });
    const made = ensureOffset(shared, registry, id, 'posX')!;
    expect(made.added).toBeTruthy();
    expect(made.target.node).not.toBe(math.id);
  });

  it('a Motion wire takes no offset', () => {
    const { ed, id } = setup([['physics', 'motion1', 'xform@motion']]);
    expect(offsetSourceOf(ed.level, registry, id, 'posX')).toBeNull();
    expect(ensureOffset(ed.level, registry, id, 'rotY')).toBeNull();
    // no wire at all
    expect(offsetSourceOf(ed.level, registry, id, 'objectScale')).toBeNull();
  });
});

describe('a 3D handle on an animated setting', () => {
  it('a drag sets a key at the play head, in one undo step', () => {
    seconds = 0;
    const { ed, id } = setup();
    ed.keySetting(id, 'posX', 0.2);
    seconds = 2;
    const before = ed.level;
    dragOf(ed, id, { posX: 0.2 }, [{ posX: 0.4 }, { posX: 0.7 }]);
    const keys = () => (nodesOf(ed, 'keyframes')[0].params.curve as { keys: { t: number; v: number }[] }).keys.map((k) => [k.t, k.v]);
    expect(keys()).toEqual([[0, 0.2], [0.5, 0.7]]);
    ed.undo();
    expect(ed.level).toEqual(before);
    dragOf(ed, id, { posX: 0.2 }, [{ posX: 0.2 }]);
    expect(keys()).toEqual([[0, 0.2]]);
    seconds = 0;
  });
});
