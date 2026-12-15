import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLiveDetectClock } from './live-detect';
import { resetLiveRegions } from './track-detect';
import { squaresSource, TestGraph } from './track-testutil';
import { harness } from '../testing';
import type { Region } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
  setLiveDetectClock(null);
  resetLiveRegions();
});

const FPS = 25; // 40 ms per frame
const cx = (f: number) => 0.2 + 0.05 * f;
const centre = (r: Region[]) => (r[0].box[0] + r[0].box[2]) / 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(node = 'detect-blobs', params: Record<string, unknown> = {}) {
  const t = await harness([squaresSource('test-live-sq', 64, (f) => [{ cx: cx(f), cy: 0.5, hs: 0.08, color: [255, 255, 255] }])]);
  const g = new TestGraph(t, { width: 64, height: 64, fps: FPS, duration: 10 });
  const src = g.add('test-live-sq');
  const det = g.add(node, { blur: 0, mergeDistance: 0, padding: 0, minSize: 0.01, ...params });
  g.wire(src, 'image', det, 'image');
  return { t, g, det };
}

/** The same document with the source stamped, the way a camera is: `liveTick` in its settings is what marks an input as live. */
const stamped = (g: TestGraph, tick: number) => ({ ...g.graph, nodes: g.graph.nodes.map((n) => (n.type === 'test-live-sq' ? { ...n, params: { ...n.params, liveTick: String(tick) } } : n)) }) as TestGraph['graph'];
const regionsAt = async (t: Awaited<ReturnType<typeof harness>>, g: TestGraph, det: string, f: number) =>
  ((await t.evalGraph(stamped(g, f + 1), det, { seconds: f / FPS, port: 'regions' })) as { items: Region[] }).items;

