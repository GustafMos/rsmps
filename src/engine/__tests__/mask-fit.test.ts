/**
 * Mask fit: with a live source, the mask found in picture N is shown on picture N. A stand-in camera paints a bar at position
 * frame * STEP, a fake person finder reads it from the pixels it is given and answers after a set delay, and the output joins picture and
 * mask. The offset (in pictures) between the two bars is measured on every frame.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { makeGroup } from '../group';
import { setLiveDetectClock } from '../lib/live-detect';
import { setPersonMaskService } from '../lib/person-mask-bridge';
import personMask from '../nodes/mask/person-mask.node';
import { harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 96;
const H = 8;
const STEP = 4;
const BAR = 8;
const SPAN = W - BAR;

const camera = defineNode({
  id: 'fit-camera',
  title: 'camera',
  category: 'input',
  description: 'a stand-in camera',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
  render: (ctx) => {
    // (the picture number is the project frame: only the stamp changes in the document, as with a real camera)
    const x = (ctx.time.frame * STEP) % SPAN;
    return { image: ctx.gpu.pass({ label: 'fit-camera', size: ctx.canvas, uniforms: { x0: x / W, x1: (x + BAR) / W }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = select(0.0, 1.0, uv.x > u.x0 && uv.x < u.x1); return vec4f(v, v, v, 1.0); }' }) };
  },
});

const join = defineNode({
  id: 'fit-join',
  title: 'join',
  category: 'composite',
  description: 'red = picture, green = mask',
  inputs: { a: { type: 'image', required: true }, b: { type: 'mask', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({
    image: ctx.gpu.pass({ label: 'fit-join', size: ctx.in.a, textures: { ta: ctx.in.a, tb: ctx.in.b }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(ta, smpNearest, uv, 0.0).r, textureSampleLevel(tb, smpNearest, uv, 0.0).r, 0.0, 1.0); }' }),
  }),
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, out: string, port: string): Edge => ({ id: `${from}-${to}-${port}`, from: { node: from, port: out }, to: { node: to, port } });

/** A project as saved before "Hold picture" existed (no setting on the node), with the mask's edge tools off so it is the finder's own. */
const graph = (pm: Record<string, unknown> = {}): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'fit',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 1000, loop: false },
  nodes: [node('cam', 'fit-camera'), node('pm', 'person-mask', { edges: 0, softness: 0, ...pm }), node('out', 'fit-join')],
  edges: [edge('cam', 'pm', 'image', 'image'), edge('cam', 'out', 'image', 'a'), edge('pm', 'out', 'mask', 'b')],
});

/** How many renders after the one it was asked in each job finishes (0 = before the next render). */
const LATENCY: Record<string, (i: number) => number> = {
  'within the picture': () => 0,
  'just after the next one started': () => 1,
  '2.5 pictures': (i) => 2 + (i % 2),
  jitter: (i) => [0, 2, 1, 3, 1, 0, 2, 2][(i * 5) % 8],
};

afterEach(() => {
  setLiveDetectClock(null);
  setPersonMaskService(null);
});

const tick = () => new Promise((r) => setTimeout(r, 0));

