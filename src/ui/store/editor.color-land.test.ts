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

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  return ed;
}
describe('Color the land on a Terrain 3D', () => {
  it('adds Terrain Colors fed by the land\'s terrain and wired into Colors from above, in one undo step', () => {
    const ed = setup();
    const hills = ed.addNodeAt('terrain-hills', { x: 0, y: 0 })!;
    ed.select([]);
    const land = ed.addNodeAt('terrain-3d', { x: 400, y: 0 })!;
    ed.select([]);
    ed.connect({ node: hills, port: 'terrain' }, { node: land, port: 'terrain' });
    const before = ed.state.level.nodes.length;
    const lc = ed.colorLand(land)!;
    expect(lc).toBeTruthy();
    const g = ed.state.level;
    expect(g.nodes.length).toBe(before + 1);
    const edge = (from: string, fp: string, to: string, tp: string) => g.edges.some((e) => e.from.node === from && e.from.port === fp && e.to.node === to && e.to.port === tp);
    expect(edge(hills, 'terrain', lc, 'terrain')).toBe(true);
    expect(edge(lc, 'image', land, 'colors')).toBe(true);
    ed.colorLand(land);
    expect(ed.state.level.nodes.length).toBe(before + 1);
    ed.undo();
    expect(ed.state.level.nodes.length).toBe(before);
  });
  it('says so when no terrain is wired', () => {
    const ed = setup();
    const land = ed.addNodeAt('terrain-3d', { x: 0, y: 0 })!;
    expect(ed.colorLand(land)).toBeNull();
  });
});
