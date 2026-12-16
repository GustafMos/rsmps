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
const { cageKeyInfo, cageShownAt, findMeshKeying, meshKeyPlace } = await import('../lib/meshKeying');
const { restSheet, cageFromMesh } = await import('../../engine/lib/warp3d');
const { regularMesh } = await import('../../engine/lib/warp');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';
import type { Cage } from '../../engine/lib/warp3d';

const registry = new Registry();
registerBuiltins(registry);

let seconds = 0;
function setup(type: 'mesh-warp-3d' | 'mesh-warp' = 'mesh-warp-3d', params: Record<string, unknown> = {}) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds, imageSize: { width: 1280, height: 720 } }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = { ...createGraph('t'), nodes: [{ id: 'm', type, x: 600, y: 100, params }], edges: [] } as GraphDoc;
  g.project = { ...g.project, duration: 4, fps: 10, loop: true };
  ed.loadGraph(g);
  return ed;
}
const sheet = (dz: number, cols = 4, rows = 4): Cage => {
  const c = restSheet(cols, rows, 9 / 16);
  c.p[(1 * cols + 1) * 3 + 2] = dz;
  return c;
};
const keysOf = (ed: InstanceType<typeof Editor>) => ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!.params.keys as { t: number }[];
const dz = (c: Cage) => c.p[(1 * c.cols + 1) * 3 + 2];

beforeEach(() => {
  seconds = 0;
  mem.clear();
});

