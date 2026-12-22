/**
 * Playing history: while the player PLAYS a preview, a time-shifted pull of something that is not a live source is answered from what that
 * node really drew a moment ago. With `playbackHistory = 'nearest'` that is the kept picture nearest at or before the wanted frame, so frames
 * playback skipped are never drawn just to be looked at (the default, 'exact', is in playing-exact.test.ts). Paused, final and export renders
 * stay exact. Also: a Sound wire does not make the node upstream draw its picture.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 8;
const H = 8;
const draws = new Map<string, number>();
const drew = (id: string) => draws.set(id, (draws.get(id) ?? 0) + 1);

const anim = defineNode({
  id: 'ph-anim',
  title: 'animated',
  category: 'generate',
  description: 'draws the project frame number as a flat level',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => (drew('anim'), { image: ctx.gpu.pass({ label: 'ph-anim', size: ctx.canvas, uniforms: { c: [ctx.time.frame / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) }),
});

function probe(seen: ImageValue[][]) {
  return defineNode({
    id: 'ph-probe',
    title: 'probe',
    category: 'time',
    description: 'pulls earlier pictures of its input',
    inputs: { image: { type: 'image', required: true } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: async (ctx) => {
      const { fps } = ctx.time;
      const got: ImageValue[] = [];
      for (let i = 1; i <= 4; i++) got.push((await ctx.pull('image', { seconds: Math.max(0, ctx.time.seconds - i / fps) })) as ImageValue);
      seen.push(got);
      return { image: ctx.in.image };
    },
  });
}

const sound = defineNode({
  id: 'ph-sound',
  title: 'sound',
  category: 'input',
  description: 'a sound source that also has a picture',
  inputs: {},
  outputs: { image: { type: 'image' }, audio: { type: 'audio' } },
  params: { gain: { type: 'number', default: 1, label: 'Gain' } },
  render: (ctx) => (drew('sound'), { image: ctx.gpu.pass({ label: 'ph-sound', size: ctx.canvas, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.5); }` }) }),
});
const sink = defineNode({
  id: 'ph-sink',
  title: 'sink',
  category: 'input',
  description: 'reads the sound by time',
  inputs: { audio: { type: 'audio', label: 'Sound' } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => (drew('sink'), { image: ctx.gpu.pass({ label: 'ph-sink', size: ctx.canvas, uniforms: { c: [ctx.time.frame / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) }),
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, fromPort = 'image', toPort = 'image'): Edge => ({ id: `${from}-${to}`, from: { node: from, port: fromPort }, to: { node: to, port: toPort } });
const graph = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'playing history',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 100, loop: false },
  nodes,
  edges,
});

describe('playing history', () => {
  async function run(frames: number[], opts: { playing: boolean; quality?: 'preview' | 'final'; nearest?: boolean }) {
    const seen: ImageValue[][] = [];
    draws.clear();
    const t = await harness([anim, probe(seen)]);
    if (opts.nearest) t.engine.playbackHistory = 'nearest';
    const g = graph([node('src', 'ph-anim'), node('fx', 'blur', { radius: 1 }), node('p', 'ph-probe')], [edge('src', 'fx'), edge('fx', 'p')]);
    const levels: number[][] = [];
    for (let i = 0; i < frames.length; i++) {
      await t.engine.evaluate({ graph: { ...g }, node: 'p', seconds: frames[i] / 10, quality: opts.quality, playing: opts.playing });
      levels.push(await Promise.all(seen[i].map(async (v) => Math.round((await t.pixels(v)).at(W >> 1, H >> 1)[0]))));
    }
    return { levels, drawn: draws.get('anim') ?? 0 };
  }

  it('paused, the earlier pictures are the exact earlier frames', async () => {
    const r = await run([10, 13, 16, 19], { playing: false });
    expect(r.levels[3]).toEqual([18, 17, 16, 15]);
  });

  it('\'nearest\', playing at a third of the speed: each earlier picture is the nearest one really drawn at or before it, and nothing extra is drawn', async () => {
    const frames = Array.from({ length: 12 }, (_, i) => 10 + i * 3);
    const r = await run(frames, { playing: true, nearest: true });
    // frame 40 (kept: 40, 37, 34 ...): wanted 39, 38, 37, 36 -> 37, 37, 37, 34 (39 and 38 were never drawn: the nearest one before them)
    expect(r.levels[10]).toEqual([37, 37, 37, 34]);
    expect(r.drawn).toBeLessThanOrEqual(frames.length + 4 * 3); // one picture per frame, plus the first frames before any history exists
    const exact = await run(frames, { playing: false });
    expect(exact.drawn).toBeGreaterThan(r.drawn);
  });

  it('playing in order gives the same pictures as the exact way', async () => {
    const frames = Array.from({ length: 10 }, (_, i) => 10 + i);
    const r = await run(frames, { playing: true });
    expect(r.levels[9]).toEqual([18, 17, 16, 15]);
  });

  it('a final-quality render stays exact even when asked as playing', async () => {
    const r = await run([10, 13, 16, 19], { playing: true, quality: 'final' });
    expect(r.levels[3]).toEqual([18, 17, 16, 15]);
  });

  it('a scrub back starts the history over', async () => {
    const seen: ImageValue[][] = [];
    const t = await harness([anim, probe(seen)]);
    const g = graph([node('src', 'ph-anim'), node('fx', 'blur', { radius: 1 }), node('p', 'ph-probe')], [edge('src', 'fx'), edge('fx', 'p')]);
    for (const f of [30, 33, 36, 39, 20]) await t.engine.evaluate({ graph: { ...g }, node: 'p', seconds: f / 10, playing: true });
    const got = await Promise.all(seen[4].map(async (v) => Math.round((await t.pixels(v)).at(W >> 1, H >> 1)[0])));
    expect(got).toEqual([19, 18, 17, 16]); // frame 20's own past, not the pictures of frames 30..39
  });
});

describe('Sound wires', () => {
  it('a node that only takes the Sound of a source does not make the source draw its picture, yet follows its settings', async () => {
    draws.clear();
    const t = await harness([sound, sink]);
    const g = graph([node('s', 'ph-sound'), node('k', 'ph-sink')], [edge('s', 'k', 'audio', 'audio')]);
    for (const f of [0, 1, 2]) await t.engine.evaluate({ graph: { ...g }, node: 'k', seconds: f / 10 });
    expect(draws.get('sound') ?? 0).toBe(0);
    expect(draws.get('sink')).toBe(3);
    // the same frame again: cached
    await t.engine.evaluate({ graph: { ...g }, node: 'k', seconds: 2 / 10 });
    expect(draws.get('sink')).toBe(3);
    // an edit upstream of the Sound wire draws the node again
    const edited: GraphDoc = { ...g, nodes: g.nodes.map((n) => (n.id === 's' ? { ...n, params: { gain: 2 } } : n)) };
    await t.engine.evaluate({ graph: edited, node: 'k', seconds: 2 / 10 });
    expect(draws.get('sink')).toBe(4);
  });
});
