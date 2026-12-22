/**
 * Planar Track and Match Move on the real GPU with a RAM process library: a synthetic textured surface moving over another texture by a
 * known amount per frame is tracked by the real process path, and the outline and the pinned picture are checked against where the
 * surface really is.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, connect, createGraph, setParam } from '../engine/graph';
import { withProcessResult } from '../engine/process';
import { planeFacts } from '../engine/lib/planar-plane';
import { scene } from '../engine/lib/stabilize-testkit';
import { applyH, homography, invert3, type Pt } from '../engine/lib/warp';
import planarTrack from '../engine/nodes/track/planar-track.node';
import matchMove from '../engine/nodes/transform/match-move.node';
import shapeMask from '../engine/nodes/mask/shape-mask.node';
import { harness } from '../engine/testing';
import type { GraphDoc, Host, ImageValue, MaskValue, PlaneValue, ProcessLive } from '../engine/types';
import { EvalGate } from './gate';
import { MemoryProcessLibrary, ProcessRuntime } from './processes';

const FPS = 12;
const W = 320;
const H = 180;
const FRAMES = 8;
const QUAD: Pt[] = [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]];
/** Where the surface's corners really are in frame `i`: it slides right and down, grows and leans. */
const truth = (i: number): Pt[] => QUAD.map(([x, y], k) => [x + 0.012 * i + (k === 1 ? 0.004 * i : 0), y + 0.008 * i + (k === 2 ? 0.003 * i : 0)] as Pt);

function frameRgba(i: number): Uint8ClampedArray {
  const inv = invert3(homography(QUAD, truth(i))!)!;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const u = (x + ox) / W;
        const v = (y + oy) / H;
        const [a, c] = applyH(inv, [u, v]);
        sum += a > 0.24 && a < 0.76 && c > 0.24 && c < 0.76 ? scene(a, (c * H) / W, 3) : scene(u + 5.3, (v * H) / W + 9.7, 17);
      }
      // dimmed, so that white outlines and red pictures stand out
      const g = (sum / 4) * 0.7;
      out.set([g, g, g, 255], (y * W + x) * 4);
    }
  }
  return out;
}