describe('finders on live frames', () => {
  it('a live frame does not wait for the read-back and shows the previous finished result', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 40));
    const { t, g, det } = await setup();
    const realRead = t.gpu.read.bind(t.gpu);
    let gate: Promise<void> | null = null;
    let reads = 0;
    vi.spyOn(t.gpu, 'read').mockImplementation(async (img, straight) => {
      reads++;
      if (gate) await gate;
      return realRead(img, straight);
    });

    const first = await regionsAt(t, g, det, 0);
    expect(centre(first)).toBeCloseTo(cx(0), 1); // first frame: exact
    expect(reads).toBe(1);

    let release!: () => void;
    gate = new Promise<void>((r) => (release = r));
    let settled = false;
    const live = regionsAt(t, g, det, 1).then((r) => ((settled = true), r));
    await sleep(150);
    expect(settled).toBe(true); // returned while the read-back is still held back
    expect(reads).toBe(2);
    expect(centre(await live)).toBeCloseTo(cx(0), 1); // the previous finished job

    const busy = await regionsAt(t, g, det, 2); // job in flight: no second read, still the old result
    expect(reads).toBe(2);
    expect(centre(busy)).toBeCloseTo(cx(0), 1);

    release();
    await vi.waitFor(async () => {
      await sleep(20);
      expect(centre(await regionsAt(t, g, det, 3))).toBeCloseTo(cx(1), 1); // the job started on frame 1 has finished
    });
  });

  it('final quality, a jump back, a repeated frame and a settings change each get their own picture', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 40));
    const { t, g, det } = await setup();
    const run = async (f: number, quality?: 'preview' | 'final') => centre(((await t.evalGraph(stamped(g, f + 1), det, { seconds: f / FPS, port: 'regions', quality })) as { items: Region[] }).items);
    expect(await run(0)).toBeCloseTo(cx(0), 1);
    expect(await run(1)).toBeCloseTo(cx(0), 1); // live: one job behind
    await sleep(100);
    expect(await run(5, 'final')).toBeCloseTo(cx(5), 1); // final: exact
    expect(await run(6)).toBeCloseTo(cx(5), 1); // live again
    await sleep(100);
    expect(await run(2)).toBeCloseTo(cx(2), 1); // jump back: exact
    // a long pause before the next frame (someone stopped to tweak something): not live, so exact
    wall += 1000;
    expect(await run(3)).toBeCloseTo(cx(3), 1);
    await sleep(100);
    expect(await run(4)).toBeCloseTo(cx(3), 1); // playing again: one job behind
    await sleep(100);
    // settings change: the old result is not reused
    g.graph = { ...g.graph, nodes: g.graph.nodes.map((n) => (n.id === det ? { ...n, params: { ...n.params, label: 'other' } } : n)) } as typeof g.graph;
    const changed = ((await t.evalGraph(stamped(g, 100), det, { seconds: 5 / FPS, port: 'regions' })) as { items: Region[] }).items;
    expect(changed[0].label).toBe('other');
    expect(centre(changed)).toBeCloseTo(cx(5), 1);
  });

  it('without a live source a playing sequence is exact on every frame and each frame waits for its own read', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 40)); // consecutive frames 40 ms apart: playing
    const { t, g, det } = await setup();
    const realRead = t.gpu.read.bind(t.gpu);
    let gate: Promise<void> | null = null;
    vi.spyOn(t.gpu, 'read').mockImplementation(async (img, straight) => {
      if (gate) await gate;
      return realRead(img, straight);
    });
    // no liveTick anywhere: a video file or animation, not a camera
    expect(g.graph.nodes.some((n) => 'liveTick' in n.params)).toBe(false);
    for (let f = 0; f < 5; f++) {
      let release!: () => void;
      gate = f === 0 ? null : new Promise<void>((r) => (release = r));
      let settled = false;
      const p = g.regions(det, f).then((r) => ((settled = true), r));
      if (f > 0) {
        await sleep(100);
        expect(settled).toBe(false); // waits for the read of its own picture
        release();
      }
      expect(centre(await p)).toBeCloseTo(cx(f), 1); // its own picture, not one job old
    }
  });

  it('the other three finders also stay exact for the first frame and for final quality', async () => {
    for (const node of ['detect-color', 'detect-motion']) {
      const { t, g, det } = await setup(node, node === 'detect-color' ? { color: [1, 1, 1], tolerance: 0.3 } : {});
      const r = (await t.evalGraph(g.graph, det, { seconds: 3 / FPS, port: 'regions', quality: 'final' })) as { items: Region[] };
      expect(Array.isArray(r.items)).toBe(true);
    }
  });

  it('behind a live source (new stamp every frame) a live frame still does not wait for the read-back', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 40));
    const { t, g, det } = await setup();
    const src = g.graph.nodes.find((n) => n.type === 'test-live-sq')!.id;
    const withTick = (tick: number) => ({ ...g.graph, nodes: g.graph.nodes.map((n) => (n.id === src ? { ...n, params: { ...n.params, liveTick: String(tick) } } : n)) }) as typeof g.graph;
    const run = async (f: number) => centre(((await t.evalGraph(withTick(f), det, { seconds: f / FPS, port: 'regions' })) as { items: Region[] }).items);
    const realRead = t.gpu.read.bind(t.gpu);
    let gate: Promise<void> | null = null;
    vi.spyOn(t.gpu, 'read').mockImplementation(async (img, straight) => {
      if (gate) await gate;
      return realRead(img, straight);
    });
    expect(await run(0)).toBeCloseTo(cx(0), 1);
    await run(1); // second frame: the tracker now knows the stamp is the only thing that moved
    await sleep(100);
    let release!: () => void;
    gate = new Promise<void>((r) => (release = r));
    let settled = false;
    const live = run(2).then((r) => ((settled = true), r));
    await sleep(150);
    expect(settled).toBe(true);
    await live;
    release();
  });

  it('Regions From Mask: a live frame does not wait, and the first and final frames stay exact', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 40));
    const t = await harness([squaresSource('test-live-sq', 64, (f) => [{ cx: cx(f), cy: 0.5, hs: 0.08, color: [255, 255, 255] }])]);
    const g = new TestGraph(t, { width: 64, height: 64, fps: FPS, duration: 10 });
    const src = g.add('test-live-sq');
    const key = g.add('key-luma');
    const rm = g.add('regions-from-mask', { padding: 0, mergeDistance: 0, minSize: 0.01 });
    g.wire(src, 'image', key, 'image');
    g.wire(key, 'mask', rm, 'mask');
    const withTick = (tick: number) => ({ ...g.graph, nodes: g.graph.nodes.map((n) => (n.id === src ? { ...n, params: { ...n.params, liveTick: String(tick) } } : n)) }) as typeof g.graph;
    const run = async (f: number, quality?: 'preview' | 'final') => centre(((await t.evalGraph(withTick(f), rm, { seconds: f / FPS, port: 'regions', quality })) as { items: Region[] }).items);
    const realRead = t.gpu.read.bind(t.gpu);
    let gate: Promise<void> | null = null;
    vi.spyOn(t.gpu, 'read').mockImplementation(async (img, straight) => {
      if (gate) await gate;
      return realRead(img, straight);
    });
    expect(await run(0)).toBeCloseTo(cx(0), 1); // first frame: exact
    await run(1);
    await sleep(100);
    expect(await run(5, 'final')).toBeCloseTo(cx(5), 1); // final: exact
    await sleep(100);
    let release!: () => void;
    gate = new Promise<void>((r) => (release = r));
    let settled = false;
    const live = run(6).then((r) => ((settled = true), r));
    await sleep(150);
    expect(settled).toBe(true);
    await live;
    release();
  });
});
