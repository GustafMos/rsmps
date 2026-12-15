/**
 * Live history: a node that looks at earlier frames (Echo, Frame Blend, trails...) of something that depends on a live source gets that
 * node's own recent results, not a re-run of everything upstream at "another frame" (which can only draw the camera's current picture again).
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { harness, RenderTally } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 8;
const H = 8;
/** A flat picture whose red level is `n * 10` (so the picture says which camera frame it is). */
const levelOf = (n: number) => n * 10;

/** How many times each test node really drew (the engine's timings do not show the renders of an earlier-frame pull). */
const draws = new Map<string, number>();
const drew = (id: string) => draws.set(id, (draws.get(id) ?? 0) + 1);

function liveSource(id: string) {
  return defineNode({
    id,
    title: 'live',
    category: 'input',
    description: 'a stand-in camera: draws the counter it is given; stamped with a new liveTick every frame',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {
      liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
      n: { type: 'number', default: 0, label: 'Counter' },
    },
    render: (ctx) => {
      drew(id);
      void ctx.time.frame; // a camera is read at a moment: the result depends on time
      return { image: ctx.gpu.pass({ label: 'lh-source', size: ctx.canvas, uniforms: { c: [(ctx.params.n * 10) / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) };
    },
  });
}

/** The same picture without a live source: the colour comes from the project's frame. */
function animatedSource(id: string) {
  return defineNode({
    id,
    title: 'animated',
    category: 'generate',
    description: 'an animated generator (no live source)',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render: (ctx) => (drew(id), { image: ctx.gpu.pass({ label: 'lh-anim', size: ctx.canvas, uniforms: { c: [(ctx.time.frame * 10) / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) }),
  });
}

/** A picture that depends on live input AND on project time: its red level is the frame number (so a ring entry says which frame it came from). */
function frameTint(id: string) {
  return defineNode({
    id,
    title: 'frame tint',
    category: 'color',
    description: 'draws the project frame number as a flat level; takes a picture so it depends on whatever is wired in',
    inputs: { image: { type: 'image', required: true } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: (ctx) => {
      void ctx.in.image;
      return { image: ctx.gpu.pass({ label: 'lh-frame', size: ctx.canvas, uniforms: { c: [ctx.time.frame / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) };
    },
  });
}

/** Pulls the pictures 1..count steps earlier and keeps them for the test to look at. */
function probe(id: string, seen: ImageValue[][], count = 4) {
  return defineNode({
    id,
    title: 'probe',
    category: 'time',
    description: 'pulls earlier pictures of its input',
    inputs: { image: { type: 'image', required: true } },
    outputs: { image: { type: 'image' } },
    params: {},
    render: async (ctx) => {
      const { fps } = ctx.time;
      const now = ctx.time.seconds;
      const got: ImageValue[] = [];
      for (let i = 1; i <= count; i++) {
        const target = ctx.time.loop ? (((now - i / fps) % ctx.time.duration) + ctx.time.duration) % ctx.time.duration : Math.max(0, now - i / fps);
        const v = await ctx.pull('image', { seconds: target });
        if (v) got.push(v as ImageValue);
      }
      seen.push(got);
      return { image: ctx.in.image };
    },
  });
}

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, port = 'image'): Edge => ({ id: `${from}-${to}`, from: { node: from, port: 'image' }, to: { node: to, port } });
const graph = (nodes: NodeInstance[], edges: Edge[], project: Partial<GraphDoc['project']> = {}): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'live history',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 100, loop: false, ...project },
  nodes,
  edges,
});

/** Stamp a new tick (and counter) into the source, the way the player does: a new document object each frame. */
const stamp = (g: GraphDoc, id: string, f: number): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, liveTick: String(f + 1), n: f } } : n)) });

async function level(t: Awaited<ReturnType<typeof harness>>, img: ImageValue): Promise<number> {
  return Math.round((await t.pixels(img)).at(W >> 1, H >> 1)[0]);
}

