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
const { addNode, createGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

describe('setWireConversion', () => {
  it('is one undo step and redoes', () => {
    const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    const a = addNode(createGraph('t'), registry, 'noise', { x: 0, y: 0 });
    const g = { ...a.graph, edges: [{ id: 'e1', from: { node: a.node.id, port: 'image' }, to: { node: a.node.id, port: 'x' } }] };
    ed.loadGraph(g as never);
    ed.setWireConversion('e1', 'average-color');
    expect(ed.state.graph.edges[0].convert).toBe('average-color');
    ed.undo();
    expect(ed.state.graph.edges[0].convert).toBeUndefined();
    ed.redo();
    expect(ed.state.graph.edges[0].convert).toBe('average-color');
  });
});

describe('a picture → mask wire the person makes is saved as picture-auto', () => {
  const setup = () => {
    const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, capabilities: () => new Set() } as unknown as Io;
    const ed = new Editor(io);
    const a = addNode(createGraph('t'), registry, 'noise', { x: 0, y: 0 });
    const b = addNode(a.graph, registry, 'mask-levels', { x: 300, y: 0 });
    ed.loadGraph(b.graph);
    const maskIn = Object.entries(registry.get('mask-levels')!.inputs as Record<string, { type: string }>).find(([, i]) => i.type === 'mask')![0];
    return { ed, from: { node: a.node.id, port: 'image' }, to: { node: b.node.id, port: maskIn } };
  };
  const convertOf = (ed: InstanceType<typeof Editor>) => ed.state.graph.edges.map((e) => e.convert);

  it('by connect, in the same undo step as the wire', () => {
    const { ed, from, to } = setup();
    expect(ed.connect(from, to)).toBe(true);
    expect(convertOf(ed)).toEqual(['picture-auto']);
    ed.undo();
    expect(ed.state.graph.edges).toHaveLength(0);
  });

  it('keeps what an existing wire had when it is made or moved again', () => {
    const { ed, from, to } = setup();
    ed.connect(from, to);
    const id = ed.state.graph.edges[0].id;
    ed.setWireConversion(id, undefined); // brightness, as in an older project
    ed.connect(from, to);
    expect(convertOf(ed)).toEqual([undefined]);
    ed.editLevel((g) => {
      const old = g.edges[0];
      return ed.connectSlot({ ...g, edges: [] }, from, to, undefined, old);
    });
    expect(convertOf(ed)).toEqual([undefined]);
  });

  it('by Add node from a wire, pulled from either end', () => {
    const { ed, from, to } = setup();
    ed.addNodeAt('mask-levels', { x: 600, y: 0 }, { side: 'out', node: from.node, port: from.port, type: 'image' });
    expect(convertOf(ed)).toEqual(['picture-auto']);
    ed.addNodeAt('noise', { x: -300, y: 0 }, { side: 'in', node: to.node, port: to.port, type: 'mask' });
    expect(convertOf(ed)).toEqual(['picture-auto', 'picture-auto']);
  });
});
