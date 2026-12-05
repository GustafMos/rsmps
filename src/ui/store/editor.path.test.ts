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

describe('Use this path (on a Draw Path)', () => {
  const draw = () => setup({ nodes: [{ id: 'd', type: 'draw-path', x: 100, y: 100, params: {} }], edges: [] });

  it('Make a mask: adds a Polygon Mask wired to the path, selects it, one undo step', () => {
    const ed = draw();
    const id = ed.addFromPath('d', 'mask')!;
    const g = ed.level;
    expect(g.nodes.find((n) => n.id === id)!.type).toBe('polygon-mask');
    expect(has(g, 'd', 'path', id, 'path')).toBe(true);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(ed.state.selection).toEqual([id]);
    expect(g.nodes.find((n) => n.id === id)!.x).toBeGreaterThan(100);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('Put text on it: a Text On Path with the path wired in', () => {
    const ed = draw();
    const id = ed.addFromPath('d', 'text')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('text-path');
    expect(has(ed.level, 'd', 'path', id, 'path')).toBe(true);
  });

  it('Make a tube: a 3D Path lifts the drawn path (Size 4 keeps it as drawn) and a Tube Along Path follows it, in one undo step', () => {
    const ed = draw();
    const id = ed.addFromPath('d', 'tube')!;
    const g = ed.level;
    expect(g.nodes).toHaveLength(3);
    const lift = g.nodes.find((n) => n.type === 'path-3d')!;
    expect(lift.params.size).toBe(4);
    expect(has(g, 'd', 'path', lift.id, 'path')).toBe(true);
    expect(has(g, lift.id, 'path', id, 'path')).toBe(true);
    expect(validateGraph(g, registry)).toEqual([]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
  });

  it('pressing again selects what is there instead of adding another; each use stacks below the last; other nodes are not offered it', () => {
    const ed = draw();
    const a = ed.addFromPath('d', 'mask')!;
    expect(ed.addFromPath('d', 'mask')).toBe(a);
    expect(ed.level.nodes).toHaveLength(2);
    const b = ed.addFromPath('d', 'text')!;
    expect(ed.level.nodes.find((n) => n.id === b)!.y).toBeGreaterThan(ed.level.nodes.find((n) => n.id === a)!.y);
    expect(ed.addFromPath('d', 'tube')).not.toBeNull();
    const other = setup({ nodes: [{ id: 'o', type: 'object-3d', x: 0, y: 0, params: {} }], edges: [] });
    expect(other.addFromPath('o', 'mask')).toBeNull();
    expect(other.level.nodes).toHaveLength(1);
  });
});

describe('Point the camera at this', () => {
  it('wires the same Motion source into a new 3D Camera that is wired into the object, in one undo step, and a second press adds nothing', () => {
    const ed = setup({ nodes: [{ id: 'd', type: 'drive', x: 0, y: 0, params: {} }, { id: 'o', type: 'object-3d', x: 800, y: 0, params: {} }], edges: [{ id: 'e', from: { node: 'd', port: 'motion' }, to: { node: 'o', port: 'xform@motion' } }] });
    const c = ed.pointCameraAt('o')!;
    const g = ed.level;
    expect(g.nodes.find((n) => n.id === c)!.type).toBe('camera');
    expect(has(g, c, 'camera', 'o', 'camera')).toBe(true);
    expect(has(g, 'd', 'motion', c, 'lookAt')).toBe(true);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(ed.pointCameraAt('o')).toBe(c);
    expect(ed.level.nodes).toHaveLength(3);
    expect(ed.level.edges).toHaveLength(3);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(2);
    expect(ed.level.edges).toHaveLength(1);
  });
  it('uses the camera already wired into the object', () => {
    const ed = setup({
      nodes: [{ id: 'd', type: 'drive', x: 0, y: 0, params: {} }, { id: 'c', type: 'camera', x: 0, y: 300, params: {} }, { id: 'o', type: 'object-3d', x: 800, y: 0, params: {} }],
      edges: [{ id: 'e', from: { node: 'd', port: 'motion' }, to: { node: 'o', port: 'xform@motion' } }, { id: 'e2', from: { node: 'c', port: 'camera' }, to: { node: 'o', port: 'camera' } }],
    });
    expect(ed.pointCameraAt('o')).toBe('c');
    expect(has(ed.level, 'd', 'motion', 'c', 'lookAt')).toBe(true);
    expect(ed.level.nodes).toHaveLength(3);
  });
  it('an object nothing moves: sets the camera look-at numbers once', () => {
    const ed = setup({ nodes: [{ id: 'o', type: 'object-3d', x: 800, y: 0, params: { posX: 1, posY: 2, posZ: 3 } }], edges: [] });
    const c = ed.pointCameraAt('o')!;
    const cam = ed.level.nodes.find((n) => n.id === c)!;
    expect([cam.params.targetX, cam.params.targetY, cam.params.targetZ]).toEqual([1, 2, 3]);
    expect(ed.level.edges.some((e) => e.to.port === 'lookAt')).toBe(false);
    const n = ed.level.nodes.length;
    ed.pointCameraAt('o');
    expect(ed.level.nodes).toHaveLength(n);
  });
  it('water that draws through the camera and feeds the physics gets a copy for the physics, so there is no loop', () => {
    const ed = setup({ nodes: [{ id: 'w', type: 'water-surface', x: 0, y: 0, params: {} }, { id: 'o', type: 'object-3d', x: 800, y: 0, params: {} }], edges: [] });
    ed.setObjectWater('o', 'w');
    const before = ed.level.nodes.length;
    const c = ed.pointCameraAt('o')!;
    const g = ed.level;
    expect(c).toBeTruthy();
    expect(g.nodes.filter((n) => n.type === 'water-surface')).toHaveLength(2);
    expect(g.nodes).toHaveLength(before + 1);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.edges.some((e) => e.to.port === 'lookAt' && e.to.node === c)).toBe(true);
  });
});
