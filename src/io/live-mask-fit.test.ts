/**
 * Mask fit with the real `LiveSources`: a fake camera with its own clock (none, one or two new pictures between renders), Camera In ->
 * Person Mask, and the offset between picture and mask on every render. Mirror off hands the source's own texture to the engine.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineNode } from '../engine/define';
import { liveDebug } from '../engine/lib/live-debug';
import { setLiveDetectClock } from '../engine/lib/live-detect';
import { setPersonMaskService } from '../engine/lib/person-mask-bridge';
import personMask from '../engine/nodes/mask/person-mask.node';
import { harness, testGpu } from '../engine/testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type Host, type ImageValue, type NodeInstance } from '../engine/types';
import { installCameras, removeCameras } from './fake-cameras';
import { LiveSources } from './live';
import { resetCatalogueCache } from './camera-catalogue';

const W = 96, H = 8, STEP = 4, BAR = 8, SPAN = W - BAR;
const video = { n: 0, cb: null as null | (() => void) };
vi.mock('./upload', () => ({
  uploadExternal: vi.fn(async (d: GPUDevice, _el: unknown, tex: GPUTexture) => {
    const x0 = (video.n * STEP) % SPAN;
    const data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = x >= x0 && x < x0 + BAR ? 255 : 0; data.set([v, v, v, 255], (y * W + x) * 4); }
    d.queue.writeTexture({ texture: tex }, data, { bytesPerRow: W * 4 }, [W, H]);
  }),
}));
const advance = () => { video.n++; const c = video.cb; video.cb = null; c?.(); };

const join = defineNode({
  id: 'fit-join', title: 'join', category: 'composite', description: 'j',
  inputs: { a: { type: 'image', required: true }, b: { type: 'mask', required: true } },
  outputs: { image: { type: 'image' } }, params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ label: 'fit-join', size: ctx.in.a, textures: { ta: ctx.in.a, tb: ctx.in.b }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(ta, smpNearest, uv, 0.0).r, textureSampleLevel(tb, smpNearest, uv, 0.0).r, 0.0, 1.0); }' }) }),
});
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, out: string, port: string): Edge => ({ id: `${from}-${to}-${port}`, from: { node: from, port: out }, to: { node: to, port } });
const graph = (mirror: boolean, hold = true): GraphDoc => ({
  schema: 'rsmps/graph', version: 2, name: 'fit', project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 30, duration: 1000, loop: false },
  nodes: [node('cam', 'camera-in', { mirror, liveTick: '' }), node('pm', 'person-mask', { edges: 0, softness: 0, holdPicture: hold }), node('out', 'fit-join')],
  edges: [edge('cam', 'pm', 'image', 'image'), edge('cam', 'out', 'image', 'a'), edge('pm', 'out', 'mask', 'b')],
});
afterEach(() => { setLiveDetectClock(null); setPersonMaskService(null); removeCameras(); });
const tick = () => new Promise((r) => setTimeout(r, 0));

async function play(mirror: boolean, o: { latency?: number; mid?: boolean; frames?: number } = {}) {
  resetCatalogueCache();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  installCameras('free');
  video.n = 0; video.cb = null;
  let clock = 0, render = 0, jobs = 0;
  let gates: { due: number; open: () => void }[] = [];
  setLiveDetectClock(() => clock);
  setPersonMaskService({ open: async () => ({ provider: 'fake', segment: (rgba: Uint8ClampedArray, width: number, height: number) => {
    const data = new Float32Array(width * height);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4] > 127 ? 1 : 0;
    const result = { data, width, height };
    if (jobs === 0) return jobs++, Promise.resolve(result);
    jobs++;
    return new Promise<typeof result>((resolve) => gates.push({ due: render + (o.latency ?? 1), open: () => resolve(result) }));
  } }) } as never);
  const gpu = await testGpu();
  const live = new LiveSources(gpu);
  let now = 0;
  const host: Host = {
    assetInfo: () => null, assetFrame: async () => null,
    liveFrame: async (src: any, maxSide: number, at?: number) => {
      const f = await live.frame(src, maxSide, at === undefined ? undefined : { at, held: Math.abs(at - now) > 1e-6 });
      const e = [...(live as any).entries.values()][0];
      if (e && !e.el.__rvfc) {
        const el = e.el;
        el.__rvfc = true;
        Object.defineProperty(el, 'currentTime', { get: () => video.n, set: () => undefined });
        Object.defineProperty(el, 'videoWidth', { get: () => W });
        Object.defineProperty(el, 'videoHeight', { get: () => H });
        el.requestVideoFrameCallback = (cb: () => void) => ((video.cb = cb), 1);
        (live as any).watchFrames(e, el);
        e.fresh = true;
        return live.frame(src, maxSide);
      }
      return f;
    },
  } as never;
  const t = await harness([join], host);
  const g = graph(mirror);
  const open = async () => {
    await t.gpu.device.queue.onSubmittedWorkDone();
    for (let i = 0; i < 4; i++) await tick();
    for (const x of gates.filter((x) => x.due <= render)) x.open();
    gates = gates.filter((x) => x.due > render);
    for (let i = 0; i < 4; i++) await tick();
  };
  let stamp = 0;
  const left = (px: any, ch: number) => { for (let x = 0; x < W; x++) if (px.at(x, 4)[ch] > 127) return x; return -1; };
  const offsets: number[] = [];
  const frames = o.frames ?? 200;
  for (let f = 0; f < frames; f++) {
    render = f; clock += 33; now = f / 30;
    // the camera has its own clock: 0, 1 or 2 new pictures between renders
    for (let k = [1, 1, 0, 2, 1, 1, 0, 1, 2, 1][(f * 7 + 3) % 10]; k > 0; k--) advance();
    const stamped = { ...g, nodes: g.nodes.map((n) => (n.id === 'cam' ? { ...n, params: { ...n.params, liveTick: String(++stamp) } } : n)) };
    const p = t.engine.evaluate({ graph: stamped, node: 'out', port: 'image', seconds: now });
    if (o.mid && f % 3 === 0) { await tick(); advance(); }
    const r = await p;
    expect([...r.errors]).toEqual([]);
    const px = await t.pixels(r.value as ImageValue);
    let shown = left(px, 0), mask = left(px, 1);
    if (mirror) { shown = shown < 0 ? -1 : W - BAR - shown; mask = mask < 0 ? -1 : W - BAR - mask; }
    offsets.push(mask < 0 ? NaN : ((((shown - mask) / STEP) % (SPAN / STEP)) + SPAN / STEP) % (SPAN / STEP));
    await open();
  }
  t.engine.clear();
  live.closeAll();
  const tail = offsets.slice(30);
  const hist: Record<string, number> = {};
  for (const x of tail) hist[String(x)] = (hist[String(x)] ?? 0) + 1;
  return { fit: tail.filter((x) => x === 0).length / tail.length, hist };
}

describe('mask fit with the real live sources', () => {
  for (const mid of [false, true]) {
    for (const mirror of [true, false]) {
      it(`fits every picture: Mirror ${mirror ? 'on' : 'off'}${mid ? ', a new camera picture in the middle of a render' : ''}`, async () => {
        const r = await play(mirror, { mid, frames: 80 });
        expect(r.hist).toEqual({ '0': 50 });
      }, 120000);
    }
  }

  it('counts for a measurement, and can make Camera In copy its picture with Mirror off', async () => {
    liveDebug.copy = true;
    const before = { ...liveDebug };
    const r = await play(false, { frames: 60 });
    expect(r.hist).toEqual({ '0': 30 });
    expect(liveDebug.uploads).toBeGreaterThan(before.uploads);
    expect(liveDebug.fits).toBeGreaterThan(before.fits);
    // the source's texture is copied, so nobody else holds it
    expect(liveDebug.movedFromHeld).toBe(before.movedFromHeld);
    liveDebug.copy = false;
  }, 120000);
});
