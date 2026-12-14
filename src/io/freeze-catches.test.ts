/**
 * Live catches of Freeze into Points: stored as hidden project media, one undo step each, kept by project files, never carried by a
 * share link, and read with the care of any text that may come from outside.
 */
import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('../ui/store/editor');
const { Registry } = await import('../engine/define');
const { registerBuiltins } = await import('../engine/nodes');
const { addNode, createGraph } = await import('../engine/graph');
const { FreezeCatches, catchOwner } = await import('./freeze-catches');
const { catchesOf } = await import('../engine/lib/freeze-catch-list');
const { isLiveFreeze } = await import('../engine/lib/freeze-live');
const { shareFileText, parseShareText } = await import('./share');
import type { AssetInfo, GraphDoc } from '../engine/types';
import type { Io } from './api';

const registry = new Registry();
registerBuiltins(registry);

/** A media library that keeps hidden assets in memory. */
function fakeLibrary() {
  const assets = new Map<string, AssetInfo & { owner?: string; slot?: string }>();
  const blobs = new Map<string, Blob>();
  return {
    assets,
    blobs,
    async attachBlob(owner: string, slot: string, name: string, blob: Blob) {
      const found = [...assets.values()].find((a) => a.owner === owner && a.slot === slot);
      const id = found?.id ?? `a${assets.size + 1}`;
      const info = { id, name, kind: 'model', owner, slot, hidden: true } as unknown as AssetInfo & { owner?: string; slot?: string };
      assets.set(id, info);
      blobs.set(id, blob);
      return info;
    },
    list: () => [...assets.values()],
    async remove(id: string) {
      assets.delete(id);
      blobs.delete(id);
    },
    async removeOwned(owner: string) {
      for (const a of [...assets.values()]) if (a.owner === owner) await this.remove(a.id);
    },
  };
}

const bytes = new Uint8Array([1, 2, 3, 4]);
const freezeGraph = (params: Record<string, unknown> = {}): GraphDoc => {
  const g = createGraph('t');
  return { ...g, nodes: [{ id: 'fz', type: 'freeze-to-points', x: 0, y: 0, params }], edges: [] };
};

describe('FreezeCatches (the store)', () => {
  it('stores a catch as a hidden asset of the project and node, tells the editor, and answers with the asset id', async () => {
    const lib = fakeLibrary();
    const c = new FreezeCatches(lib as never, async () => 'proj1');
    const seen: unknown[] = [];
    c.onCatch = (path, entry) => seen.push({ path, entry });
    const id = await c.publish('grp/fz', { tick: 5, at: 1.23456, bytes, count: 7 });
    expect(id).toBe('a1');
    expect(lib.assets.get('a1')).toMatchObject({ owner: catchOwner('proj1', 'grp/fz'), hidden: true });
    expect(seen).toEqual([{ path: 'grp/fz', entry: { asset: 'a1', at: 1.235, count: 7 } }]);
    expect(await lib.blobs.get('a1')!.arrayBuffer()).toEqual(bytes.buffer);
  });

  it('stores nothing when nobody is there to add it to the project', async () => {
    const lib = fakeLibrary();
    const c = new FreezeCatches(lib as never, async () => 'proj1');
    expect(await c.publish('fz', { tick: 1, at: 0, bytes, count: 1 })).toBeNull();
    expect(lib.assets.size).toBe(0);
  });

  it('prune drops the catches of this project that no node names, and nothing else', async () => {
    const lib = fakeLibrary();
    const c = new FreezeCatches(lib as never, async () => 'p1');
    c.onCatch = () => undefined;
    const keep = (await c.publish('fz', { tick: 1, at: 0, bytes, count: 1 }))!;
    const undone = (await c.publish('fz', { tick: 2, at: 1, bytes, count: 1 }))!;
    lib.assets.set('other', { id: 'other', owner: 'freeze:p2:fz' } as never);
    lib.assets.set('bake', { id: 'bake', owner: 'bake:p1:x' } as never);
    const n = await c.prune('p1', freezeGraph({ catches: [{ asset: keep, at: 0, count: 1 }] }));
    expect(n).toBe(1);
    expect([...lib.assets.keys()].sort()).toEqual(['bake', keep, 'other'].sort());
    expect(lib.assets.has(undone)).toBe(false);
  });
});

describe('prune across projects', () => {
  it('keeps an asset that another project (a duplicate, pasted nodes) still names', async () => {
    const lib = fakeLibrary();
    const copy = freezeGraph({ catches: [] });
    const original = new FreezeCatches(lib as never, async () => 'p1', async () => [freezeGraph({ catches: [{ asset: 'a1', at: 0, count: 1 }] })]);
    original.onCatch = () => undefined;
    const shared = (await original.publish('fz', { tick: 1, at: 0, bytes, count: 1 }))!;
    const lonely = (await original.publish('fz', { tick: 2, at: 1, bytes, count: 1 }))!;
    expect(shared).toBe('a1');
    // the original no longer names a1 itself, but the duplicate does: only the one nobody names goes
    expect(await original.prune('p1', copy)).toBe(1);
    expect(lib.assets.has('a1')).toBe(true);
    expect(lib.assets.has(lonely)).toBe(false);
  });
  it('deletes nothing when the other projects cannot be read', async () => {
    const lib = fakeLibrary();
    const c = new FreezeCatches(lib as never, async () => 'p1', async () => { throw new Error('x'); });
    c.onCatch = () => undefined;
    await c.publish('fz', { tick: 1, at: 0, bytes, count: 1 });
    expect(await c.prune('p1', freezeGraph())).toBe(0);
    expect(lib.assets.size).toBe(1);
  });
});

