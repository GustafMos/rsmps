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

describe('Droste "Wobble the edges with a sound"', () => {
  it('adds an Oscilloscope and wires its wave into Edge wobble, in one undo step', () => {
    const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
    const ed = new Editor(io);
    const g = createGraph('t');
    const d = addNode(g, registry, 'droste', { x: 400, y: 100 });
    ed.loadGraph(d.graph);
    const id = ed.addEdgeWobbleSetup(d.node.id)!;
    expect(id).toBeTruthy();
    const osc = ed.state.graph.nodes.find((n) => n.id === id)!;
    expect(osc.type).toBe('oscilloscope');
    expect(ed.state.graph.edges).toHaveLength(1);
    const e = ed.state.graph.edges[0];
    expect(e.from.node).toBe(id);
    expect(e.to).toEqual({ node: d.node.id, port: 'edge' });
    expect(registry.get('oscilloscope')!.outputs[e.from.port]?.type).toBe('image');
    // already wired: not offered again
    expect(ed.addEdgeWobbleSetup(d.node.id)).toBeNull();
    ed.undo();
    expect(ed.state.graph.nodes.map((n) => n.type)).toEqual(['droste']);
    expect(ed.state.graph.edges).toHaveLength(0);
    ed.redo();
    expect(ed.state.graph.edges).toHaveLength(1);
  });
});
