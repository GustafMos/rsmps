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

describe('Put in a 3D Scene', () => {
  const has = (g: GraphDoc, f: string, fp: string, t: string, tp: string) => g.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);

  it('adds a 3D Scene, wires the 3D Model in, moves the Output wire and the camera, in one undo step', () => {
    const ed = setup({
      nodes: [
        { id: 'cam', type: 'camera', x: 0, y: 0, params: {} },
        { id: 'o', type: 'object-3d', x: 200, y: 0, params: { shape: 'cube', lightAzimuth: 10, ambient: 0.6 } },
        { id: 'out', type: 'image-out', x: 600, y: 0, params: {} },
      ],
      edges: [
        { id: 'e1', from: { node: 'cam', port: 'camera' }, to: { node: 'o', port: 'camera' } },
        { id: 'e2', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    });
    const id = ed.putInScene('o')!;
    const g = ed.level;
    const s = g.nodes.find((n) => n.id === id)!;
    expect(s.type).toBe('scene-3d');
    expect(has(g, 'o', 'model', id, 'models')).toBe(true);
    expect(has(g, 'cam', 'camera', id, 'camera')).toBe(true);
    expect(has(g, id, 'image', 'out', 'image')).toBe(true);
    expect(has(g, 'o', 'image', 'out', 'image')).toBe(false);
    expect(s.params.lightAzimuth).toBe(10);
    expect(s.params.ambient).toBe(0.6);
    expect(g.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(600);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(3);
    expect(ed.level.edges).toHaveLength(2);
  });

  it('works for a Liquid 3D: its 3D Model goes into the scene and the picture moves over', () => {
    const ed = setup({
      nodes: [
        { id: 'l', type: 'liquid-3d', x: 0, y: 0, params: {} },
        { id: 'out', type: 'image-out', x: 400, y: 0, params: {} },
      ],
      edges: [{ id: 'e1', from: { node: 'l', port: 'image' }, to: { node: 'out', port: 'image' } }],
    });
    const id = ed.putInScene('l')!;
    expect(id).toBeTruthy();
    expect(has(ed.level, 'l', 'model', id, 'models')).toBe(true);
    expect(has(ed.level, id, 'image', 'out', 'image')).toBe(true);
  });

  it('a second model joins the scene that is already there, and pressing it again changes nothing', () => {
    const ed = setup({
      nodes: [
        { id: 'a', type: 'object-3d', x: 0, y: 0, params: {} },
        { id: 'c', type: 'character-3d', x: 0, y: 300, params: {} },
        { id: 'm', type: 'modeler-3d', x: 0, y: 600, params: {} },
        { id: 'out', type: 'image-out', x: 600, y: 0, params: {} },
      ],
      edges: [{ id: 'e1', from: { node: 'a', port: 'image' }, to: { node: 'out', port: 'image' } }],
    });
    const scene = ed.putInScene('a')!;
    expect(ed.putInScene('c')).toBe(scene);
    expect(ed.putInScene('m')).toBe(scene);
    expect(ed.level.nodes.filter((n) => n.type === 'scene-3d')).toHaveLength(1);
    expect(ed.level.edges.filter((e) => e.to.node === scene && e.to.port === 'models').map((e) => e.from.node).sort()).toEqual(['a', 'c', 'm']);
    const before = ed.level.edges.length;
    expect(ed.putInScene('a')).toBe(scene);
    expect(ed.level.edges).toHaveLength(before);
    expect(has(ed.level, scene, 'image', 'out', 'image')).toBe(true);
  });

  it('refuses a node that has no 3D Model output', () => {
    const ed = setup({ nodes: [{ id: 'x', type: 'blur', x: 0, y: 0, params: {} }], edges: [] });
    expect(ed.putInScene('x')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });
});

describe('Make it a ragdoll', () => {
  const has = (g: GraphDoc, f: string, fp: string, t: string, tp: string) => g.edges.some((e) => e.from.node === f && e.from.port === fp && e.to.node === t && e.to.port === tp);

  it('adds a Ragdoll left of the character, wires it in, in one undo step; asking again selects the same one', () => {
    const ed = setup({ nodes: [{ id: 'c', type: 'character-3d', x: 400, y: 100, params: {} }], edges: [] });
    const id = ed.makeRagdoll('c')!;
    let g = ed.level;
    const r = g.nodes.find((n) => n.id === id)!;
    expect(r.type).toBe('ragdoll');
    expect(r.x).toBeLessThan(400);
    expect(has(g, id, 'ragdoll', 'c', 'ragdoll')).toBe(true);
    expect(ed.state.selection).toEqual([id]);
    expect(ed.makeRagdoll('c')).toBe(id);
    expect(ed.level.nodes.filter((n) => n.type === 'ragdoll')).toHaveLength(1);
    ed.undo();
    g = ed.level;
    expect(g.nodes.some((n) => n.type === 'ragdoll')).toBe(false);
    expect(g.edges).toHaveLength(0);
  });
  it('refuses a node that is not a 3D Character', () => {
    const ed = setup({ nodes: [{ id: 'o', type: 'object-3d', x: 0, y: 0, params: {} }], edges: [] });
    expect(ed.makeRagdoll('o')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });
});
