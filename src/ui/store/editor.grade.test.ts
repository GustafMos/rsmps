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
const { canGrade, gradeThis, GRADE_CHAIN } = await import('../../engine/lib/grade-setup');
import type { Io } from '../../io/api';
import type { GraphDoc, NodeInstance } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

function setup(doc: Partial<GraphDoc>) {
  const io = { registry, library: { list: () => [], assetInfo: () => null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), ...doc } as GraphDoc);
  return ed;
}
const src: NodeInstance = { id: 'm', type: 'gradient', x: 0, y: 0, params: {} };
const blur: NodeInstance = { id: 'b', type: 'blur', x: 300, y: 0, params: {} };
const out: NodeInstance = { id: 'out', type: 'image-out', x: 600, y: 0, params: {} };
const wire = (id: string, f: string, t: string) => ({ id, from: { node: f, port: 'image' }, to: { node: t, port: 'image' } });

describe('Grade this', () => {
  it('adds a wired chain in a frame called Grade, moves what the node fed to the end, one undo step', () => {
    const ed = setup({ nodes: [src, blur, out], edges: [wire('e1', 'm', 'b'), wire('e2', 'b', 'out')] });
    const before = JSON.stringify(ed.level);
    const focus = ed.gradeThis('b')!;
    const g = ed.level;
    const chain = GRADE_CHAIN.map((t) => g.nodes.find((n) => n.type === t)!);
    expect(chain.every(Boolean)).toBe(true);
    expect(focus).toBe(chain[2].id);
    const has = (f: string, t: string) => g.edges.some((e) => e.from.node === f && e.from.port === 'image' && e.to.node === t && e.to.port === 'image');
    expect(has('b', chain[0].id)).toBe(true);
    for (let i = 0; i < 3; i++) expect(has(chain[i].id, chain[i + 1].id)).toBe(true);
    expect(has(chain[3].id, 'out')).toBe(true);
    expect(has('b', 'out')).toBe(false);
    // left to right, no overlap, downstream node moved out of the way
    for (let i = 0; i < 3; i++) expect(chain[i + 1].x).toBeGreaterThan(chain[i].x);
    expect(chain[0].x).toBeGreaterThan(blur.x);
    expect(g.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(chain[3].x);
    // one frame, named Grade, around the four and nothing else
    const frame = g.frames!.find((f) => f.label === 'Grade')!;
    expect(frame).toBeTruthy();
    expect(g.nodes.filter((n) => n.frame === frame.id).map((n) => n.id).sort()).toEqual(chain.map((n) => n.id).sort());
    expect(ed.state.selection).toEqual([focus]);
    ed.undo();
    expect(JSON.stringify(ed.level)).toBe(before);
  });

  it('is not offered on outputs, on nodes with no picture, or inside a Grade frame', () => {
    const ed = setup({ nodes: [src, blur, out], edges: [wire('e1', 'm', 'b')] });
    expect(canGrade(registry, src, ed.level)).toBe(true);
    expect(canGrade(registry, out, ed.level)).toBe(false);
    expect(canGrade(registry, { id: 'x', type: 'oscillator', x: 0, y: 0, params: {} }, ed.level)).toBe(false);
    expect(canGrade(registry, undefined)).toBe(false);
    ed.gradeThis('b');
    const inside = ed.level.nodes.find((n) => n.type === 'curves')!;
    expect(canGrade(registry, inside, ed.level)).toBe(false);
    // another node is still fine
    expect(canGrade(registry, ed.level.nodes.find((n) => n.id === 'm'), ed.level)).toBe(true);
    expect(() => gradeThis(ed.level, registry, inside.id)).toThrow();
  });
});