async function play(latency: (i: number) => number, opts: { frames?: number; extra?: boolean; group?: boolean; pm?: Record<string, unknown> } = {}) {
  let clock = 0;
  let render = 0;
  let jobs = 0;
  let gates: { due: number; open: () => void }[] = [];
  setLiveDetectClock(() => clock);
  setPersonMaskService({
    open: async () => ({
      provider: 'fake',
      segment: (rgba: Uint8ClampedArray, width: number, height: number) => {
        const data = new Float32Array(width * height);
        for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] > 127 ? 1 : 0;
        const result = { data, width, height };
        // the very first frame waits for its own result (as after a jump), so that one is there at once
        if (jobs === 0) return jobs++, Promise.resolve(result);
        return new Promise<typeof result>((resolve) => gates.push({ due: render + latency(jobs++), open: () => resolve(result) }));
      },
    }),
  } as never);
  const t = await harness([camera, join, personMask]);
  const open = async () => {
    await t.gpu.device.queue.onSubmittedWorkDone();
    for (let i = 0; i < 4; i++) await tick();
    for (const g of gates.filter((x) => x.due <= render)) g.open();
    gates = gates.filter((x) => x.due > render);
    for (let i = 0; i < 4; i++) await tick();
  };
  let stamp = 0;
  const g = opts.group ? makeGroup(graph(opts.pm), t.registry, ['pm']).graph : graph(opts.pm);
  const draw = async (frame: number, nodeId: string, port: string, proxy = 1) => {
    const stamped: GraphDoc = { ...g, nodes: g.nodes.map((n) => (n.id === 'cam' ? { ...n, params: { liveTick: String(++stamp) } } : n)) };
    const r = await t.engine.evaluate({ graph: stamped, node: nodeId, port, seconds: frame / 10, proxy });
    expect([...r.errors]).toEqual([]);
    return r.value as ImageValue;
  };
  /** Left edge of the bar in row 4 of a channel, or -1. */
  const left = (px: { at(x: number, y: number): number[] }, ch: number) => {
    for (let x = 0; x < W; x++) if (px.at(x, 4)[ch] > 127) return x;
    return -1;
  };
  const offsets: number[] = [];
  const delay: number[] = [];
  for (let f = 0; f < (opts.frames ?? 70); f++) {
    render = f;
    clock += 100;
    const out = await draw(f, 'out', 'image');
    const px = await t.pixels(out);
    const shown = left(px, 0);
    const mask = left(px, 1);
    const n = SPAN / STEP;
    const diff = (a: number, b: number) => ((((a - b) / STEP) % n) + n) % n;
    let off = mask < 0 ? NaN : diff(shown, mask);
    if (off > n / 2) off -= n;
    offsets.push(off);
    delay.push(diff((f * STEP) % SPAN, shown));
    await open();
    if (opts.extra) {
      // the player also draws other things between its frames: a thumbnail of the camera, and a feed of the tracker alone
      clock += 10;
      await draw(f, 'cam', 'image');
      clock += 10;
      await draw(f, 'pm', 'mask');
      clock -= 20;
      await open();
    }
  }
  t.engine.clear();
  return { offsets, delay };
}

const SETTLE = 24;

describe('mask fit', () => {
  for (const [name, latency] of Object.entries(LATENCY)) {
    for (const extra of [false, true]) {
      it(`fits every picture: ${name}${extra ? ', with other drawings in between' : ''}`, async () => {
        const { offsets, delay } = await play(latency, { extra });
        const tail = offsets.slice(SETTLE);
        console.log(`[fit] ${name}${extra ? ' +extra' : ''}: offsets ${[...new Set(tail)].join(',')} off frames ${tail.filter((o) => o !== 0).length}/${tail.length}; delay ${[...new Set(delay.slice(SETTLE))].join(',')}`);
        expect(tail).toEqual(tail.map(() => 0));
      });
    }
  }

  it('fits with the finder inside a group', async () => {
    const { offsets, delay } = await play(LATENCY['just after the next one started'], { group: true });
    expect(offsets.slice(SETTLE)).toEqual(offsets.slice(SETTLE).map(() => 0));
    expect(delay[delay.length - 1]).toBe(2);
  });

  it('Hold picture off: the picture is never late and the mask trails', async () => {
    for (const [name, latency] of Object.entries(LATENCY)) {
      const { offsets, delay } = await play(latency, { pm: { holdPicture: false }, frames: 40 });
      const tail = offsets.slice(SETTLE);
      console.log(`[fit] off, ${name}: offsets ${[...new Set(tail)].join(',')}`);
      expect(delay.slice(SETTLE)).toEqual(tail.map(() => 0));
      expect(tail.every((o) => o >= 1)).toBe(true);
    }
  });
});