describe('live history', () => {
  it('renders the chain once per frame and hands out the pictures of 1 to 4 steps ago', async () => {
    const seen: ImageValue[][] = [];
    draws.clear();
    const t = await harness([liveSource('lh-live'), probe('lh-probe', seen)]);
    const base = graph(
      [node('src', 'lh-live'), node('fx', 'blur', { radius: 1 }), node('p', 'lh-probe')],
      [edge('src', 'fx'), edge('fx', 'p')],
    );
    const tally = new RenderTally();
    for (let f = 0; f < 10; f++) {
      const r = await t.engine.evaluate({ graph: stamp(base, 'src', f), node: 'p', seconds: f / 10 });
      expect([...r.errors]).toEqual([]);
      tally.reset();
      tally.add(r);
      expect(draws.get('lh-live')).toBe(f + 1); // one real render of the camera per frame, however many earlier pictures were asked for
      expect(tally.get('fx')).toBe(1);
      expect(seen[f]).toHaveLength(4);
      const got = await Promise.all(seen[f].map((v) => level(t, v)));
      // step i back is the picture of frame f - i; before the start of history it is the oldest one there is
      const want = [1, 2, 3, 4].map((i) => levelOf(Math.max(0, f - i)));
      expect(got).toEqual(want); // (frame 0: all four are the current picture)
    }
  });

  it('keeps memory steady over 200 frames and holds nothing after clear()', async () => {
    const seen: ImageValue[][] = [];
    const t = await harness([liveSource('lh-live'), probe('lh-probe', seen)]);
    const base = graph([node('src', 'lh-live'), node('fx', 'blur', { radius: 1 }), node('p', 'lh-probe')], [edge('src', 'fx'), edge('fx', 'p')]);
    const eng = t.engine as unknown as { cacheBytes: number; liveRings: Map<string, unknown[]>; liveBytes: number };
    const retainedAtStart = t.gpu.stats().retainedTextures;
    const sample: { textures: number; bytes: number; ring: number }[] = [];
    for (let f = 0; f < 200; f++) {
      await t.engine.evaluate({ graph: stamp(base, 'src', f), node: 'p', seconds: f / 10 });
      seen.length = 0;
      if (f === 40 || f === 120 || f === 199) {
        const st = t.gpu.stats();
        sample.push({ textures: st.objects.liveTextures, bytes: eng.cacheBytes, ring: eng.liveBytes });
      }
    }
    expect(sample[0].ring).toBeGreaterThan(0);
    expect(sample[2].textures).toBe(sample[0].textures);
    expect(sample[2].textures).toBe(sample[1].textures);
    expect(sample[2].bytes).toBe(sample[0].bytes);
    for (const ring of eng.liveRings.values()) expect(ring.length).toBeLessThanOrEqual(6);
    t.engine.clear();
    expect(eng.liveRings.size).toBe(0);
    expect(eng.liveBytes).toBe(0);
    expect(eng.cacheBytes).toBe(0);
    expect(t.gpu.stats().retainedTextures).toBe(retainedAtStart); // nothing the history held is still held
  });

  it('without a live source an earlier frame is still evaluated for real, with the same pictures as before', async () => {
    const run = async (history: boolean) => {
      const seen: ImageValue[][] = [];
      draws.clear();
      const t = await harness([animatedSource('lh-anim'), probe('lh-probe', seen)]);
      t.engine.liveHistory = history;
      const g = graph([node('src', 'lh-anim'), node('fx', 'blur', { radius: 1 }), node('p', 'lh-probe')], [edge('src', 'fx'), edge('fx', 'p')]);
      const out: number[][] = [];
      for (let f = 0; f < 8; f++) {
        await t.engine.evaluate({ graph: { ...g }, node: 'p', seconds: f / 10 });
        out.push(await Promise.all(seen[f].map((v) => level(t, v))));
      }
      const eng = t.engine as unknown as { liveRings: Map<string, unknown> };
      return { out, rings: eng.liveRings.size, drawn: draws.get('lh-anim') ?? 0 };
    };
    const on = await run(true);
    const off = await run(false);
    expect(on.out).toEqual(off.out);
    expect(on.rings).toBe(0);
    expect(on.drawn).toBe(off.drawn);
    expect(on.drawn).toBeGreaterThan(8); // more than one per frame: the earlier frames really were drawn
    // the real earlier frames: frame f - i, clamped at the start
    expect(on.out[6]).toEqual([5, 4, 3, 2].map(levelOf));
  });

  it('keeps going across the loop seam', async () => {
    const seen: ImageValue[][] = [];
    const t = await harness([liveSource('lh-live'), probe('lh-probe', seen, 1)]);
    const base = graph([node('src', 'lh-live'), node('p', 'lh-probe')], [edge('src', 'p')], { duration: 1, fps: 5, loop: true });
    // frames 0..4, then 0 again: the picture one step before the wrapped frame 0 is the last frame of the loop
    let k = 0;
    const levels: number[] = [];
    for (const frame of [0, 1, 2, 3, 4, 0, 1]) {
      await t.engine.evaluate({ graph: stamp(base, 'src', k++), node: 'p', seconds: frame / 5 });
      levels.push(await level(t, seen[seen.length - 1][0]));
    }
    // the source's counter is the tick (k), not the frame: the step before is simply the previous tick
    expect(levels).toEqual([0, 0, 1, 2, 3, 4, 5].map(levelOf));
  });

  it('Blob Tracker renders once per frame when Region Trails looks back at its regions', async () => {
    draws.clear();
    const t = await harness([liveSource('lh-live')]);
    const base = graph(
      [node('src', 'lh-live'), node('blobs', 'detect-blobs'), node('tr', 'region-trails', { length: 4 })],
      [edge('src', 'blobs'), edge('src', 'tr'), { id: 'e3', from: { node: 'blobs', port: 'regions' }, to: { node: 'tr', port: 'regions' } }],
    );
    const tally = new RenderTally();
    for (let f = 0; f < 8; f++) {
      const r = await t.engine.evaluate({ graph: stamp(base, 'src', f), node: 'tr', seconds: f / 10 });
      expect([...r.errors]).toEqual([]);
      tally.reset();
      tally.add(r);
      expect(tally.get('blobs')).toBe(1);
      expect(draws.get('lh-live')).toBe(f + 1);
    }
  });

  it('starts the history over after a scrub back, so no pull is served a later frame', async () => {
    const seen: ImageValue[][] = [];
    const t = await harness([liveSource('lh-live'), frameTint('lh-frame'), probe('lh-probe', seen)]);
    const base = graph([node('src', 'lh-live'), node('fr', 'lh-frame'), node('p', 'lh-probe')], [edge('src', 'fr'), edge('fr', 'p')]);
    const levels: number[][] = [];
    let k = 0;
    for (const frame of [50, 51, 52, 10, 11]) {
      const r = await t.engine.evaluate({ graph: stamp(base, 'src', k++), node: 'p', seconds: frame / 10 });
      expect([...r.errors]).toEqual([]);
      levels.push(await Promise.all(seen[seen.length - 1].map((v) => level(t, v))));
    }
    expect(levels[2]).toEqual([51, 50, 50, 50]); // going forward: history by steps
    expect(levels[3]).toEqual([10, 10, 10, 10]); // scrubbed back: nothing from frames 50-52
    expect(levels[4]).toEqual([10, 10, 10, 10]); // one step back from 11 is 10
  });

  it('still serves history by steps when frames are skipped', async () => {
    const seen: ImageValue[][] = [];
    const t = await harness([liveSource('lh-live'), frameTint('lh-frame'), probe('lh-probe', seen)]);
    const base = graph([node('src', 'lh-live'), node('fr', 'lh-frame'), node('p', 'lh-probe')], [edge('src', 'fr'), edge('fr', 'p')]);
    const levels: number[][] = [];
    let k = 0;
    for (const frame of [0, 2, 5]) {
      await t.engine.evaluate({ graph: stamp(base, 'src', k++), node: 'p', seconds: frame / 10 });
      levels.push(await Promise.all(seen[seen.length - 1].map((v) => level(t, v))));
    }
    expect(levels[2]).toEqual([2, 0, 0, 0]); // one step back is the frame before the skip, two steps the one before that
  });
});
