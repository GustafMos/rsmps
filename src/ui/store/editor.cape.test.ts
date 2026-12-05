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

describe('Add a cape', () => {
  it('adds a Cape, wires the character into it (real wires), moves the Output wire and the camera, selects it, in one undo step', () => {
    const ed = setup({
      nodes: [
        { id: 'cam', type: 'camera', x: 0, y: 0, params: {} },
        { id: 'c', type: 'character-3d', x: 200, y: 0, params: { lightAzimuth: 12, ambient: 0.5 } },
        { id: 'out', type: 'image-out', x: 600, y: 0, params: {} },
      ],
      edges: [
        { id: 'e1', from: { node: 'cam', port: 'camera' }, to: { node: 'c', port: 'camera' } },
        { id: 'e2', from: { node: 'c', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    });
    const id = ed.addCape('c')!;
    const g = ed.level;
    expect(g.nodes.find((n) => n.id === id)!.type).toBe('cape');
    expect(has(g, 'c', 'model', id, 'character')).toBe(true); // this wire is what turns the character's 3D Model output on
    expect(has(g, 'cam', 'camera', id, 'camera')).toBe(true);
    expect(has(g, id, 'image', 'out', 'image')).toBe(true);
    expect(has(g, 'c', 'image', 'out', 'image')).toBe(false);
    const cape = g.nodes.find((n) => n.id === id)!;
    expect(cape.params.lightAzimuth).toBe(12);
    expect(cape.params.ambient).toBe(0.5);
    expect(g.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(600);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(3);
    expect(ed.level.edges).toHaveLength(2);
    expect(has(ed.level, 'c', 'image', 'out', 'image')).toBe(true);
  });

  it('a 3D Scene that the character feeds gets the caped character: the wire goes through the Cape instead', () => {
    const ed = setup({
      nodes: [
        { id: 'c', type: 'character-3d', x: 0, y: 0, params: {} },
        { id: 'o', type: 'object-3d', x: 0, y: 300, params: {} },
        { id: 's', type: 'scene-3d', x: 300, y: 0, params: {} },
        { id: 'out', type: 'image-out', x: 700, y: 0, params: {} },
      ],
      edges: [
        { id: 'e1', from: { node: 'c', port: 'model' }, to: { node: 's', port: 'models' } },
        { id: 'e2', from: { node: 'o', port: 'model' }, to: { node: 's', port: 'models' } },
        { id: 'e3', from: { node: 's', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    });
    const id = ed.addCape('c')!;
    const g = ed.level;
    expect(has(g, 'c', 'model', 's', 'models')).toBe(false);
    expect(has(g, id, 'model', 's', 'models')).toBe(true);
    expect(has(g, 'c', 'model', id, 'character')).toBe(true);
    expect(has(g, 'o', 'model', 's', 'models')).toBe(true); // the other model is untouched
    expect(has(g, 's', 'image', 'out', 'image')).toBe(true); // the scene still draws the picture
    expect(g.edges.filter((e) => e.to.node === 's' && e.to.port === 'models')).toHaveLength(2);
    expect(validateGraph(g, registry)).toEqual([]);
  });

  it('pressing it again changes nothing, "Put in a 3D Scene" works on a Cape, and a node that is not a character is refused', () => {
    const ed = setup({
      nodes: [
        { id: 'c', type: 'character-3d', x: 0, y: 0, params: {} },
        { id: 'o', type: 'object-3d', x: 0, y: 300, params: {} },
      ],
      edges: [],
    });
    const id = ed.addCape('c')!;
    const before = ed.level.edges.length;
    expect(ed.addCape('c')).toBe(id);
    expect(ed.level.edges).toHaveLength(before);
    expect(ed.level.nodes.filter((n) => n.type === 'cape')).toHaveLength(1);
    const scene = ed.putInScene(id)!;
    expect(has(ed.level, id, 'model', scene, 'models')).toBe(true);
    expect(has(ed.level, 'c', 'model', scene, 'models')).toBe(false);
    expect(ed.addCape('o')).toBeNull();
    expect(ed.level.nodes.filter((n) => n.type === 'cape')).toHaveLength(1);
  });

  it('Put in a 3D Scene also works on a Cloth', () => {
    const ed = setup({ nodes: [{ id: 'cl', type: 'cloth', x: 0, y: 0, params: {} }], edges: [] });
    const scene = ed.putInScene('cl')!;
    expect(has(ed.level, 'cl', 'model', scene, 'models')).toBe(true);
  });
});
