import { beforeEach, describe, expect, it, vi } from 'vitest';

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
const { findMeshKeying, meshKeyInfo, meshKeyPlace, meshShownAt, meshNow } = await import('../lib/meshKeying');
const { regularMesh } = await import('../../engine/lib/warp');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

let seconds = 0;
function setup(params: Record<string, unknown> = {}) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = { ...createGraph('t'), nodes: [{ id: 'm', type: 'mesh-warp', x: 600, y: 100, params }], edges: [] } as GraphDoc;
  g.project = { ...g.project, duration: 4, fps: 10, loop: true };
  ed.loadGraph(g);
  return ed;
}
const bent = (dx: number) => regularMesh(4, 4).map((row, r) => row.map((p, c) => (r === 1 && c === 1 ? ([p[0] + dx, p[1]] as [number, number]) : p)));
const keysOf = (ed: InstanceType<typeof Editor>) => (ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!.params.keys as { t: number }[]);

beforeEach(() => {
  seconds = 0;
});

describe('Mesh Warp key button', () => {
  it('first press: a Mesh Keyframes node left of the Mesh Warp, wired into Mesh, one key at the play head, one undo step', () => {
    const ed = setup();
    const id = ed.keyMesh('m', bent(0.05), 0.5625)!;
    const g = ed.level;
    const node = g.nodes.find((n) => n.id === id)!;
    expect(node.type).toBe('keyframes-mesh');
    expect(node.x).toBeLessThan(600);
    expect(g.edges.some((e) => e.from.node === id && e.from.port === 'points' && e.to.node === 'm' && e.to.port === 'points')).toBe(true);
    expect(keysOf(ed)).toHaveLength(1);
    expect(node.params.aspect).toBe(0.5625);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(findMeshKeying(g, 'm')?.id).toBe(id);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('second press at another time adds a key; at the same time it replaces that key', () => {
    const ed = setup();
    ed.keyMesh('m', bent(0), 1);
    seconds = 2;
    ed.keyMesh('m', bent(0.1), 1);
    expect(keysOf(ed).map((k) => k.t)).toEqual([0, 0.5]);
    ed.keyMesh('m', bent(0.12), 1);
    expect(keysOf(ed)).toHaveLength(2);
    const info = meshKeyInfo(ed.level, 'm')!;
    expect(info.keys[1].mesh[1][1][0]).toBeCloseTo(1 / 3 + 0.12, 5);
  });

  it('shows the mesh at the play head, and says where the play head is among the keys', () => {
    const ed = setup();
    ed.keyMesh('m', bent(0), 1);
    seconds = 2;
    ed.keyMesh('m', bent(0.2), 1);
    const info = meshKeyInfo(ed.level, 'm')!;
    seconds = 1;
    const mid = meshShownAt(info, ed.keyClock());
    expect(mid[1][1][0]).toBeCloseTo(1 / 3 + 0.1, 5);
    expect(meshNow(ed.level, 'm', ed.keyClock())[1][1][0]).toBeCloseTo(1 / 3 + 0.1, 5);
    const place = meshKeyPlace(info, ed.keyClock());
    expect(place).toMatchObject({ count: 2, here: -1, prev: 0, next: 2 });
    seconds = 2;
    expect(meshKeyPlace(info, ed.keyClock())).toMatchObject({ here: 1, prev: 0, next: 0 }); // looping: the first key comes after the last
  });

  it('Delete key removes the key at the play head only', () => {
    const ed = setup();
    ed.keyMesh('m', bent(0), 1);
    seconds = 2;
    ed.keyMesh('m', bent(0.2), 1);
    seconds = 1;
    expect(ed.deleteMeshKey('m')).toBe(false);
    seconds = 2;
    expect(ed.deleteMeshKey('m')).toBe(true);
    expect(keysOf(ed).map((k) => k.t)).toEqual([0]);
  });

  it('changing Columns / Rows resamples every key and updates the Mesh Keyframes node in the same undo step', () => {
    const ed = setup();
    ed.keyMesh('m', bent(0.1), 1);
    seconds = 2;
    ed.keyMesh('m', bent(0.2), 1);
    ed.setParam('m', 'cols', 6);
    const node = ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!;
    expect(node.params.cols).toBe(6);
    expect(node.params.rows).toBe(4);
    const info = meshKeyInfo(ed.level, 'm')!;
    expect(info.keys.every((k) => k.mesh[0].length === 6 && k.mesh.length === 4)).toBe(true);
    expect(ed.level.nodes.find((n) => n.id === 'm')!.params.cols).toBe(6);
    ed.undo();
    expect(ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!.params.cols).toBe(4);
    expect(ed.level.nodes.find((n) => n.id === 'm')!.params.cols).not.toBe(6);
  });

  it('a wire from some other points node is refused', () => {
    const ed = setup();
    ed.keyMesh('m', bent(0), 1);
    const e = ed.level.edges[0];
    ed.disconnect(e.id);
    const other = ed.addNodeAt('noise-move-points', { x: 100, y: 100 });
    if (other && registry.get('noise-move-points')) {
      ed.connect({ node: other, port: 'points' }, { node: 'm', port: 'points' });
      expect(ed.keyMesh('m', bent(0), 1)).toBeNull();
    }
  });
});
