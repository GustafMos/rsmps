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
const { setAppSettings } = await import('../settings/prefs');
const { findKeying, keyState, valueAt } = await import('../lib/keying');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

let seconds = 0;
function setup(doc: Partial<GraphDoc> = {}) {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = { ...createGraph('t'), ...doc } as GraphDoc;
  g.project = { ...g.project, duration: 4, fps: 10, loop: true };
  ed.loadGraph(g);
  return ed;
}
const shape = (params: Record<string, unknown> = {}) => setup({ nodes: [{ id: 's', type: 'shape', x: 600, y: 100, params }], edges: [] });
const kf = (ed: InstanceType<typeof Editor>) => ed.level.nodes.filter((n) => n.type === 'keyframes');
const clock = (ed: InstanceType<typeof Editor>) => ed.keyClock();

beforeEach(() => {
  seconds = 0;
  setAppSettings({ keyAddToExisting: true });
});

describe('Key button', () => {
  it('first tap: a Keyframes node beside the object, wired into the setting, first key at the play head, one undo step', () => {
    const ed = shape({ x: 0.3 });
    const id = ed.keySetting('s', 'x')!;
    const g = ed.level;
    const node = g.nodes.find((n) => n.id === id)!;
    expect(node.type).toBe('keyframes');
    expect(node.x).toBeLessThan(600);
    expect(g.edges.some((e) => e.from.node === id && e.from.port === 'value' && e.to.node === 's' && e.to.port === 'x')).toBe(true);
    expect((node.params.curve as { keys: { t: number; v: number }[] }).keys).toEqual([{ t: 0, v: 0.3, interp: 'smooth' }]);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(keyState(g, 's', 'x', clock(ed))).toBe('here');
    ed.undo();
    expect(ed.level.nodes).toHaveLength(1);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('second key: move the play head, change the value, tap Key; it plays back as motion', () => {
    const ed = shape({ x: 0.2 });
    const id = ed.keySetting('s', 'x')!;
    seconds = 2;
    expect(keyState(ed.level, 's', 'x', clock(ed))).toBe('keyed');
    ed.keySetting('s', 'x', 0.8);
    const keys = (kf(ed)[0].params.curve as { keys: { t: number; v: number }[] }).keys;
    expect(keys.map((k) => [k.t, k.v])).toEqual([[0, 0.2], [0.5, 0.8]]);
    expect(kf(ed)).toHaveLength(1);
    expect(kf(ed)[0].id).toBe(id);
    expect(keyState(ed.level, 's', 'x', clock(ed))).toBe('here');
    expect(valueAt(ed.level, 's', 'x', { ...clock(ed), seconds: 1 }, true) as number).toBeGreaterThan(0.3);
    expect(valueAt(ed.level, 's', 'x', { ...clock(ed), seconds: 1 }, true) as number).toBeLessThan(0.7);
    // tapping again at the same time updates that key instead of adding one
    ed.keySetting('s', 'x', 0.9);
    expect((kf(ed)[0].params.curve as { keys: unknown[] }).keys).toHaveLength(2);
  });

  it('editing a keyed setting sets the key at the play head', () => {
    const ed = shape({ x: 0.2 });
    ed.keySetting('s', 'x');
    seconds = 1;
    ed.keySetting('s', 'x', 0.6, { quiet: true });
    expect((kf(ed)[0].params.curve as { keys: { v: number }[] }).keys.map((k) => k.v)).toEqual([0.2, 0.6]);
  });

  it('second setting goes on the same node as a new curve (one extra output)', () => {
    const ed = shape({ x: 0.2, y: 0.7 });
    const id = ed.keySetting('s', 'x')!;
    expect(ed.keySetting('s', 'y')).toBe(id);
    expect(kf(ed)).toHaveLength(1);
    const node = kf(ed)[0];
    expect(node.params.channels).toBe(2);
    expect((node.params.curve2 as { keys: { v: number }[] }).keys[0].v).toBe(0.7);
    expect(ed.level.edges.some((e) => e.from.node === id && e.from.port === 'value2' && e.to.node === 's' && e.to.port === 'y')).toBe(true);
    expect(findKeying(ed.level, 's', 'y')!.channel).toBe(2);
    expect(validateGraph(ed.level, registry)).toEqual([]);
    seconds = 2;
    ed.keySetting('s', 'y', 0.1);
    expect((kf(ed)[0].params.curve2 as { keys: { v: number }[] }).keys.map((k) => k.v)).toEqual([0.7, 0.1]);
    expect((kf(ed)[0].params.curve as { keys: unknown[] }).keys).toHaveLength(1);
  });

  it('preference off: every new setting gets its own node', () => {
    setAppSettings({ keyAddToExisting: false });
    const ed = shape({ x: 0.2, y: 0.7 });
    const a = ed.keySetting('s', 'x')!;
    const b = ed.keySetting('s', 'y')!;
    expect(a).not.toBe(b);
    expect(kf(ed)).toHaveLength(2);
    expect(validateGraph(ed.level, registry)).toEqual([]);
  });

  it('colors use Color Keyframes: stops in time order', () => {
    const ed = shape({ fill: [1, 0, 0, 1] });
    const id = ed.keySetting('s', 'fill')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.type).toBe('keyframes-color');
    seconds = 2;
    ed.keySetting('s', 'fill', [0, 0, 1, 1]);
    const n = ed.level.nodes.find((x) => x.id === id)!;
    expect(n.params.palette).toEqual([[1, 0, 0], [0, 0, 1]]);
    expect((n.params.pace as { keys: { t: number; v: number }[] }).keys.map((k) => [k.t, k.v])).toEqual([[0, 0], [0.5, 1]]);
    const end = valueAt(ed.level, 's', 'fill', { ...clock(ed), seconds: 2 }, true) as number[];
    expect(end[2]).toBeCloseTo(1, 3);
    expect(validateGraph(ed.level, registry)).toEqual([]);
  });

  it('vectors use a Motion Path with two curves', () => {
    const ed = setup({ nodes: [{ id: 't', type: 'transform', x: 600, y: 0, params: { translate: [0.1, 0.2] } }], edges: [] });
    const id = ed.keySetting('t', 'translate')!;
    const n = ed.level.nodes.find((x) => x.id === id)!;
    expect(n.type).toBe('keyframes-xy');
    expect(n.params.mode).toBe('curves');
    seconds = 4;
    ed.keySetting('t', 'translate', [0.5, 0.5]);
    expect(valueAt(ed.level, 't', 'translate', { ...clock(ed), seconds: 4 }, false)).toEqual([0.5, 0.5]);
    expect(validateGraph(ed.level, registry)).toEqual([]);
  });

  it('a whole-number setting and a setting someone else drives are left alone', () => {
    const ed = shape();
    expect(ed.keySetting('s', 'kind')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });

  it('an old Keyframes project (one curve, no channels) loads and still gets a second curve', () => {
    const old = setup({
      nodes: [
        { id: 'k', type: 'keyframes', x: 0, y: 0, params: { curve: { keys: [{ t: 0, v: 0, interp: 'linear' }, { t: 1, v: 1, interp: 'linear' }] }, repeat: 1 } },
        { id: 's', type: 'shape', x: 600, y: 0, params: {} },
      ],
      edges: [{ id: 'e', from: { node: 'k', port: 'value' }, to: { node: 's', port: 'x' } }],
    });
    expect(validateGraph(old.level, registry)).toEqual([]);
    expect(findKeying(old.level, 's', 'x')!.channel).toBe(1);
    old.keySetting('s', 'y', 0.4);
    expect(old.level.nodes.find((n) => n.id === 'k')!.params.channels).toBe(2);
    expect(kf(old)).toHaveLength(1);
  });
});

describe('Key button on a curve', () => {
  const line = (v: number) => ({ keys: [{ t: 0, v: 0, interp: 'linear' as const }, { t: 1, v, interp: 'linear' as const }] });
  const grade = () => setup({ nodes: [{ id: 'c', type: 'curves', x: 600, y: 100, params: { master: line(1) } }], edges: [] });
  type Curve = { keys: { t: number; v: number }[] };

  it('makes one Curve Keyframes node, then adds keys at the play head; halfway is between', () => {
    const ed = grade();
    const id = ed.keySetting('c', 'master')!;
    const node = () => ed.level.nodes.find((n) => n.id === id)!;
    expect(node().type).toBe('keyframes-curve');
    expect(node().params).toMatchObject({ loop: 'never', wrap: false, keys: [{ t: 0, curve: line(1) }] });
    expect(ed.level.edges.some((e) => e.from.node === id && e.from.port === 'curve' && e.to.node === 'c' && e.to.port === 'master')).toBe(true);
    expect(validateGraph(ed.level, registry)).toEqual([]);
    expect(keyState(ed.level, 'c', 'master', clock(ed))).toBe('here');
    seconds = 2;
    expect(keyState(ed.level, 'c', 'master', clock(ed))).toBe('keyed');
    ed.keySetting('c', 'master', line(0.2), { quiet: true });
    expect(keyState(ed.level, 'c', 'master', clock(ed))).toBe('here');
    expect((node().params.keys as unknown[]).length).toBe(2);
    const mid = valueAt(ed.level, 'c', 'master', { ...clock(ed), seconds: 1 }, true) as Curve;
    expect(mid.keys[1].v).toBeCloseTo(0.6);
    ed.keySetting('c', 'master', line(0.4), { quiet: true });
    expect((node().params.keys as unknown[]).length).toBe(2);
    expect(ed.level.nodes).toHaveLength(2);
  });

  it('a drag is one undo step, and hue curves are marked to wrap', () => {
    const ed = grade();
    const id = ed.keySetting('c', 'hueVsSat')!;
    expect(ed.level.nodes.find((n) => n.id === id)!.params.wrap).toBe(true);
    seconds = 1;
    ed.beginHold();
    for (const v of [0.6, 0.7, 0.8]) ed.keySetting('c', 'hueVsSat', line(v), { quiet: true, coalesce: 'k:c:hueVsSat' });
    ed.endHold();
    ed.undo();
    expect((ed.level.nodes.find((n) => n.id === id)!.params.keys as unknown[]).length).toBe(1);
  });
});
