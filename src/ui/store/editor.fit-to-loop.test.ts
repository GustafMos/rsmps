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
const { canFitToLoop, mediaClipSeconds } = await import('../../engine/lib/boolean-setup');
import type { Io } from '../../io/api';
import type { GraphDoc, NodeInstance } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

const ASSETS: Record<string, { id: string; kind: string; duration: number; fps: number }> = {
  vid: { id: 'vid', kind: 'video', duration: 6, fps: 30 },
  pic: { id: 'pic', kind: 'image', duration: 0, fps: 0 },
};

function setup(doc: Partial<GraphDoc>) {
  const io = { registry, library: { list: () => [], assetInfo: (id: string) => ASSETS[id] ?? null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph({ ...createGraph('t'), ...doc } as GraphDoc);
  return ed;
}
const info = (id: string) => ASSETS[id] ?? null;

describe('Fit to the loop', () => {
  const media = (assets: string[], extra: Record<string, unknown> = {}): NodeInstance => ({ id: 'm', type: 'media-in', x: 0, y: 0, params: { assets, ...extra } });

  it('adds a wired Loop Sync after the video with the real clip length, in one undo step', () => {
    const ed = setup({
      nodes: [media(['vid']), { id: 'out', type: 'output', x: 400, y: 0, params: {} }],
      edges: [{ id: 'e1', from: { node: 'm', port: 'image' }, to: { node: 'out', port: 'image' } }],
    });
    const id = ed.fitToLoop('m')!;
    const g = ed.level;
    const sync = g.nodes.find((n) => n.id === id)!;
    expect(sync.type).toBe('loop-sync');
    expect(sync.params.clip).toBe(6);
    const has = (f: string, t: string) => g.edges.some((e) => e.from.node === f && e.from.port === 'image' && e.to.node === t && e.to.port === 'image');
    expect(has('m', id)).toBe(true);
    expect(has(id, 'out')).toBe(true);
    expect(has('m', 'out')).toBe(false);
    expect(g.nodes.find((n) => n.id === 'out')!.x).toBeGreaterThan(400);
    expect(sync.x).toBeGreaterThan(0);
    expect(ed.state.selection).toEqual([id]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(2);
    expect(ed.level.edges).toHaveLength(1);
    expect(ed.level.edges[0].from.node).toBe('m');
  });

  it('uses the part between In and Out and the chosen frame rate', () => {
    expect(mediaClipSeconds(media(['vid'], { trim: [0.25, 0.75] }), info)).toBeCloseTo(3);
    expect(mediaClipSeconds(media(['vid'], { fps: 60 }), info)).toBeCloseTo(3); // twice as fast: half as long
  });

  it('is offered for a video only, not a still, an empty node or another node', () => {
    expect(canFitToLoop(registry, media(['vid']), info)).toBe(true);
    expect(canFitToLoop(registry, media(['pic']), info)).toBe(false);
    expect(canFitToLoop(registry, media([]), info)).toBe(false);
    expect(canFitToLoop(registry, { id: 'b', type: 'blur', x: 0, y: 0, params: {} }, info)).toBe(false);
    const ed = setup({ nodes: [media(['pic'])] });
    expect(ed.fitToLoop('m')).toBeNull();
    expect(ed.level.nodes).toHaveLength(1);
  });
});
