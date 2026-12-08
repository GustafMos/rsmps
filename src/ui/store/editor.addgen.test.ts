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
const { addNode, connect, createGraph, wiresInto } = await import('../../engine/graph');
import type { GraphDoc } from '../../engine/types';
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  let g: GraphDoc = createGraph('t');
  const a = addNode(g, registry, 'noise', { x: 0, y: 0 });
  const o = addNode(a.graph, registry, 'image-out', { x: 800, y: 0 });
  g = connect(o.graph, registry, { node: a.node.id, port: 'image' }, { node: o.node.id, port: Object.keys(registry.get('image-out')!.inputs)[0] });
  ed.loadGraph(g);
  ed.select([a.node.id]);
  return { ed, held: a.node.id, out: o.node.id };
}

describe('adding a node while one is selected', () => {
  it('a picture generator becomes a new layer: held = Stack bottom, new = Stack top, Stack takes the downstream wire, size wired, one undo', () => {
    const { ed, held, out } = setup();
    const before = ed.state.graph;
    const id = ed.addNodeAt('color', { x: 100, y: 300 });
    expect(id).toBeTruthy();
    const g = ed.state.graph;
    const stack = g.nodes.find((n) => n.type === 'stack')!;
    expect(stack).toBeTruthy();
    const layers = wiresInto(g, stack.id, Object.entries(registry.get('stack')!.inputs as Record<string, { multi?: boolean }>).find(([, d]) => d.multi)![0]);
    expect(layers.map((e) => e.from.node)).toEqual([held, id]); // bottom first, foreground on top
    expect(layers[1].from.port).toBe('image');
    expect(g.edges.some((e) => e.from.node === stack.id && e.to.node === out)).toBe(true);
    expect(g.edges.some((e) => e.from.node === held && e.to.node === out)).toBe(false);
    expect(g.edges.some((e) => e.from.node === held && e.to.node === id && e.to.port === 'size')).toBe(true);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.state.graph.nodes.length).toBe(before.nodes.length);
    expect(ed.state.graph.edges.length).toBe(before.edges.length);
  });

  it('an effect still chains in series', () => {
    const { ed, held, out } = setup();
    const id = ed.addNodeAt('blur', { x: 100, y: 300 })!;
    const g = ed.state.graph;
    expect(g.nodes.some((n) => n.type === 'stack')).toBe(false);
    expect(g.edges.some((e) => e.from.node === held && e.to.node === id)).toBe(true);
    expect(g.edges.some((e) => e.from.node === id && e.to.node === out)).toBe(true);
  });
});
