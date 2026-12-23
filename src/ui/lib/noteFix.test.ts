import { afterEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('../store/editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph } = await import('../../engine/graph');
const { setLightDevice } = await import('../../engine/lib/device-class');
const { applyFixes, fixesUpstream, fixFor, noteWithout } = await import('./noteFix');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);
afterEach(() => setLightDevice(false));

/** Two Depth Smokes, the second drawing over what the first made, both on a heavy Quality. */
function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const a = addNode(createGraph('t'), registry, 'smoke-from-depth', { x: 0, y: 0 }, { detail: 'normal' });
  const b = addNode(a.graph, registry, 'smoke-from-depth', { x: 400, y: 0 }, { detail: 'high' });
  ed.loadGraph(connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' }));
  const detail = () => ed.state.graph.nodes.map((n) => n.params.detail);
  return { ed, a: a.node.id, b: b.node.id, detail };
}

describe('one-tap mends', () => {
  it('are offered on a phone for a heavy choice only', () => {
    const { ed, a } = setup();
    const def = registry.get('smoke-from-depth')!;
    const node = ed.state.graph.nodes.find((n) => n.id === a)!;
    expect(fixFor(def, node)).toBeNull();
    expect(fixesUpstream(ed.state.graph, registry, a)).toEqual([]);
    setLightDevice(true);
    expect(fixFor(def, node)).toEqual({ note: 'Heavy for a phone', label: 'Use Automatic', set: { detail: 'auto' } });
    for (const detail of ['auto', 'phone']) expect(fixFor(def, { ...node, params: { detail } })).toBeNull();
    // saved without the setting: it stays Normal, which is heavy here
    expect(fixFor(def, { ...node, params: {} })).not.toBeNull();
    expect(fixFor(def, { ...node, bypass: true })).toBeNull();
    for (const d of registry.list()) if (d.noteFix) expect((d.noteFix({ detail: 'high', size: '518' } as never, { light: true })?.label.length ?? 0) <= 18).toBe(true);
  });

  it('mend every node that makes the viewed picture in one undo step', () => {
    setLightDevice(true);
    const { ed, a, b, detail } = setup();
    expect(fixesUpstream(ed.state.graph, registry, a)).toHaveLength(1);
    const all = fixesUpstream(ed.state.graph, registry, b);
    expect(all).toHaveLength(2);
    applyFixes(ed, all);
    expect(detail()).toEqual(['auto', 'auto']);
    expect(fixesUpstream(ed.state.graph, registry, b)).toEqual([]);
    ed.undo();
    expect(detail()).toEqual(['normal', 'high']);
    expect(ed.state.canUndo).toBe(false);
  });

  it('take their own words out of the node note', () => {
    expect(noteWithout('Heavy for a phone', 'Heavy for a phone')).toBe('');
    expect(noteWithout('Heavy for a phone. Lit by 2 lights', 'Heavy for a phone')).toBe('Lit by 2 lights');
  });
});