const src = defineNode({
  id: 'plane-src',
  title: 'plane source',
  category: 'generate',
  description: 'a textured surface moving by a known amount',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { k: { type: 'number', default: 0 } },
  render(ctx) {
    return { image: ctx.gpu.upload(frameRgba(Math.min(FRAMES - 1, ctx.time.frame)), W, H, 1) };
  },
});
const red = defineNode({
  id: 'plane-red',
  title: 'red',
  category: 'generate',
  description: 'a plain red picture',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    return { image: ctx.gpu.pass({ label: 'red', size: { width: W, height: H, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(1.0, 0.0, 0.0, 1.0); }' }) };
  },
});

async function setup() {
  const lib = new MemoryProcessLibrary();
  const host: Host = {
    assetInfo: (id) => lib.assetInfo(id),
    assetFrame: (id, s) => lib.assetFrame(id, s),
    assetBytes: (id) => lib.assetBytes(id),
    processLive: (n): ProcessLive | null => rt.live(n),
  };
  const t = await harness([src, red, planarTrack, matchMove, shapeMask], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  const rt: ProcessRuntime = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
  let g: GraphDoc = createGraph('planar');
  g = { ...g, project: { ...g.project, width: W, height: H, fps: FPS, duration: FRAMES / FPS, loop: false } };
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  const wire = (a: string, ap: string, b: string, bp: string) => (g = connect(g, t.registry, { node: a, port: ap }, { node: b, port: bp }));
  const ids = { src: add('plane-src'), red: add('plane-red'), track: add('planar-track', { corners: QUAD }), move: add('match-move') };
  wire(ids.src, 'image', ids.track, 'image');
  wire(ids.red, 'image', ids.move, 'image');
  wire(ids.track, 'plane', ids.move, 'plane');
  wire(ids.src, 'image', ids.move, 'reference');
  const at = async (graph: GraphDoc, node: string, f: number, port = 'image') => {
    const r = await t.engine.evaluate({ graph, node, port, seconds: f / FPS });
    expect([...r.errors.values()]).toEqual([]);
    return r.value;
  };
  const pixels = async (graph: GraphDoc, node: string, f: number, port = 'image') => t.pixels((await at(graph, node, f, port)) as ImageValue | MaskValue);
  const run = async (graph: GraphDoc) => withProcessResult(graph, t.registry, ids.track, await rt.run(graph, ids.track));
  return { t, rt, lib, g, ids, add, wire: (graph: GraphDoc, a: string, ap: string, b: string, bp: string) => connect(graph, t.registry, { node: a, port: ap }, { node: b, port: bp }), at, pixels, run };
}

/** Pixel position of a point of the quad in 0..1 surface coordinates, in frame `i`. */
const onSurface = (i: number, u: number, v: number): [number, number] => {
  const [x, y] = applyH(homography([[0, 0], [1, 0], [1, 1], [0, 1]], truth(i))!, [u, v]);
  return [Math.floor(x * W), Math.floor(y * H)];
};
const isRed = (p: number[]) => p[0] > 200 && p[1] < 60 && p[3] > 200;

describe('Planar Track and Match Move', () => {
  it('before tracking the plane exists only on the frame of the corners, elsewhere the picture passes through and an export is told', async () => {
    const { rt, g, ids, at, pixels } = await setup();
    expect(rt.status(g, ids.track)?.state).toBe('none');
    const first = (await at(g, ids.track, 0, 'plane')) as PlaneValue;
    expect(first.corners).toEqual(QUAD);
    expect(await at(g, ids.track, 3, 'plane')).toBeNull();
    const pinned = await pixels(g, ids.move, 0);
    expect(isRed(pinned.at(...onSurface(0, 0.5, 0.5)))).toBe(true);
    expect(pinned.at(10, 10)[3]).toBe(0);
    const through = await pixels(g, ids.move, 3);
    expect(isRed(through.at(10, 10))).toBe(true);
    expect(rt.pending(g, [ids.move]).length).toBe(1);
  });

  it('after tracking the outline and the pinned picture land on the moving surface', async () => {
    const s = await setup();
    const g = await s.run(s.g);
    expect(s.rt.status(g, s.ids.track)?.state).toBe('done');
    const meta = s.rt.status(g, s.ids.track)!.result!.meta;
    expect(planeFacts(meta)).toBe('8 frames, 0 uncertain, 0 lost');
    for (const f of [0, 4, 7]) {
      const plane = (await s.at(g, s.ids.track, f, 'plane')) as PlaneValue;
      truth(f).forEach(([x, y], k) => expect(Math.hypot((plane.corners[k][0] - x) * W, (plane.corners[k][1] - y) * H)).toBeLessThan(1));
      // outline: white on the middle of the top edge
      const out = await s.pixels(g, s.ids.track, f);
      const [ex, ey] = onSurface(f, 0.5, 0);
      expect(Math.max(out.at(ex, ey - 1)[0], out.at(ex, ey)[0], out.at(ex, ey + 1)[0])).toBeGreaterThan(230);
      const pin = await s.pixels(g, s.ids.move, f);
      for (const [u, v] of [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]]) expect(isRed(pin.at(...onSurface(f, u, v)))).toBe(true);
      for (const [u, v] of [[-0.05, -0.05], [1.05, 1.05], [0.5, -0.06], [-0.05, 0.5]]) expect(pin.at(...onSurface(f, u, v))[3]).toBe(0);
    }
  }, 60000);

  it('a mask moves as drawn, Flatten shows the surface face-on and motion blur softens the edge', async () => {
    const s = await setup();
    let g = s.g;
    const r = addNode(g, s.t.registry, 'shape-mask', { x: 0, y: 0 }, { center: [0.5, 0.5], size: [0.2, 0.2] });
    g = r.graph;
    g = s.wire(g, r.node.id, 'mask', s.ids.move, 'mask');
    g = await s.run(g);
    for (const f of [0, 7]) {
      const m = await s.pixels(g, s.ids.move, f, 'mask');
      // the mask covers the middle of the reference surface (0.5 of the picture = the middle of the quad)
      expect(m.at(...onSurface(f, 0.5, 0.5))[0]).toBeGreaterThan(240);
      expect(m.at(...onSurface(f, 0.05, 0.05))[0]).toBeLessThan(10);
    }
    const flat = setParam(s.wire(g, s.ids.src, 'image', s.ids.move, 'image'), s.ids.move, 'mode', 'flatten');
    const a = await s.pixels(flat, s.ids.move, 0);
    const b = await s.pixels(flat, s.ids.move, 7);
    let diff = 0;
    let n = 0;
    for (let y = 10; y < H - 10; y += 3) for (let x = 10; x < W - 10; x += 3, n++) diff += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]);
    expect(diff / n).toBeLessThan(10);

    const soft = async (graph: GraphDoc) => {
      const p = await s.pixels(graph, s.ids.move, 3);
      let part = 0;
      for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 20 && p.data[i] < 235) part++;
      return part;
    };
    const sharp = await soft(g);
    const blurred = await soft(setParam(setParam(g, s.ids.move, 'motionBlur', true), s.ids.move, 'shutter', 1));
    expect(blurred).toBeGreaterThan(sharp * 2);
  }, 60000);

  it('the Ignore mask is read by the job; a stale track is still used; a lost one passes the picture through', async () => {
    const s = await setup();
    const r = addNode(s.g, s.t.registry, 'shape-mask', { x: 0, y: 0 }, { center: [0.5, 0.5], size: [0.1, 0.15] });
    let g = s.wire(r.graph, r.node.id, 'mask', s.ids.track, 'ignore');
    g = await s.run(g);
    const plane = (await s.at(g, s.ids.track, 7, 'plane')) as PlaneValue;
    truth(7).forEach(([x, y], k) => expect(Math.hypot((plane.corners[k][0] - x) * W, (plane.corners[k][1] - y) * H)).toBeLessThan(1.5));
    const changed = setParam(g, s.ids.track, 'refFrame', 2);
    expect(s.rt.status(changed, s.ids.track)?.state).toBe('stale');
    const old = (await s.at(changed, s.ids.track, 7, 'plane')) as PlaneValue;
    expect(old.corners).toEqual(plane.corners);

    for (const id of [...s.lib.assets.keys()]) await s.lib.remove(id);
    s.t.engine.clear();
    expect(s.rt.status(g, s.ids.track)?.state).toBe('missing');
    expect(await s.at(g, s.ids.track, 5, 'plane')).toBeNull();
    expect(isRed((await s.pixels(g, s.ids.move, 5)).at(10, 10))).toBe(true);
    // a mask that covers the whole surface leaves nothing to hold on to: the job says so in words
    await expect(s.run(setParam(g, r.node.id, 'size', [1, 1]))).rejects.toThrow(/too little|no detail/);
  }, 60000);
});
