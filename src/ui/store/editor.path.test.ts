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
const { createGraph, validateGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup(doc: Partial<GraphDoc>) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), ...doc } as GraphDoc);
  return ed;
}
const has = (g: GraphDoc, f: string, fp: string, t: string, tp: string) => g.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);
describe('Move along a path', () => {
  it('adds a 3D Path and a Follow Path, wires them into the object\'s Motion input (real wires), selects the Follow Path, in one undo step', () => {
    const ed = setup({
      nodes: [
        { id: 'o', type: 'object-3d', x: 800, y: 100, params: {} },
        { id: 'out', type: 'image-out', x: 1100, y: 100, params: {} },
      ],
      edges: [{ id: 'e1', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } }],
    });
    const f = ed.moveAlongPath('o')!;
    const g = ed.level;
    const follow = g.nodes.find((n) => n.id === f)!;
    expect(follow.type).toBe('follow-path');
    const path = g.nodes.find((n) => n.type === 'path-3d')!;
    expect(path.params.shape ?? 'circle').toBe('circle');
    expect(has(g, path.id, 'path', f, 'path')).toBe(true);
    expect(has(g, f, 'motion', 'o', 'xform@motion')).toBe(true);
    expect(has(g, 'o', 'image', 'out', 'image')).toBe(true); // the picture wiring is untouched
    expect(follow.x).toBeLessThan(800);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(ed.state.selection).toEqual([f]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(2);
    expect(ed.level.edges).toHaveLength(1);
  });

  it('a second press adds nothing; a 3D Character is not offered (it has no Motion input); a wire already on Motion is left alone', () => {
    const ed = setup({ nodes: [{ id: 'o', type: 'object-3d', x: 800, y: 0, params: {} }, { id: 'c', type: 'character-3d', x: 800, y: 300, params: {} }], edges: [] });
    const f = ed.moveAlongPath('o')!;
    expect(ed.level.nodes).toHaveLength(4);
    expect(ed.moveAlongPath('o')).toBe(f);
    expect(ed.level.nodes).toHaveLength(4);
    expect(ed.moveAlongPath('c')).toBeNull();
    expect(ed.level.nodes).toHaveLength(4);
    const busy = setup({
      nodes: [{ id: 'd', type: 'drive', x: 0, y: 0, params: {} }, { id: 'o', type: 'object-3d', x: 800, y: 0, params: {} }],
      edges: [{ id: 'e', from: { node: 'd', port: 'motion' }, to: { node: 'o', port: 'xform@motion' } }],
    });
    expect(busy.moveAlongPath('o')).toBeNull();
    expect(busy.level.nodes).toHaveLength(2);
  });
});
