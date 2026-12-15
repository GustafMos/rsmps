import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { groupData } = await import('../../engine/group');
const { settingChoices } = await import('../../engine/make-node');
import type { Io } from '../../io/api';

/** Editor: "Make it a node" is one undo step, selects the new node, and refuses a single node with a reason. */
const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  let g = createGraph('t');
  const ids: Record<string, string> = {};
  let x = 0;
  const add = (name: string, type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, registry, type, { x: (x += 300), y: 0 }, params);
    g = r.graph;
    ids[name] = r.node.id;
  };
  add('src', 'noise');
  add('a', 'shift', { shiftX: 20 });
  add('b', 'blur');
  add('o', 'image-out');
  g = connect(g, registry, { node: ids.src, port: 'image' }, { node: ids.a, port: 'image' });
  g = connect(g, registry, { node: ids.a, port: 'image' }, { node: ids.b, port: 'image' });
  g = connect(g, registry, { node: ids.b, port: 'image' }, { node: ids.o, port: 'image' });
  ed.loadGraph(g);
  return { ed, ids, original: ed.state.graph };
}

describe('editor: make it a node', () => {
  it('one undo step: the selection becomes one node with the chosen settings, undo gives the nodes back', () => {
    const { ed, ids, original } = setup();
    ed.select([ids.a, ids.b]);
    ed.openMakeNode();
    expect(ed.state.dialog).toBe('makeNode');
    expect(ed.state.makeNodeIds).toEqual([ids.a, ids.b]);
    const ticked = settingChoices(ed.level, registry, [ids.a, ids.b]).filter((c) => c.ticked);
    expect(ticked.map((c) => c.param)).toEqual(['shiftX']);
    const gid = ed.makeNode({ title: 'Slide and soften', category: 'filter', icon: 'brush', does: 'Slides, then blurs.', settings: [{ node: ids.a, param: 'shiftX', label: 'Slide' }, { node: ids.b, param: 'radius', label: 'Soft', advanced: true }] }, [ids.a, ids.b])!;
    expect(gid).toBeTruthy();
    expect(ed.state.selection).toEqual([gid]);
    const d = groupData(ed.state.graph.nodes.find((n) => n.id === gid)!);
    expect(d).toMatchObject({ title: 'Slide and soften', color: 'filter', icon: 'brush' });
    expect(d.exposed.map((e) => e.label)).toEqual(['Slide', 'Soft']);
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.id).sort()).toEqual(original.nodes.map((n) => n.id).sort());
    expect(ed.state.graph.edges.length).toBe(original.edges.length);
    ed.redo();
    expect(ed.state.graph.nodes.some((n) => n.id === gid)).toBe(true);
  });

  it('a single node is refused with a plain reason and nothing opens', () => {
    const { ed, ids } = setup();
    ed.select([ids.a]);
    ed.openMakeNode();
    expect(ed.state.dialog).not.toBe('makeNode');
    expect(ed.state.toasts.some((t) => /two or more/i.test(t.text))).toBe(true);
    expect(ed.makeNode({ title: 'x', settings: [] }, [ids.a])).toBeNull();
  });
});