describe('the pending press (host memory)', () => {
  it('stays until the catch is stored, however long that takes; only the same press', async () => {
    const lib = fakeLibrary();
    const c = new FreezeCatches(lib as never, async () => 'p1');
    c.onCatch = () => undefined;
    c.press('fz', 777);
    expect(c.isPending('fz', 777)).toBe(true);
    expect(c.isPending('fz', 778)).toBe(false);
    await c.publish('fz', { tick: 777, at: 0, bytes, count: 1 });
    expect(c.isPending('fz', 777)).toBe(false);
  });
  it('is kept when nothing was stored', async () => {
    const c = new FreezeCatches(fakeLibrary() as never, async () => 'p1'); // no editor: nothing is stored
    c.press('fz', 5);
    expect(await c.publish('fz', { tick: 5, at: 0, bytes, count: 1 })).toBeNull();
    expect(c.isPending('fz', 5)).toBe(true);
  });
  it('the editor press registers it with the host', () => {
    const calls: [string, number][] = [];
    const ed = new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, freezeCatches: { onCatch: null, press: (p: string, t: number) => calls.push([p, t]) } } as unknown as Io);
    ed.loadGraph(freezeGraph());
    ed.pressFreezeNow(['fz'], 42);
    expect(calls).toEqual([['fz', 42]]);
  });
});

describe('the catches list and the press', () => {
  it('reads the list as untrusted text: plain ids, finite numbers, a short list', () => {
    expect(catchesOf([{ asset: 'a1', at: 2, count: 10 }, { asset: '../../x', at: 1, count: 1 }, { asset: 'a2', at: NaN, count: 1 }, { asset: 'a1', at: 3, count: 1 }, 'x', null])).toEqual([{ asset: 'a1', at: 2, count: 10 }]);
    expect(catchesOf(Array.from({ length: 60 }, (_, i) => ({ asset: `a${i}`, at: i, count: 1 })))).toHaveLength(24);
    expect(catchesOf('nope')).toEqual([]);
  });
  it('a live camera before the node means Freeze now catches the frame; a clip means a moment', () => {
    let g = createGraph('t');
    const cam = addNode(g, registry, 'camera-in', { x: 0, y: 0 });
    g = cam.graph;
    const fz = addNode(g, registry, 'freeze-to-points', { x: 300, y: 0 });
    g = { ...fz.graph, edges: [{ id: 'e', from: { node: cam.node.id, port: 'image' }, to: { node: fz.node.id, port: 'image' } }] };
    expect(isLiveFreeze(g, registry, fz.node.id)).toBe(true);
    const clip = addNode(createGraph('t'), registry, 'solid', { x: 0, y: 0 });
    const f2 = addNode(clip.graph, registry, 'freeze-to-points', { x: 300, y: 0 });
    expect(isLiveFreeze({ ...f2.graph, edges: [{ id: 'e', from: { node: clip.node.id, port: 'image' }, to: { node: f2.node.id, port: 'image' } }] }, registry, f2.node.id)).toBe(false);
  });
});

describe('in the editor: one undo step, and the press itself is not a step', () => {
  const setup = () => {
    const ed = new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, freezeCatches: { onCatch: null, press: () => undefined } } as unknown as Io);
    ed.loadGraph(freezeGraph());
    return ed;
  };
  it('a stored catch adds one entry; undo removes it, redo brings it back', () => {
    const ed = setup();
    ed.addFreezeCatch('fz', { asset: 'a1', at: 2, count: 50 });
    expect(catchesOf(ed.state.graph.nodes[0].params.catches)).toHaveLength(1);
    ed.undo();
    expect(catchesOf(ed.state.graph.nodes[0].params.catches)).toHaveLength(0);
    ed.redo();
    expect(catchesOf(ed.state.graph.nodes[0].params.catches)).toHaveLength(1);
  });
  it('the editor receives catches from the store', async () => {
    const lib = fakeLibrary();
    const store = new FreezeCatches(lib as never, async () => 'p');
    const ed = new Editor({ registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) }, freezeCatches: store } as unknown as Io);
    ed.loadGraph(freezeGraph());
    await store.publish('fz', { tick: 1, at: 0.5, bytes, count: 3 });
    expect(catchesOf(ed.state.graph.nodes[0].params.catches)).toEqual([{ asset: 'a1', at: 0.5, count: 3 }]);
  });
  it('pressing Freeze now writes only the time, with no undo step', () => {
    const ed = setup();
    expect(ed.state.canUndo).toBe(false);
    ed.pressFreezeNow(['fz'], 123456);
    expect(ed.state.graph.nodes[0].params.catchTick).toBe(123456);
    expect(ed.state.canUndo).toBe(false);
  });
});

describe('share links', () => {
  const withCatch = freezeGraph({ catches: [{ asset: 'a1', at: 2, count: 50 }], catchTick: Date.now(), detail: 1234 });
  it('a share link or file carries no catches and no press, and the report says so', () => {
    const { text, report } = shareFileText(withCatch, registry);
    expect(text).not.toContain('a1');
    expect(text).not.toContain('catchTick');
    expect(report.dropped.join(' ')).toMatch(/1 live freeze/);
    const { graph: back } = parseShareText(text, registry);
    expect(catchesOf(back.nodes[0].params.catches)).toEqual([]);
    expect(back.nodes[0].params.detail).toBe(1234);
  });
});
