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
