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
const { createGraph } = await import('../../engine/graph');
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

describe('Cut with another shape', () => {
  it('2D: adds a second shape and Combine Shapes, moves the output wire, one undo step', () => {
    const ed = setup({
      nodes: [
        { id: 's', type: 'shape', x: 0, y: 0, params: {} },
        { id: 'out', type: 'output', x: 400, y: 0, params: {} },
      ],
      edges: [{ id: 'e1', from: { node: 's', port: 'image' }, to: { node: 'out', port: 'image' } }],
    });
    const second = ed.cutWithShape('s')!;
    const g = ed.level;
    const comb = g.nodes.find((n) => n.type === 'combine-shapes')!;
    expect(g.nodes.filter((n) => n.type === 'shape')).toHaveLength(2);
    const has = (f: string, fp: string, t: string, tp: string) => g.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);
    expect(has('s', 'image', comb.id, 'a')).toBe(true);
    expect(has(second, 'image', comb.id, 'b')).toBe(true);
    expect(has(comb.id, 'image', 'out', 'image')).toBe(true);
    expect(has('s', 'image', 'out', 'image')).toBe(false);
    expect(g.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(400);
    expect(ed.state.selection).toEqual([second]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(2);
    expect(ed.level.edges).toHaveLength(1);
  });

  it('3D: adds a sphere and a 3D Boolean, copies the camera wire, moves image and depth wires', () => {
    const ed = setup({
      nodes: [
        { id: 'cam', type: 'camera', x: 0, y: 0, params: {} },
        { id: 'o', type: 'object-3d', x: 200, y: 0, params: { shape: 'cube', objectScale: 2, posX: 1 } },
        { id: 'out', type: 'output', x: 600, y: 0, params: {} },
      ],
      edges: [
        { id: 'e1', from: { node: 'cam', port: 'camera' }, to: { node: 'o', port: 'camera' } },
        { id: 'e2', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    });
    const second = ed.cutWithShape('o')!;
    const g = ed.level;
    const b = g.nodes.find((n) => n.type === 'boolean-3d')!;
    const has = (f: string, fp: string, t: string, tp: string) => g.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);
    expect(has('o', 'solid', b.id, 'a')).toBe(true);
    expect(has(second, 'solid', b.id, 'b')).toBe(true);
    expect(has('cam', 'camera', b.id, 'camera')).toBe(true);
    expect(has(b.id, 'image', 'out', 'image')).toBe(true);
    const s = g.nodes.find((n) => n.id === second)!;
    expect(s.params.shape).toBe('sphere');
    expect(s.params.objectScale).toBeCloseTo(1.2);
    expect(s.params.posX).toBeCloseTo(1 + 1.2);
    expect(s.params.posZ as number).toBeLessThan(0);
  });

  it('refuses an imported model', () => {
    const ed = setup({ nodes: [{ id: 'o', type: 'object-3d', x: 0, y: 0, params: { shape: 'custom' } }], edges: [] });
    expect(ed.cutWithShape('o')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });
});
