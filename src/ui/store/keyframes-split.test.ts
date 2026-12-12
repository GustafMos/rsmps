import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { harness } = await import('../../engine/testing');
const { createGraph, addNode, connect, validateGraph } = await import('../../engine/graph');
const { splitMergeOffers } = await import('./split-merge');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const line = (a: number, b: number) => ({ keys: [{ t: 0, v: a, interp: 'linear' as const }, { t: 1, v: b, interp: 'linear' as const }] });
const FRAMES = [0, 0.3, 0.8, 1.4, 1.9];

async function build() {
  const t = await harness();
  let g = createGraph('t');
  g.project = { ...g.project, duration: 2, fps: 10, loop: true };
  const k = addNode(g, t.registry, 'keyframes', { x: 0, y: 0 }, { channels: 3, curve: line(0, 1), curve2: line(5, 1), curve3: line(2, 9), scale: 2, offset: 1 });
  g = k.graph;
  const sinks: string[] = [];
  for (const [i, port] of ['value', 'value2', 'value3'].entries()) {
    const m = addNode(g, t.registry, 'math', { x: 300, y: i * 100 }, { op: 'add' });
    g = connect(m.graph, t.registry, { node: k.node.id, port }, { node: m.node.id, port: 'a' });
    sinks.push(m.node.id);
  }
  const io = { registry: t.registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(g);
  return { t, ed, sinks, key: k.node.id };
}
async function picture(t: Awaited<ReturnType<typeof harness>>, g: GraphDoc, sinks: string[]) {
  const out: number[][] = [];
  for (const s of FRAMES) out.push(await Promise.all(sinks.map(async (n) => ((await t.engine.evaluate({ graph: g, node: n, seconds: s })) as { value: number }).value)));
  return out;
}
const kf = (g: GraphDoc) => g.nodes.filter((n) => n.type === 'keyframes');

describe('Keyframes split and merge', () => {
  it('split: one node per curve, every wire kept, same picture, one undo step', async () => {
    const { t, ed, sinks, key } = await build();
    const before = await picture(t, ed.level, sinks);
    expect(before[1][0]).not.toBe(before[1][1]);
    ed.select([key]);
    expect(splitMergeOffers(ed.level, ['m' + 'x']).length).toBe(0);
    expect(ed.splitSelected()).toBe(true);
    const g = ed.level;
    expect(kf(g)).toHaveLength(3);
    expect(kf(g).every((n) => n.params.channels === 1)).toBe(true);
    for (const s of sinks) expect(g.edges.filter((e) => e.to.node === s)).toHaveLength(1);
    expect(new Set(sinks.map((s) => g.edges.find((e) => e.to.node === s)!.from.node)).size).toBe(3);
    expect(validateGraph(g, t.registry)).toEqual([]);
    expect(await picture(t, g, sinks)).toEqual(before);
    ed.undo();
    expect(kf(ed.level)).toHaveLength(1);
    expect(ed.level.nodes.find((n) => n.id === key)!.params.channels).toBe(3);
  });

  it('merge: puts the curves back into one node, same picture, one undo step', async () => {
    const { t, ed, sinks, key } = await build();
    const before = await picture(t, ed.level, sinks);
    ed.select([key]);
    ed.splitSelected();
    ed.select(kf(ed.level).map((n) => n.id));
    expect(ed.mergeSelected()).toBe(true);
    const g = ed.level;
    expect(kf(g)).toHaveLength(1);
    expect(kf(g)[0].params.channels).toBe(3);
    expect(validateGraph(g, t.registry)).toEqual([]);
    expect(await picture(t, g, sinks)).toEqual(before);
    ed.undo();
    expect(kf(ed.level)).toHaveLength(3);
  });

  it('merge refuses nodes that would change the picture, and a single node cannot be merged or split', async () => {
    const { t, ed, key } = await build();
    ed.select([key]);
    ed.splitSelected();
    const [a, b] = kf(ed.level);
    ed.setParam(b.id, 'offset', 7);
    ed.select([a.id, b.id]);
    const count = kf(ed.level).length;
    expect(ed.mergeSelected()).toBe(false);
    expect(kf(ed.level)).toHaveLength(count);
    ed.select([a.id]);
    expect(ed.splitSelected()).toBe(false);
    expect(splitMergeOffers(ed.level, [a.id])[0].merge).toBe(false);
    void t;
  });
});