describe('Mesh Warp 3D key button', () => {
  it('first press: a Mesh Keyframes node left of the node, wired into Cage, one 3D key at the play head, one undo step', () => {
    const ed = setup();
    const id = ed.keyCage('m', sheet(0))!;
    const g = ed.level;
    const node = g.nodes.find((n) => n.id === id)!;
    expect(node.type).toBe('keyframes-mesh');
    expect(node.x).toBeLessThan(600);
    expect(g.edges.some((e) => e.from.node === id && e.from.port === 'points' && e.to.node === 'm' && e.to.port === 'points')).toBe(true);
    expect(keysOf(ed)).toHaveLength(1);
    expect(node.params).toMatchObject({ cols: 4, rows: 4, layers: 1 });
    expect(validateGraph(g, registry)).toEqual([]);
    expect(findMeshKeying(g, 'm')?.id).toBe(id);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('another time adds a key; the same time replaces it; the cage at the play head is the interpolation', () => {
    const ed = setup();
    ed.keyCage('m', sheet(0));
    seconds = 2;
    ed.keyCage('m', sheet(2));
    expect(keysOf(ed).map((k) => k.t)).toEqual([0, 0.5]);
    ed.keyCage('m', sheet(3));
    expect(keysOf(ed)).toHaveLength(2);
    const info = cageKeyInfo(ed.level, 'm')!;
    expect(dz(info.keys[1].cage)).toBeCloseTo(3, 5);
    seconds = 1;
    expect(dz(cageShownAt(info, ed.keyClock())!)).toBeCloseTo(1.5, 5); // smooth ease, half way
    expect(meshKeyPlace(info, ed.keyClock())).toMatchObject({ count: 2, here: -1, prev: 0, next: 2 });
    seconds = 2;
    expect(meshKeyPlace(info, ed.keyClock())).toMatchObject({ here: 1, prev: 0, next: 0 });
  });

  it('auto-key while dragging: quiet writes at the play head are one undo step with coalesce', () => {
    const ed = setup();
    ed.keyCage('m', sheet(0));
    seconds = 2;
    ed.beginHold();
    for (const z of [0.5, 1, 1.5]) ed.keyCage('m', sheet(z), { quiet: true, coalesce: 'warp:m' });
    ed.endHold();
    expect(keysOf(ed)).toHaveLength(2);
    expect(dz(cageKeyInfo(ed.level, 'm')!.keys[1].cage)).toBeCloseTo(1.5, 5);
    ed.undo();
    expect(keysOf(ed)).toHaveLength(1);
  });

  it('Delete key removes the key at the play head only', () => {
    const ed = setup();
    ed.keyCage('m', sheet(0));
    seconds = 2;
    ed.keyCage('m', sheet(2));
    seconds = 1;
    expect(ed.deleteMeshKey('m')).toBe(false);
    seconds = 2;
    expect(ed.deleteMeshKey('m')).toBe(true);
    expect(keysOf(ed).map((k) => k.t)).toEqual([0]);
  });

  it('Reset of a key: writing the rest cage at the play head puts only that key back', () => {
    const ed = setup();
    ed.keyCage('m', sheet(0));
    seconds = 2;
    ed.keyCage('m', sheet(2));
    ed.keyCage('m', sheet(0));
    const info = cageKeyInfo(ed.level, 'm')!;
    expect(info.keys.map((k) => dz(k.cage))).toEqual([0, 0]);
  });

  it('changing Columns / Rows resamples every key and updates the Mesh Keyframes node in the same undo step', () => {
    const ed = setup();
    ed.keyCage('m', sheet(1));
    seconds = 2;
    ed.keyCage('m', sheet(2));
    ed.setParam('m', 'cols', 6);
    const node = ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!;
    expect(node.params).toMatchObject({ cols: 6, rows: 4, layers: 1 });
    const info = cageKeyInfo(ed.level, 'm')!;
    expect(info.keys.every((k) => k.cage.cols === 6 && k.cage.rows === 4 && k.cage.layers === 1)).toBe(true);
    expect(ed.level.nodes.find((n) => n.id === 'm')!.params.cols).toBe(6);
    ed.undo();
    expect(ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!.params.cols).toBe(4);
    expect(ed.level.nodes.find((n) => n.id === 'm')!.params.cols).not.toBe(6);
  });

  it('a wire from some other points node is refused', () => {
    const ed = setup();
    const other = ed.addNodeAt('noise-move-points', { x: 100, y: 100 });
    if (other && registry.get('noise-move-points')) {
      ed.connect({ node: other, port: 'points' }, { node: 'm', port: 'points' });
      expect(ed.keyCage('m', sheet(0))).toBeNull();
    }
  });
});

describe('keyed Continue in 3D', () => {
  const bent = regularMesh(4, 4).map((row, r) => row.map((p, c) => (r === 1 && c === 1 ? ([p[0] + 0.1, p[1]] as [number, number]) : p)));
  it('the keys become 3D cages (z = 0) wired into Cage of the new node, in one undo step', () => {
    const ed = setup('mesh-warp', { cols: 4, rows: 4 });
    ed.keyMesh('m', regularMesh(4, 4), 0.5625);
    seconds = 2;
    ed.keyMesh('m', bent, 0.5625);
    const keyId = ed.level.nodes.find((n) => n.type === 'keyframes-mesh')!.id;
    const before = structuredClone(ed.state.graph);
    const id = ed.continueMeshWarpIn3d('m')!;
    expect(id).toBeTruthy();
    const g = ed.level;
    expect(g.nodes.some((n) => n.id === 'm')).toBe(false);
    expect(g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`)).toEqual([`${keyId}.points>${id}.points`]);
    const info = cageKeyInfo(g, id)!;
    expect(info.keys.map((k) => k.t)).toEqual([0, 0.5]);
    expect(info.layers).toBe(1);
    const want = cageFromMesh(bent, 720 / 1280);
    info.keys[1].cage.p.forEach((v, i) => expect(v).toBeCloseTo(want.p[i], 4));
    expect(info.keys[1].cage.p[2]).toBe(0);
    expect(validateGraph(g, registry)).toEqual([]);
    ed.undo();
    expect(ed.state.graph.nodes).toEqual(before.nodes);
    expect(ed.state.graph.edges.map((e) => e.id).sort()).toEqual(before.edges.map((e) => e.id).sort());
  });

  it('refuses, with a message, when the keyframes node also feeds something else', () => {
    const ed = setup('mesh-warp', { cols: 4, rows: 4 });
    const keyId = ed.keyMesh('m', regularMesh(4, 4), 0.5625)!;
    const other = ed.addNodeAt('mesh-warp', { x: 900, y: 300 })!;
    ed.connect({ node: keyId, port: 'points' }, { node: other, port: 'points' });
    const before = ed.state.graph;
    expect(ed.continueMeshWarpIn3d('m')).toBeNull();
    expect(ed.state.graph).toBe(before);
    expect(ed.state.toasts.at(-1)?.text).toMatch(/keyframed/);
  });
});
