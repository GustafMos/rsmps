/**
 * Held live pictures: a tracker is some pictures behind, so the live sources wired into it are shown that many pictures late, and its
 * result fits what is on screen. Stand-ins: a camera that paints the frame counter and a finder that reads it back and takes k evaluations.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { createLiveTracker, setLiveDetectClock, type LiveTracker } from '../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../lib/live-hold';
import { harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 8;
const H = 8;
const STEP = 2; // grey levels per counted frame

const draws = new Map<string, number>();
const drew = (id: string) => draws.set(id, (draws.get(id) ?? 0) + 1);
const flat = (v: number) => ({ uniforms: { c: [v / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` });

const camera = defineNode({
  id: 'hold-camera',
  title: 'camera',
  category: 'input',
  description: 'a stand-in camera',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    n: { type: 'number', default: 0, label: 'Counter' },
  },
  render: (ctx) => {
    drew(ctx.path);
    void ctx.time.frame;
    return { image: ctx.gpu.pass({ label: 'hold-camera', size: ctx.canvas, ...flat(ctx.params.n * STEP) }) };
  },
});

/** A node between: passes the picture on. */
const copy = defineNode({
  id: 'hold-copy',
  title: 'copy',
  category: 'color',
  description: 'passes its picture on',
  inputs: { image: { type: 'image', required: true }, under: { type: 'image' } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => {
    drew(ctx.path);
    return { image: ctx.gpu.pass({ label: 'hold-copy', size: ctx.in.image, textures: { src: ctx.in.image }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smpNearest, uv, 0.0); }` }) };
  },
});

/** Moves with time, not live. */
const clockGen = defineNode({
  id: 'hold-gen',
  title: 'gen',
  category: 'generate',
  description: 'an animated generator',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => (drew(ctx.path), { image: ctx.gpu.pass({ label: 'hold-gen', size: ctx.canvas, ...flat(ctx.time.frame) }) }),
});

const join = defineNode({
  id: 'hold-join',
  title: 'join',
  category: 'composite',
  description: 'red = a, green = b, blue = c',
  inputs: { a: { type: 'image', required: true }, b: { type: 'image' }, c: { type: 'image' } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({
    image: ctx.gpu.pass({
      label: 'hold-join',
      size: ctx.in.a,
      textures: { ta: ctx.in.a, tb: ctx.in.b ?? ctx.in.a, tc: ctx.in.c ?? ctx.in.a },
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(ta, smpNearest, uv, 0.0).r, textureSampleLevel(tb, smpNearest, uv, 0.0).r, textureSampleLevel(tc, smpNearest, uv, 0.0).r, 1.0); }`,
    }),
  }),
});

