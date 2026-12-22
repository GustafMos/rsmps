import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph, wiresInto } = await import('../../engine/graph');
const { normalizeEdit } = await import('../../engine/lib/media-edit');
import type { Io } from '../../io/api';
import type { GraphDoc } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

const asset = (id: string, kind: string, duration = 0, hasAudio = false) => ({ id, name: `${id}.file`, kind, duration, hasAudio, fps: kind === 'video' ? 30 : 0, width: 8, height: 8 });
const ASSETS = [asset('pic', 'image'), asset('vid', 'video', 4, true), asset('snd', 'audio', 7, true), asset('obj', 'model')];

function setup() {
  const io = { registry, library: { list: () => ASSETS, assetInfo: (id: string) => ASSETS.find((a) => a.id === id) ?? null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = createGraph('t');
  g.nodes = [{ id: 'tl', type: 'media-timeline', x: 400, y: 0, params: {} }];
  ed.loadGraph(g as GraphDoc);
  return ed;
}
const clips = (ed: InstanceType<typeof Editor>) => normalizeEdit(ed.state.graph.nodes.find((n) => n.id === 'tl')!.params.edit).clips;
const view = (ed: InstanceType<typeof Editor>) => clips(ed).map((c) => [c.kind, c.track, c.start, c.duration, c.asset ?? '']);

describe('editor: media onto a Media Timeline', () => {
  it('appends a mixed batch, one source node each, the sound of a video only once, in one undo step', () => {
    const ed = setup();
    const before = ed.state.graph;
    const ids = ed.addClipsToTimeline('tl', ['pic', 'vid', 'snd', 'obj']);
    expect(ids.length).toBe(4);
    expect(view(ed)).toEqual([
      ['video', 0, 0, 5, ''],
      ['video', 0, 5, 4, ''],
      ['audio', 0, 5, 4, 'vid'],
      ['audio', 0, 9, 7, 'snd'],
    ]);
    expect(wiresInto(ed.state.graph, 'tl', 'clips').length).toBe(2);
    expect(wiresInto(ed.state.graph, 'tl', 'sounds').length).toBe(1);
    expect(ed.state.graph.nodes.length).toBe(4);
    for (const n of ed.state.graph.nodes.filter((n) => n.id !== 'tl')) expect(n.x).toBeLessThan(400);
    const said = ed.state.toasts.filter((t) => !t.text.includes('frame rate'));
    expect(said.map((t) => t.text)).toEqual([expect.stringContaining('obj.file')]);
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('a start time and a track: clips follow one another there, the linked sound moves along', () => {
    const ed = setup();
    ed.addClipsToTimeline('tl', ['vid', 'pic'], { start: 2, track: 1, kind: 'video' });
    expect(view(ed)).toEqual([
      ['video', 1, 2, 4, ''],
      ['audio', 0, 2, 4, 'vid'],
      ['video', 1, 6, 5, ''],
    ]);
  });

  it('a sound dropped on a video lane keeps the time and takes the first sound track', () => {
    const ed = setup();
    ed.addClipsToTimeline('tl', ['snd'], { start: 3, track: 2, kind: 'video' });
    expect(view(ed)).toEqual([['audio', 0, 3, 7, 'snd']]);
  });

  it('does nothing for a node that is not a Media Timeline, and only says why for an unusable file', () => {
    const ed = setup();
    const before = ed.state.graph;
    expect(ed.addClipsToTimeline('nope', ['pic'])).toEqual([]);
    expect(ed.addClipsToTimeline('tl', ['obj'])).toEqual([]);
    expect(ed.state.graph).toBe(before);
    expect(ed.state.toasts.length).toBe(1);
  });
});
