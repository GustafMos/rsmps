import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { makePluginEditor } = await import('../plugins/runtime');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { defineNode } = await import('../../engine/define');
const { createGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);
registry.register(defineNode({
  id: 'test-pack/walker',
  title: 'Walker',
  category: 'math',
  description: 'test',
  keepsState: true,
  keepsStateIf: (project) => project.workMode === 'live',
  persistState: (s) => ({ start: (s as { x: number }).x }),
  inputs: {},
  outputs: { value: { type: 'number' } },
  params: { start: { type: 'number', default: 0, min: -1000, max: 1000 } },
  render: () => ({ value: 0 }),
}));

const states = new Map<string, unknown>();
const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, engine: { lastStateOf: (id: string) => states.get(id) ?? null } } as unknown as Io;

function setup(workMode?: 'live' | 'render') {
  const ed = new Editor(io);
  const g = createGraph('t');
  ed.loadGraph({ ...g, project: { ...g.project, workMode } } as never);
  states.clear();
  return ed;
}

describe('the plugin editor', () => {
  it('batch is ONE undo step even when it adds nodes, wires and changes the work mode', () => {
    const ed = setup();
    const pe = makePluginEditor(ed);
    const before = ed.state.graph;
    pe.batch(() => {
      const a = pe.addNodeAt('noise', { x: 0, y: 0 })!;
      const b = pe.addNodeAt('blur', { x: 300, y: 0 })!;
      pe.connect({ node: a, port: 'image' }, { node: b, port: 'image' });
      pe.setParams(a, { scale: 50 });
      pe.setWorkMode('live');
    });
    expect(ed.state.graph.nodes).toHaveLength(2);
    expect(ed.state.graph.edges).toHaveLength(1);
    expect(pe.workMode()).toBe('live');
    ed.undo();
    expect(ed.state.graph).toBe(before);
    expect(ed.state.canUndo).toBe(false);
    ed.redo();
    expect(ed.state.graph.nodes).toHaveLength(2);
  });

  it('addNodeAt wires nothing, even with a node selected', () => {
    const ed = setup();
    const pe = makePluginEditor(ed);
    const a = pe.addNodeAt('noise', { x: 0, y: 0 })!; // now selected
    pe.addNodeAt('blur', { x: 300, y: 0 });
    expect(ed.state.graph.edges).toHaveLength(0);
    expect(a).toBeTruthy();
  });

  it('stateOf reads what the engine kept', () => {
    const ed = setup('live');
    const pe = makePluginEditor(ed);
    states.set('n1', { x: 3 });
    expect(pe.stateOf('n1')).toEqual({ x: 3 });
    expect(pe.stateOf('nope')).toBeNull();
  });
});

describe('Editor.persistLiveState', () => {
  const withWalker = (ed: InstanceType<typeof Editor>) => makePluginEditor(ed).addNodeAt('test-pack/walker', { x: 0, y: 0 })!;

  it('writes the live state into the params with no undo step, once', () => {
    const ed = setup('live');
    const id = withWalker(ed);
    const undoBefore = ed.state.canUndo;
    states.set(id, { x: 4.5 });
    expect(ed.persistLiveState()).toBe(true);
    expect(ed.state.graph.nodes[0].params.start).toBe(4.5);
    expect(ed.state.canUndo).toBe(undoBefore); // not an edit of the user's
    expect(ed.persistLiveState()).toBe(false); // already saved
    // undo takes back the user's edit (adding the node), never the saved state alone
    ed.undo();
    expect(ed.state.graph.nodes).toHaveLength(0);
  });

  it('does nothing outside Live work mode, or without a state', () => {
    const ed = setup('render');
    const id = withWalker(ed);
    states.set(id, { x: 9 });
    expect(ed.persistLiveState()).toBe(false);
    const live = setup('live');
    withWalker(live);
    expect(live.persistLiveState()).toBe(false);
  });
});

describe('setParamQuiet', () => {
  it('sets a param with no undo step, and undo never takes it back', () => {
    const ed = setup();
    const pe = makePluginEditor(ed);
    const a = pe.addNodeAt('noise', { x: 0, y: 0 })!;
    pe.setParamQuiet(a, 'scale', 77);
    expect(ed.state.graph.nodes.find((n) => n.id === a)!.params.scale).toBe(77);
    pe.setParam(a, 'seed', 5);
    ed.undo(); // undoes the seed edit only
    expect(ed.state.graph.nodes.find((n) => n.id === a)!.params.scale).toBe(77);
    const steps = (ed as unknown as { past: unknown[] }).past.length;
    pe.setParamQuiet(a, 'scale', 78);
    pe.setParamQuiet(a, 'scale', 78); // same value: nothing
    pe.setParamQuiet('nope', 'scale', 1); // unknown node: nothing
    expect((ed as unknown as { past: unknown[] }).past.length).toBe(steps);
  });
});
