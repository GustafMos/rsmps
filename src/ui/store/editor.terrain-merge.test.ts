import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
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

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  return ed;
}
const terr = (id: string) => ({ node: id, port: 'terrain' });

describe('mergeOutputs: two terrain outputs make a Combine Terrains', () => {
  it('the dropped-onto land goes into Base, the dragged one into Add, and Terrain 3D now reads the Combine', () => {
    const ed = setup();
    const hills = ed.addNodeAt('terrain-hills', { x: 0, y: 0 })!;
    ed.select([]);
    const land = ed.addNodeAt('terrain-3d', { x: 300, y: 0 })!;
    ed.select([]);
    ed.connect(terr(hills), { node: land, port: 'terrain' });
    const volcano = ed.addNodeAt('terrain-shape', { x: 0, y: 260 })!;
    ed.select([]);
    expect(ed.canJoin(terr(volcano), terr(hills))).toBe(true);
    const undoBefore = ed.state.level.nodes.length;
    expect(ed.mergeOutputs(terr(volcano), terr(hills))).toBe(true);
    const combine = ed.state.level.nodes.find((n) => n.type === 'terrain-combine')!;
    expect(combine).toBeTruthy();
    expect(ed.state.level.nodes.length).toBe(undoBefore + 1);
    const into = (port: string) => ed.state.level.edges.find((e) => e.to.node === combine.id && e.to.port === port)?.from.node;
    expect(into('base')).toBe(hills);
    expect(into('add')).toBe(volcano);
    const feeds3d = ed.state.level.edges.find((e) => e.to.node === land && e.to.port === 'terrain')!;
    expect(feeds3d.from.node).toBe(combine.id);
    expect(ed.state.selection).toEqual([combine.id]);
    // one undo step takes it all back
    ed.undo();
    expect(ed.state.level.nodes.some((n) => n.type === 'terrain-combine')).toBe(false);
  });

  it('a terrain and a picture do not join', () => {
    const ed = setup();
    const hills = ed.addNodeAt('terrain-hills', { x: 0, y: 0 })!;
    ed.select([]);
    const pic = ed.addNodeAt('terrain-height-map', { x: 0, y: 200 })!;
    expect(ed.canJoin(terr(hills), { node: pic, port: 'image' })).toBe(false);
  });
});