/** The picture three steps back. */
const past = defineNode({
  id: 'hold-past',
  title: 'past',
  category: 'time',
  description: 'shows its input three pictures back',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: async (ctx) => {
    const old = (await ctx.pull('image', { seconds: Math.max(0, ctx.time.seconds - 3 / ctx.time.fps) })) as ImageValue;
    return { image: ctx.gpu.pass({ label: 'hold-past', size: old, textures: { src: old }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smpNearest, uv, 0.0); }` }) };
  },
});

/** Jobs waiting for their evaluation. */
let evaluation = 0;
let gates: { due: number; open: () => void; done: Promise<unknown> }[] = [];
/** What each finder's job saw: the evaluation it started in and the counter it read from its input. */
const looked: { node: string; at: number; n: number }[] = [];
const finders = new Map<string, LiveTracker<number>>();
const finderFor = (path: string) => {
  let t = finders.get(path);
  if (!t) finders.set(path, (t = createLiveTracker<number>()));
  return t;
};

function finderNode(id: string, today = false) {
  return defineNode({
    id,
    title: id,
    category: 'track',
    description: 'a stand-in finder: takes k evaluations and answers with the counter it saw',
    inputs: { image: { type: 'image', required: true, ...(today ? {} : { freshLive: true as const }) } },
    outputs: { image: { type: 'image' } },
    params: { holdPicture: HOLD_PARAM, k: { type: 'number', default: 1, label: 'Takes' } },
    render: async (ctx) => {
      const request = (pic: ImageValue) => ({
        timeMs: ctx.time.seconds * 1000,
        exact: ctx.quality === 'final',
        job: (live: boolean) => {
          const at = evaluation;
          const read = ctx.gpu.read(pic, false);
          let open = () => {};
          const gate = live ? new Promise<void>((r) => (open = r)) : Promise.resolve();
          const done = Promise.all([read, gate]).then(([d]) => {
            const n = Math.round(d[0] / STEP);
            looked.push({ node: ctx.path, at, n });
            return n;
          });
          if (live) gates.push({ due: at + ctx.params.k - 1, open, done });
          return done;
        },
      });
      const t = finderFor(ctx.path);
      const n = today ? await t.run(ctx.path, request(ctx.in.image)) : await runHeld(ctx, ctx.params.holdPicture, t, ctx.path, ctx.in.image, request);
      return { image: ctx.gpu.pass({ label: 'hold-finder', size: ctx.in.image, ...flat(n * STEP) }) };
    },
  });
}

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, port = 'image'): Edge => ({ id: `${from}-${to}-${port}`, from: { node: from, port: 'image' }, to: { node: to, port } });
const graph = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'hold',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 100, loop: false },
  nodes,
  edges,
});

let clock = 0;
afterEach(() => setLiveDetectClock(null));

/** Plays the graph, stamping every camera with the frame counter; returns the joined pixel [shown a, b, c] of each frame, in counted frames. */
async function play(g: GraphDoc, frames: number, opts: { quality?: 'final'; each?: (f: number, t: Awaited<ReturnType<typeof harness>>, g: GraphDoc) => GraphDoc | void } = {}) {
  clock = 0;
  evaluation = 0;
  gates = [];
  looked.length = 0;
  finders.clear();
  draws.clear();
  setLiveDetectClock(() => clock);
  const t = await harness([camera, copy, clockGen, join, past, finderNode('hold-finder'), finderNode('hold-finder-today', true)]);
  const out: number[][] = [];
  let doc = g;
  for (let f = 0; f < frames; f++) {
    doc = opts.each?.(f, t, doc) ?? doc;
    const stamped: GraphDoc = { ...doc, nodes: doc.nodes.map((n) => (n.type === 'hold-camera' ? { ...n, params: { ...n.params, liveTick: String(f + 1), n: f } } : n)) };
    evaluation = f;
    clock += 100;
    const r = await t.engine.evaluate({ graph: stamped, node: 'out', seconds: f / 10, quality: opts.quality });
    expect([...r.errors]).toEqual([]);
    const px = (await t.pixels(r.value as ImageValue)).at(4, 4);
    out.push([0, 1, 2].map((i) => Math.round(px[i] / STEP)));
    for (const gate of gates.filter((x) => x.due <= f)) {
      gate.open();
      await gate.done;
    }
    gates = gates.filter((x) => x.due > f);
    await new Promise((res) => setTimeout(res, 0));
  }
  return { t, out };
}

/** camera -> finder, joined with the camera itself. */
const simple = (k: number, hold: boolean, type = 'hold-finder') =>
  graph([node('cam', 'hold-camera'), node('find', type, { k, holdPicture: hold }), node('out', 'hold-join')], [edge('cam', 'find'), edge('cam', 'out', 'a'), edge('find', 'out', 'b')]);

const gaps = (out: number[][], from = 12) => out.slice(from).map((p) => p[0] - p[1]);

describe('held live pictures', () => {
  it('shows the picture the result was found in (1 evaluation)', async () => {
    const { out } = await play(simple(1, true), 30);
    expect(gaps(out)).toEqual(out.slice(12).map(() => 0));
    expect(out[29][0]).toBe(28); // one picture late
    expect(looked.filter((l) => l.n !== l.at)).toEqual([]); // the finder looks at the newest picture
  });

  it('with 2 evaluations: every picture has a result of its own (2 and 3 behind without holding)', async () => {
    const held = await play(simple(2, true), 40);
    expect(gaps(held.out)).toEqual(held.out.slice(12).map(() => 0));
    expect(held.out[39][0]).toBe(37);
    expect(looked.filter((l) => l.n !== l.at)).toEqual([]);
    const plain = await play(simple(2, false), 40);
    expect(new Set(gaps(plain.out))).toEqual(new Set([2, 3]));
    expect(plain.out[39][0]).toBe(39);
  });

  it('two finders of different speed on one camera: both have the result of the shown picture', async () => {
    const g = graph(
      [node('cam', 'hold-camera'), node('fast', 'hold-finder', { k: 1 }), node('slow', 'hold-finder', { k: 3 }), node('out', 'hold-join')],
      [edge('cam', 'fast'), edge('cam', 'slow'), edge('cam', 'out', 'a'), edge('fast', 'out', 'b'), edge('slow', 'out', 'c')],
    );
    const { out } = await play(g, 48);
    const steady = out.slice(18);
    expect(steady.every((p) => p[1] === p[0])).toBe(true); // the fast one fits every picture
    expect(steady.every((p) => p[2] === p[0])).toBe(true); // and so does the slow one
    expect(out[47][0]).toBe(44);
  });

  it('holds every branch of a held camera, leaves another camera alone, and draws nothing twice', async () => {
    // cam -> pre -> mid (also fed by a generator) -> finder; cam -> shown; cam2 (not wired into a finder) -> shown
    const g = graph(
      [node('cam', 'hold-camera'), node('cam2', 'hold-camera'), node('gen', 'hold-gen'), node('pre', 'hold-copy'), node('mid', 'hold-copy'), node('find', 'hold-finder', { k: 2 }), node('side', 'hold-copy'), node('j', 'hold-join'), node('out', 'hold-join')],
      [edge('cam', 'pre'), edge('pre', 'mid'), edge('gen', 'mid', 'under'), edge('mid', 'find'), edge('cam', 'side'), edge('side', 'out', 'a'), edge('cam2', 'out', 'b'), edge('mid', 'j', 'a'), edge('find', 'j', 'b'), edge('j', 'out', 'c')],
    );
    let before = new Map<string, number>();
    const { out } = await play(g, 40, { each: (f) => void (f === 20 && (before = new Map(draws))) });
    const per = (id: string) => (draws.get(id)! - before.get(id)!) / 20;
    expect(out.slice(12).map((p, i) => [p[0], p[1]])).toEqual(out.slice(12).map((_, i) => [i + 12 - 2, i + 12])); // side held, cam2 current
    expect(out.slice(12).every((p, i) => p[2] === i + 12 - 2)).toBe(true); // the other branch through the node between: the same picture
    expect(per('cam')).toBe(1);
    expect(per('cam2')).toBe(1);
    expect(per('gen')).toBe(1);
    expect(per('pre')).toBe(1); // newest drawn once, the held one comes from the cache
    expect(per('mid')).toBe(2); // the generator is not held, so the shown picture (old camera, new generator) is another one
    expect(per('side')).toBe(1);
  });

  it('a look back in time at a held camera counts from the held picture', async () => {
    const g = graph(
      [node('cam', 'hold-camera'), node('find', 'hold-finder', { k: 2 }), node('past', 'hold-past'), node('out', 'hold-join')],
      [edge('cam', 'find'), edge('cam', 'out', 'a'), edge('cam', 'past'), edge('past', 'out', 'b'), edge('find', 'out', 'c')],
    );
    const { out } = await play(g, 30);
    expect(out.slice(12).map((p) => p[0] - p[1])).toEqual(out.slice(12).map(() => 3));
    expect(out[29][0]).toBe(27);
  });

  it('with Hold picture off everything is byte for byte what it was, and nothing is kept', async () => {
    const run = async (type: string) => {
      const { t, out } = await play(simple(2, false, type), 20);
      return { out, rings: (t.engine as unknown as { liveRings: Map<string, unknown> }).liveRings.size };
    };
    const now = await run('hold-finder');
    const today = await run('hold-finder-today');
    expect(now.out).toEqual(today.out);
    expect(now.rings).toBe(0);
  });

  it('a project saved without the setting holds (Hold picture is on by default)', async () => {
    const g = simple(2, true);
    const { out } = await play({ ...g, nodes: g.nodes.map((n) => (n.id === 'find' ? node('find', 'hold-finder', { k: 2 }) : n)) }, 30);
    expect(gaps(out)).toEqual(out.slice(12).map(() => 0));
    expect(out[29][0]).toBeLessThan(29);
  });

  it('a final render is never held', async () => {
    const { out } = await play(simple(2, true), 12, { quality: 'final' });
    expect(out.map((p) => [p[0], p[1]])).toEqual(out.map((_, i) => [i, i]));
  });

  it('clear() drops the kept pictures; unwiring the finder lets the camera go back to the present', async () => {
    let retained = 0;
    const { t, out } = await play(simple(2, true), 60, {
      each: (f, h, g) => {
        if (f === 0) retained = h.gpu.stats().retainedTextures;
        if (f === 20) return { ...g, edges: g.edges.filter((e) => e.from.node !== 'find' && e.to.node !== 'find') };
      },
    });
    expect(out[19][0]).toBe(17);
    expect(out[59][0]).toBe(59);
    t.engine.clear();
    expect(t.gpu.stats().retainedTextures).toBe(retained);
  });

  it('a longer or shorter hold never shows an empty or wrong picture', async () => {
    const { out } = await play(simple(4, true), 90, { each: (f, _t, g) => (f === 30 ? { ...g, nodes: g.nodes.map((n) => (n.id === 'find' ? { ...n, params: { ...n.params, k: 1 } } : n)) } : undefined) });
    const shown = out.map((p) => p[0]);
    for (let f = 1; f < shown.length; f++) {
      expect(shown[f]).toBeGreaterThanOrEqual(shown[f - 1]); // never back in time
      expect(shown[f]).toBeGreaterThanOrEqual(f - 4);
    }
    expect(shown[25]).toBe(21);
  });
});
