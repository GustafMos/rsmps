import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, connect, createGraph, wiresInto } = await import('../../engine/graph');
const { normalizeEdit, soundClips } = await import('../../engine/lib/media-edit');
const { clipSourceTime } = await import('../../engine/lib/media-time');
const { nodeRects } = await import('../lib/geometry');
import type { Io } from '../../io/api';
import type { EditList, ListClip } from '../../io/edit-lists';
import type { GraphDoc, NodeInstance } from '../../engine/types';

const registry = new Registry();
registerBuiltins(registry);

interface Asset { id: string; name: string; kind: string; duration: number; hasAudio: boolean; fps: number; width: number; height: number }
const asset = (name: string, kind = 'video', duration = 20, hasAudio = kind !== 'image', fps = kind === 'video' ? 25 : 0): Asset => ({ id: `id-${name}`, name, kind, duration, hasAudio, fps, width: 8, height: 8 });
const BASE = [asset('city.mp4'), asset('dancer.mp4'), asset('title.png', 'image', 0, false), asset('song.wav', 'audio', 30)];

function setup(assets: Asset[] = [...BASE], graph?: (g: GraphDoc) => GraphDoc) {
  const io = { registry, library: { list: () => assets, assetInfo: (id: string) => assets.find((a) => a.id === id) ?? null }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  const g = createGraph('t');
  g.nodes = [{ id: 'tl', type: 'media-timeline', x: 900, y: 0, params: {} }];
  ed.loadGraph(graph ? graph(g as GraphDoc) : (g as GraphDoc));
  return ed;
}

type Ed = InstanceType<typeof Editor>;
const node = (ed: Ed, id = 'tl') => ed.state.graph.nodes.find((n) => n.id === id)!;
const clips = (ed: Ed, id = 'tl') => normalizeEdit(node(ed, id).params.edit).clips;
const sourceNode = (ed: Ed, port: 'clips' | 'sounds', wire: number): NodeInstance => node(ed, wiresInto(ed.state.graph, 'tl', port)[wire].from.node);
const view = (ed: Ed) => clips(ed).map((c) => [c.kind, c.source, c.start, c.in, c.duration, c.asset ?? '', c.waits ? 'waits' : '']);

const clip = (source: string, start: number, duration: number, more: Partial<ListClip> = {}): ListClip => ({ kind: 'video', source, track: 0, start, in: 0, duration, fadeIn: 0, fadeOut: 0, level: 1, speed: 1, name: source, ...more });
function list(c: ListClip[], more: Partial<EditList> = {}): EditList {
  const keys = [...new Set(c.map((x) => x.source))];
  return { format: 'OTIO', title: 'My cut', fps: 25, notes: [], clips: c, sources: keys.map((key) => ({ key, name: key, kind: c.some((x) => x.source === key && x.kind === 'video') ? 'video' : 'audio' })), ...more };
}

const AV = [clip('city.mp4', 0, 4, { in: 2, link: 'a' }), clip('city.mp4', 0, 4, { kind: 'audio', in: 2, link: 'a' })];

describe('editor: an edit list onto a Media Timeline', () => {
  it('makes one node per file, keeps linked sound with its picture, wires other sound, in one undo step', () => {
    const ed = setup();
    const before = ed.state.graph;
    ed.importEditList(list([...AV, clip('city.mp4', 4, 2, { in: 8 }), clip('title.png', 6, 2), clip('dancer.mp4', 0, 3, { kind: 'audio', track: 1 }), clip('song.wav', 0, 8, { kind: 'audio', track: 2 })]));
    expect(view(ed)).toEqual([
      ['video', 0, 0, 2, 4, '', ''],
      ['audio', -1, 0, 2, 4, 'id-city.mp4', ''],
      ['video', 0, 4, 8, 2, '', ''],
      ['video', 1, 6, 0, 2, '', ''],
      ['audio', 0, 0, 0, 3, 'id-dancer.mp4', ''],
      ['audio', 1, 0, 0, 8, 'id-song.wav', ''],
    ]);
    expect(clips(ed)[0].link).toBe(clips(ed)[1].link);
    expect(sourceNode(ed, 'sounds', 0)).toMatchObject({ type: 'media-in' });
    expect(sourceNode(ed, 'sounds', 1)).toMatchObject({ type: 'audio-file' });
    expect(ed.state.graph.nodes.length).toBe(5);
    expect(ed.state.graph.frames?.map((f) => f.label)).toEqual(['My cut']);
    expect(node(ed).params.setsLength).toBe(true);
    expect(ed.state.graph.project.duration).toBe(8);
    expect(ed.state.timelineNode).toBe('tl');
    // no node on top of another
    const rects = [...nodeRects(ed.state.graph, registry).values()];
    for (const a of rects) for (const b of rects) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    // removing a sound wire removes its clip
    const wire = wiresInto(ed.state.graph, 'tl', 'sounds')[0].id;
    ed.disconnect(wire);
    expect(clips(ed).some((c) => c.asset === 'id-dancer.mp4')).toBe(false);
    ed.undo();
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('leaves an empty named node for a missing file, and takes its sound once a file is chosen', () => {
    const ed = setup();
    ed.importEditList(list([clip('lost.mov', 0, 4, { link: 'a' }), clip('lost.mov', 0, 4, { kind: 'audio', link: 'a' }), clip('mute.mov', 4, 2, { link: 'b' }), clip('mute.mov', 4, 2, { kind: 'audio', link: 'b' }), clip('lost.wav', 0, 3, { kind: 'audio', track: 1 })]));
    const lost = sourceNode(ed, 'clips', 0);
    expect(lost).toMatchObject({ type: 'media-in', label: 'lost.mov' });
    expect(sourceNode(ed, 'sounds', 0)).toMatchObject({ type: 'audio-file', label: 'lost.wav' });
    expect(view(ed)).toEqual([
      ['video', 0, 0, 0, 4, '', ''],
      ['audio', -1, 0, 0, 4, '', 'waits'],
      ['video', 1, 4, 0, 2, '', ''],
      ['audio', -1, 4, 0, 2, '', 'waits'],
      ['audio', 0, 0, 0, 3, '', 'waits'],
    ]);
    expect(soundClips(normalizeEdit(node(ed).params.edit))).toEqual([]);
    ed.setParam(lost.id, 'assets', ['id-city.mp4']);
    ed.setParam(sourceNode(ed, 'clips', 1).id, 'assets', ['id-title.png']); // no sound in it
    ed.setParam(sourceNode(ed, 'sounds', 0).id, 'assets', ['id-song.wav']);
    expect(view(ed)).toEqual([
      ['video', 0, 0, 0, 4, '', ''],
      ['audio', -1, 0, 0, 4, 'id-city.mp4', ''],
      ['video', 1, 4, 0, 2, '', ''],
      ['audio', 0, 0, 0, 3, 'id-song.wav', ''],
    ]);
  });

  it('plays a changed speed through the Media In frame rate and leaves its sound out', () => {
    const ed = setup();
    ed.importEditList(list([clip('city.mp4', 0, 4, { in: 6, speed: 0.5, link: 'a' }), clip('city.mp4', 0, 4, { kind: 'audio', in: 6, speed: 0.5, link: 'a' }), clip('city.mp4', 4, 2, { in: 6, speed: -2 }), clip('dancer.mp4', 6, 2, { in: 1, speed: 20 })]));
    expect(clips(ed).map((c) => [c.kind, c.source, c.in, c.duration, c.link])).toEqual([['video', 0, 12, 4, expect.anything()], ['video', 1, 1, 2, undefined], ['video', 2, 1, 2, undefined]]);
    expect([0, 1, 2].map((w) => sourceNode(ed, 'clips', w).params.fps)).toEqual([12.5, 50, 0]);
    const said = ed.state.toasts.map((t) => t.text).join(' ');
    expect(said).toContain('Imported 3 clips from 2 files.');
  });

  it('holds a freeze frame: the node is trimmed to that one frame', () => {
    const ed = setup();
    ed.importEditList(list([clip('city.mp4', 0, 5, { in: 7.5, speed: 0 })]));
    const n = sourceNode(ed, 'clips', 0);
    const c = clips(ed)[0];
    expect([c.in, c.duration]).toEqual([0, 5]);
    const p = { trim: n.params.trim as number[], fps: Number(n.params.fps), offset: 0, loopVideo: n.params.loopVideo as boolean };
    for (const t of [0, 0.02, 0.5, 4.99]) expect(Math.floor(clipSourceTime({ duration: 20, fps: 25 }, p, c.in + t) * 25)).toBe(187);
  });

  it('appends after what is there, keeps the old clips and link ids apart', () => {
    const ed = setup();
    ed.importEditList(list(AV));
    ed.importEditList(list(AV));
    expect(clips(ed).map((c) => [c.kind, c.source, c.start])).toEqual([['video', 0, 0], ['audio', -1, 0], ['video', 1, 4], ['audio', -1, 4]]);
    expect(new Set(clips(ed).map((c) => c.link)).size).toBe(2);
    expect(new Set(clips(ed).map((c) => c.id)).size).toBe(4);
  });

  it('sets the frame rate in the same step, and only when asked', () => {
    const film = () => setup([asset('city.mp4', 'video', 20, true, 30)]);
    const kept = film();
    kept.importEditList(list(AV));
    expect(kept.state.graph.project.fps).toBe(25);
    const ed = film();
    const before = ed.state.graph;
    ed.importEditList(list(AV), { fps: 24 });
    expect(ed.state.graph.project.fps).toBe(24);
    ed.undo();
    expect(ed.state.graph).toBe(before);
  });

  it('makes a timeline where there is none and wires it only into a free Output', () => {
    const out = (wired: boolean) => (g: GraphDoc): GraphDoc => {
      let next = addNode({ ...g, nodes: [] }, registry, 'image-out', { x: 500, y: 0 });
      const o = next.node;
      let graph = next.graph;
      if (wired) {
        next = addNode(graph, registry, 'media-in', { x: 0, y: 0 });
        graph = connect(next.graph, registry, { node: next.node.id, port: 'image' }, { node: o.id, port: 'image' });
      }
      return graph;
    };
    for (const wired of [false, true]) {
      const ed = setup([...BASE], out(wired));
      const before = ed.state.graph;
      const id = ed.importEditList(list(AV))!;
      const o = ed.state.graph.nodes.find((n) => n.type === 'image-out')!;
      expect(wiresInto(ed.state.graph, o.id, 'image').map((e) => e.from.node === id)).toEqual([!wired]);
      expect(clips(ed, id).length).toBe(2);
      ed.undo();
      expect(ed.state.graph).toBe(before);
    }
  });

  it('takes 2000 clips of 200 files quickly', () => {
    const assets = Array.from({ length: 200 }, (_, i) => asset(`f${i}.mp4`));
    const ed = setup(assets);
    const many = list(Array.from({ length: 2000 }, (_, i) => clip(`f${i % 200}.mp4`, i, 1)));
    const t0 = performance.now();
    ed.importEditList(many);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(clips(ed).length).toBe(2000);
    expect(ed.state.graph.nodes.length).toBe(201);
  });
});
