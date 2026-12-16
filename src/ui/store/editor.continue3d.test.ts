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
const { addNode, connect, createGraph, validateGraph } = await import('../../engine/graph');
const { regularMesh, tessellate } = await import('../../engine/lib/warp');
const { anyCage, cageFromMesh, sheetMesh } = await import('../../engine/lib/warp3d');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

const bent = regularMesh(4, 4).map((row, r) => row.map((p, c) => (r === 1 && c === 2 ? ([p[0] + 0.08, p[1] - 0.06] as [number, number]) : p)));

function setup(params: Record<string, unknown> = {}, keyed = false) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0, imageSize: { width: 1280, height: 720 } }) } } as unknown as Io;
  const ed = new Editor(io);
  let g = createGraph('t');
  const src = addNode(g, registry, 'test-pattern', { x: 0, y: 0 });
  g = src.graph;
  const mw = addNode(g, registry, 'mesh-warp', { x: 300, y: 40 }, { mesh: bent, cols: 4, rows: 4, soft: true, softRadius: 0.5, smooth: 'linear', ...params });
  g = connect(mw.graph, registry, { node: src.node.id, port: 'image' }, { node: mw.node.id, port: 'image' });
  const out = addNode(g, registry, 'image-out', { x: 600, y: 40 });
  g = connect(out.graph, registry, { node: mw.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
  if (keyed) {
    const k = addNode(g, registry, 'keyframes-mesh', { x: 0, y: 200 });
    g = connect(k.graph, registry, { node: k.node.id, port: 'points' }, { node: mw.node.id, port: 'points' });
  }
  ed.loadGraph(g);
  return { ed, src: src.node.id, mw: mw.node.id, out: out.node.id };
}

describe('Mesh Warp "Continue in 3D"', () => {
  it('swaps in a Mesh Warp 3D with the same settings, moves the wires, selects and views it, in one undo step', () => {
    const { ed, src, mw, out } = setup();
    const before = structuredClone(ed.state.graph);
    const id = ed.continueMeshWarpIn3d(mw)!;
    expect(id).toBeTruthy();
    const g = ed.level;
    expect(g.nodes.some((n) => n.id === mw)).toBe(false);
    const n = g.nodes.find((x) => x.id === id)!;
    expect(n.type).toBe('mesh-warp-3d');
    expect([n.x, n.y]).toEqual([300, 40]);
    expect(n.params).toMatchObject({ cols: 4, rows: 4, smooth: 'linear', soft: true, softRadius: 2 });
    expect(anyCage(n.params.cage)).toMatchObject({ cols: 4, rows: 4, layers: 1 });
    const w = g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort();
    expect(w).toEqual([`${id}.image>${out}.image`, `${src}.image>${id}.image`].sort());
    expect(validateGraph(g, registry)).toEqual([]);
    expect(ed.state.selection).toEqual([id]);
    expect(ed.state.viewedNodeId).toBe(id);
    ed.undo();
    expect(ed.state.graph.nodes).toEqual(before.nodes);
    expect(ed.state.graph.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort()).toEqual(before.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`).sort());
    ed.redo();
    expect(ed.level.nodes.some((x) => x.id === id)).toBe(true);
  });

  it('a keyframed Mesh Warp is swapped too: see editor.cagekeys.test.ts for the keys', () => {
    const { ed, mw } = setup({}, true);
    const id = ed.continueMeshWarpIn3d(mw)!;
    expect(id).toBeTruthy();
    expect(ed.level.edges.some((e) => e.to.node === id && e.to.port === 'points')).toBe(true);
  });

  it('the sheet the cage makes is the surface the 2D mesh makes (same picture before and after), smooth and linear', () => {
    for (const smooth of [true, false]) {
      const aspect = 720 / 1280;
      const cage = cageFromMesh(bent, aspect);
      const sheet = sheetMesh(cage, smooth, 8);
      const flat = tessellate(bent, smooth, 8);
      const where = new Map<string, [number, number]>();
      for (let i = 0; i < flat.length; i += 4) where.set(`${flat[i + 2].toFixed(4)},${flat[i + 3].toFixed(4)}`, [flat[i], flat[i + 1]]);
      let checked = 0;
      for (let i = 0; i < sheet.uvs.length; i += 2) {
        const w = where.get(`${sheet.uvs[i].toFixed(4)},${sheet.uvs[i + 1].toFixed(4)}`);
        if (!w) continue;
        const x = sheet.positions[(i / 2) * 3] / 4 + 0.5;
        const y = 0.5 - sheet.positions[(i / 2) * 3 + 1] / (4 * aspect);
        expect(x).toBeCloseTo(w[0], 3);
        expect(y).toBeCloseTo(w[1], 3);
        expect(sheet.positions[(i / 2) * 3 + 2]).toBeCloseTo(0, 6);
        checked++;
      }
      expect(checked).toBeGreaterThan(100);
    }
  });
});
