import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
const { normalizeEdit } = await import('../../engine/lib/media-edit');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [], assetInfo: () => null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = createGraph('t');
  g.nodes = [
    { id: 'tl', type: 'media-timeline', x: 400, y: 0, params: { edit: { clips: [0, 1, 2].map((i) => ({ id: `c${i}`, kind: 'video', source: i, track: 0, start: i * 2, in: 0, duration: 2, fadeIn: 0, fadeOut: 0, level: 1 })) } } },
    { id: 's1', type: 'noise', x: 0, y: 0, params: {} },
    { id: 's2', type: 'noise', x: 0, y: 200, params: {} },
    { id: 's3', type: 'noise', x: 0, y: 400, params: {} },
  ];
  g.edges = ['s1', 's2', 's3'].map((s, i) => ({ id: `e${i}`, from: { node: s, port: 'image' }, to: { node: 'tl', port: 'clips' } }));
  ed.loadGraph(g as GraphDoc);
  return ed;
}
const edit = (ed: InstanceType<typeof Editor>) => normalizeEdit(ed.state.graph.nodes.find((n) => n.id === 'tl')!.params.edit);
const clipsOf = (ed: InstanceType<typeof Editor>) => edit(ed).clips.filter((c) => c.kind === 'video');

describe('editor: transitions', () => {
  it('Add transition is one undo step: nodes, frame, wires and the edit come and go together', () => {
    const ed = setup();
    const [, b] = clipsOf(ed);
    const before = ed.state.graph;
    const id = ed.addTransition('tl', b.id);
    expect(id).toBeTruthy();
    const g = ed.state.graph;
    expect(g.nodes.length).toBe(before.nodes.length + 1);
    expect(g.frames!.map((f) => f.label)).toEqual(['Transition']);
    expect(g.edges.length).toBe(before.edges.length + 4);
    expect(edit(ed).transitions).toEqual([{ id: 't1', at: b.id, source: 0, duration: 0.5 }]);
    ed.undo();
    expect(ed.state.graph).toBe(before);
    ed.redo();
    expect(edit(ed).transitions!.length).toBe(1);
  });

  it('a second cut can use the same transition (no new nodes), or get a new one', () => {
    const ed = setup();
    const [, b, c] = clipsOf(ed);
    ed.addTransition('tl', b.id);
    const nodes = ed.state.graph.nodes.length;
    ed.addTransition('tl', c.id, 0);
    expect(ed.state.graph.nodes.length).toBe(nodes);
    expect(edit(ed).transitions!.map((t) => t.source)).toEqual([0, 0]);
    ed.undo();
    expect(edit(ed).transitions!.length).toBe(1);
    ed.addTransition('tl', c.id);
    expect(ed.state.graph.nodes.length).toBe(nodes + 1);
    expect(edit(ed).transitions!.map((t) => t.source)).toEqual([0, 1]);
  });

  it('refuses the first clip', () => {
    const ed = setup();
    const [a] = clipsOf(ed);
    expect(ed.addTransition('tl', a.id)).toBeNull();
    expect(edit(ed).transitions).toBeUndefined();
  });

  it('dragging the length is one undo step; remove leaves the frame', () => {
    const ed = setup();
    const [, b] = clipsOf(ed);
    ed.addTransition('tl', b.id);
    const after = ed.state.graph;
    ed.beginHold();
    for (const v of [0.6, 0.8, 1.2]) ed.setTransitionLength('tl', 't1', v);
    ed.endHold();
    expect(edit(ed).transitions![0].duration).toBe(1.2);
    ed.undo();
    expect(ed.state.graph).toBe(after);
    ed.removeTransition('tl', 't1');
    expect(edit(ed).transitions).toBeUndefined();
    expect(ed.state.graph.frames!.length).toBe(1);
    expect(ed.state.graph.edges.length).toBe(after.edges.length);
  });
});
