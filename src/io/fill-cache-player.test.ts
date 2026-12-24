/**
 * Fill cache through the real Player (lavapipe GPU): the missing frames are drawn in the background without moving the playhead,
 * a full cache plays from the cache at the finest playback size (even after the quality control lowered it), a small memory limit
 * stops the filling for good, and waitForSpareTime resolves when the player is idle.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineNode, Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { addNode, connect, createGraph } from '../engine/graph';
import { EvalGate } from './gate';
import { PlayerImpl } from './player';
import { rainOnPicture } from '../engine/lib/rain-setup';
import { TEMPLATES, templateGraph } from './templates';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * After a pause or a seek the player draws the frame once in full, which takes the place of the playback-size one in the cache, and
 * then the fill loop draws that one again: work that ends by itself, but on a slow
 * machine there can be a long silence before the last of it. So quiet alone is not enough: the player must also have nothing left to do.
 * Resolves true once both held for 700 ms, false if they never do.
 */
async function settled(player: PlayerImpl, count: () => number, max = 60_000): Promise<boolean> {
  const p = player as unknown as { running: boolean; kickQueued: boolean; dirty: boolean; capturing: boolean; pendingCaptures: unknown[]; fillBusy: boolean; fillPlanNow(): { plan: { kind: string } } };
  const idle = () => !p.running && !p.kickQueued && !p.dirty && !p.capturing && p.pendingCaptures.length === 0 && !p.fillBusy && p.fillPlanNow().plan.kind !== 'next';
  const start = performance.now();
  for (let last = count(), since = start; performance.now() - start < max; ) {
    await sleep(50);
    if (count() !== last || !idle()) [last, since] = [count(), performance.now()];
    else if (performance.now() - since > 700) return true;
  }
  return false;
}
const g = globalThis as unknown as Record<string, unknown>;
const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };
beforeAll(() => {
  g.requestAnimationFrame = (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 4) as unknown as number;
  g.cancelAnimationFrame = (h: number) => clearTimeout(h as never);
});
afterAll(() => {
  g.requestAnimationFrame = saved.raf;
  g.cancelAnimationFrame = saved.caf;
});

const FRAMES = Number(process.env.FF ?? 12);

async function setup(kind: 'noise' | 'still' | 'points' | 'rain' | 'torus' | 'feedback' | 'sand' = 'noise') {
  const gpu = await testGpu();
  const registry = new Registry();
  registerBuiltins(registry);
  const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
  const engine = new Engine(gpu, registry, host);
  const gate = new EvalGate(engine);
  let evaluations = 0;
  const evaluate = gate.evaluateHeld.bind(gate);
  gate.evaluateHeld = (req) => {
    evaluations++;
    return evaluate(req);
  };
  const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
  const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
  const library = { version: 1, playing: false, assetAudio: async () => null };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  const a =
    kind === 'points'
      ? addNode(createGraph('fill'), registry, 'simulate-points', { x: 0, y: 0 }, { born: 'start', amount: 100, maxPoints: 500, life: 50, speed: 3, size: 0.05 })
      : addNode(createGraph('fill'), registry, 'noise', { x: 0, y: 0 }, { evolution: kind === 'still' ? 0 : 1 }); // moving, except 'still': a still picture is not filled
  const b = addNode(a.graph, registry, kind === 'points' ? 'draw-points' : 'image-out', { x: 0, y: 0 }, {});
  let graph = connect(b.graph, registry, { node: a.node.id, port: kind === 'points' ? 'points' : 'image' }, { node: b.node.id, port: kind === 'points' ? 'points' : 'image' });
  let out = b.node.id;
  if (kind === 'torus') {
    let gg = createGraph('torus');
    const ids: Record<string, string> = {};
    const mk = (k: string, type: string, params: Record<string, unknown>) => {
      const r = addNode(gg, registry, type, { x: 0, y: 0 }, params as never);
      gg = r.graph;
      ids[k] = r.node.id;
    };
    mk('cube', 'object-3d', { shape: 'cube', objectScale: 0.6 });
    mk('torus', 'object-3d', { shape: 'torus', objectScale: 0.8 });
    mk('cubePts', 'to-points', { from: 'model', count: 4000 });
    mk('torusPts', 'to-points', { from: 'model', count: 4000 });
    mk('pull', 'keyframes', { curve: { keys: [{ t: 0, v: 0, interp: 'smooth' }, { t: 0.35, v: 1, interp: 'hold' }, { t: 1, v: 0, interp: 'smooth' }] } });
    mk('sim', 'simulate-points', { born: 'start', amount: 4000, maxPoints: 4000, speed: 0, randomSpeed: 0, swirl: 0, life: 100, floorOn: false, size: 0.03 });
    mk('draw', 'draw-points', { look: 'round', size: 0.7 });
    for (const w of ['cube.model>cubePts.model', 'torus.model>torusPts.model', 'cubePts.points>sim.points', 'torusPts.points>sim.shape', 'pull.value>sim.shapePull', 'sim.points>draw.points']) {
      const [a, b] = w.split('>');
      const [an, ap] = a.split('.');
      const [bn, bp] = b.split('.');
      gg = connect(gg, registry, { node: ids[an], port: ap }, { node: ids[bn], port: bp });
    }
    graph = gg;
    out = ids.draw;
  }
  if (kind === 'feedback') {
    // Noise -> Feedback -> Reaction Diffusion -> output: nodes that carry the last frame's picture into the next.
    const fb = addNode(graph, registry, 'feedback', { x: 0, y: 0 }, { memory: 6 });
    const rd = addNode(fb.graph, registry, 'reaction-diffusion', { x: 0, y: 0 }, {});
    const o = addNode(rd.graph, registry, 'image-out', { x: 0, y: 0 }, {});
    let gg = connect(o.graph, registry, { node: a.node.id, port: 'image' }, { node: fb.node.id, port: 'image' });
    gg = connect(gg, registry, { node: fb.node.id, port: 'image' }, { node: rd.node.id, port: 'image' });
    gg = connect(gg, registry, { node: rd.node.id, port: 'image' }, { node: o.node.id, port: 'image' });
    graph = gg;
    out = o.node.id;
  }
  if (kind === 'sand') {
    // the "Sand and water" template (liquid + sand simulation, Liquid Surface, Draw Points), with fewer points so a software GPU copes
    graph = templateGraph(TEMPLATES.find((t) => t.id === 'sand-and-water')!);
    graph = { ...graph, nodes: graph.nodes.map((n) => (n.type === 'to-points' ? { ...n, params: { ...n.params, count: 300 } } : n)) };
    out = 'out';
  }
  if (kind === 'rain') {
    const t = addNode(createGraph('rain'), registry, 'text', { x: 0, y: 0 }, {});
    const r = rainOnPicture(t.graph, registry, t.node.id);
    graph = r.graph;
    out = r.stackId;
  }
  graph.project = { ...graph.project, width: Number(process.env.FW ?? 320), height: Number(process.env.FH ?? 180), fps: 24, duration: Number(process.env.FF ?? 12) / 24, loop: true };
  player.setViewerTarget({ cssWidth: Number(process.env.FW ?? 320) / 2, cssHeight: Number(process.env.FH ?? 180) / 2, dpr: 1 }); // the screen shows half size: the playback ceiling is 0.5
  player.setView({ graph, node: out, item: 0, itemCount: 1 });
  await sleep(400);
  return { player, evaluations: () => evaluations, errors: () => player.getState().errors };
}

async function until(fn: () => boolean, ms = 30_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(50);
  }
  return fn();
}

describe('Fill cache (real Player)', () => {
  it('fills the cube-torus try', async () => {
    const { player } = await setup('torus');
    player.setFillCache(true);
    await sleep(4000);
    expect(await until(() => player.getState().fillCache.state === 'done', 40_000)).toBe(true);
    player.dispose();
  }, 90_000);

  it('fills the cube-torus try while playing', async () => {
    const { player } = await setup('torus');
    player.play();
    player.setFillCache(true);
    await sleep(6000);
    player.pause();
    expect(player.getState().fillCache.cached).toBeGreaterThan(0);
    player.dispose();
  }, 90_000);

  it('fills the cube-torus try after playing and pausing mid-way', async () => {
    const { player } = await setup('torus');
    player.seek(7 / 24);
    await sleep(300);
    player.play();
    await sleep(1200);
    player.pause();
    await sleep(300);
    player.setFillCache(true);
    await sleep(5000);
    expect(player.getState().fillCache.state).toBe('done');
    player.dispose();
  }, 90_000);

  it('fills the Rain onto this picture setup', async () => {
    const { player } = await setup('rain');
    player.setFillCache(true);
    await sleep(3000);
    expect(await until(() => player.getState().fillCache.state === 'done', 20_000)).toBe(true);
    player.dispose();
  }, 60_000);

  it('fills a Simulate Points -> Draw Points graph', async () => {
    const { player } = await setup('points');
    player.setFillCache(true);
    await sleep(3000);
    const fc = player.getState().fillCache;
    expect(await until(() => player.getState().fillCache.state === 'done', 20_000)).toBe(true);
    expect(player.getState().cachedFrames.size).toBe(FRAMES);
    player.dispose();
  }, 60_000);

  it('a still picture is not filled: one picture, nothing to cache', async () => {
    const { player, evaluations } = await setup('still');
    await sleep(400);
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    const before = evaluations();
    await sleep(1200);
    const s = player.getState();
    expect(s.fillCache.still).toBe(true);
    expect(s.cachedFrames.size).toBe(FRAMES); // the bar is full: every frame is the same picture
    expect(s.fillCache.cached).toBe(FRAMES);
    expect(evaluations() - before).toBe(0); // nothing keeps rendering
    await sleep(1500);
    const s2 = player.getState();
    expect(s2.fillCache.state).toBe('done');
    expect(s2.fillCache.still).toBe(true);
    expect(s2.cachedFrames.size).toBe(FRAMES);
    // the picture starts moving: the verdict clears and filling works as before
    const g = (player as unknown as { view: { graph: import('../engine/types').GraphDoc; node: string } }).view;
    const noise = g.graph.nodes.find((n) => n.type === 'noise')!;
    player.setView({ graph: { ...g.graph, nodes: g.graph.nodes.map((n) => (n.id === noise.id ? { ...n, params: { ...n.params, evolution: 1 } } : n)) }, node: g.node, item: 0, itemCount: 1 });
    expect(await until(() => player.getState().fillCache.state === 'done' && !player.getState().fillCache.still)).toBe(true);
    expect(player.getState().fillCache.cached).toBe(FRAMES);
    player.dispose();
  });

  it('fills every frame without moving the playhead, then plays from the cache at the finest size', async () => {
    const { player, evaluations } = await setup();
    player.seek(5 / 24);
    await sleep(400);
    const shownBefore = player.getState().renderedSize;
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    const s = player.getState();
    expect(s.fillCache.cached).toBe(FRAMES);
    expect(s.cachedFrames.size).toBe(FRAMES);
    expect(s.frame).toBe(5); // the playhead stayed
    expect(s.renderedSize).toEqual(shownBefore); // and so did the picture on show
    const inner = player as unknown as { cache: { has(f: number, p: number): boolean }; ctl: { forceLower(): void; proxy: number; ceiling: number } };
    expect(inner.ctl.ceiling).toBe(0.5);
    for (let f = 0; f < FRAMES; f++) expect(inner.cache.has(f, 0.5)).toBe(true);

    // the quality control had lowered the size (slow card): cached frames at the finest size are still what plays
    inner.ctl.forceLower();
    expect(inner.ctl.proxy).toBeLessThan(0.5);
    player.seek(0);
    await sleep(300);
    player.play();
    await sleep(200);
    const evalsBefore = evaluations();
    await sleep(1500); // more than a whole pass of the 12 frames
    const mid = player.getState();
    expect(mid.playing).toBe(true);
    expect(mid.proxy).toBeCloseTo(0.5, 5);
    expect(evaluations() - evalsBefore).toBe(0); // every frame came from the cache
    player.pause();
    expect(player.cacheStats.restored).toBeGreaterThan(FRAMES);
    player.dispose();
  }, 60_000);

  it('stops for good when the memory limit is reached, and says how many frames fit', async () => {
    const { player, evaluations } = await setup();
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    const perFrame = (player as unknown as { cacheBytes: number }).cacheBytes / FRAMES;
    player.dropFrameCache();
    player.setCacheBudget(Math.round(perFrame * 5.5));
    expect(await until(() => player.getState().fillCache.state === 'full')).toBe(true);
    await sleep(500);
    const fit = player.getState().fillCache.cached;
    expect(fit).toBeGreaterThanOrEqual(3);
    expect(fit).toBeLessThan(FRAMES);
    // no loop of evicting and filling: nothing more is drawn
    const n = evaluations();
    await sleep(1200);
    expect(evaluations()).toBe(n);
    expect(player.getState().fillCache.cached).toBe(fit);
    player.dispose();
  }, 60_000);

  it('waitForSpareTime resolves when idle and rejects when aborted', async () => {
    const { player } = await setup();
    await player.waitForSpareTime(10);
    const ac = new AbortController();
    const busy = player as unknown as { holds: number };
    busy.holds = 1; // an export holds the player: never spare
    const p = player.waitForSpareTime(10, ac.signal);
    setTimeout(() => ac.abort(), 100);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    busy.holds = 0;
    player.dispose();
  }, 30_000);
});

describe('Fill cache with stateful nodes and playback size', () => {
  it('fills a Feedback + Reaction Diffusion chain and says what it is doing', async () => {
    const { player } = await setup('feedback');
    player.setFillCache(true);
    const first = player.getState().fillCache;
    expect(first.state).toBe('filling');
    expect(await until(() => player.getState().fillCache.state === 'done', 40_000)).toBe(true);
    expect(player.getState().cachedFrames.size).toBe(FRAMES);
    player.dispose();
  }, 60_000);

  it('plays the cached finest-size frames even after Fill cache is switched off and the quality was lowered', async () => {
    const { player, evaluations } = await setup();
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    player.setFillCache(false);
    const inner = player as unknown as { ctl: { forceLower(): void; proxy: number } };
    inner.ctl.forceLower();
    player.seek(0);
    await sleep(300);
    player.play();
    await sleep(200);
    const before = evaluations();
    await sleep(1500);
    expect(evaluations() - before).toBe(0);
    expect(player.getState().proxy).toBeCloseTo(0.5, 5);
    player.pause();
    player.dispose();
  }, 60_000);
});

describe('Fill cache speed (paused)', () => {
  it('fills a simple graph back to back and reports frames per second', async () => {
    process.env.FF = '48';
    const prev = { w: process.env.FW, h: process.env.FH };
    process.env.FW = '1080';
    process.env.FH = '1920';
    const { player } = await setup('noise');
    const t0 = performance.now();
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done', 60_000)).toBe(true);
    const secs = (performance.now() - t0) / 1000;
    require('node:fs').appendFileSync('/tmp/fillspeed.log', `48 frames in ${secs.toFixed(2)} s = ${(48 / secs).toFixed(1)} fps\n`);
    player.dispose();
    delete process.env.FF;
    if (prev.w === undefined) delete process.env.FW; else process.env.FW = prev.w;
    if (prev.h === undefined) delete process.env.FH; else process.env.FH = prev.h;
  }, 90_000);

  it('Sand and water: once filled it plays from the stored frames (no simulation), and paused it does nothing at all', async () => {
    const prev = { f: process.env.FF, w: process.env.FW, h: process.env.FH };
    process.env.FF = '6';
    process.env.FW = '160';
    process.env.FH = '90';
    try {
      const { player, evaluations } = await setup('sand');
      const gpu = (player as unknown as { gpu: { device: GPUDevice } }).gpu;
      let submits = 0;
      const realSubmit = gpu.device.queue.submit.bind(gpu.device.queue);
      gpu.device.queue.submit = (b) => {
        submits++;
        return realSubmit(b);
      };
      player.setFillCache(true);
      expect(await until(() => player.getState().fillCache.state === 'done', 120_000)).toBe(true);
      expect(player.getState().fillCache.cached).toBe(6);
      // paused with every frame cached: no evaluation, no card work (the fill loop and the player are quiet)
      expect(await settled(player, () => evaluations() + submits)).toBe(true);
      const e0 = evaluations();
      const s0 = submits;
      await sleep(2000);
      expect(evaluations() - e0).toBe(0);
      expect(submits - s0).toBe(0);
      // playing round the loop twice: every frame comes from the cache
      player.seek(0);
      expect(await settled(player, () => evaluations() + submits)).toBe(true);
      player.play();
      await sleep(300);
      const e1 = evaluations();
      await sleep(1000); // 24 fps: more than a whole pass of 6 frames
      expect(player.getState().playing).toBe(true);
      expect(evaluations() - e1).toBe(0);
      player.pause();
      expect(await settled(player, () => evaluations() + submits)).toBe(true);
      const e2 = evaluations();
      const s2 = submits;
      await sleep(1500);
      expect(evaluations() - e2).toBe(0);
      expect(submits - s2).toBe(0);
      gpu.device.queue.submit = realSubmit;
      player.dispose();
    } finally {
      for (const [k, v] of [['FF', prev.f], ['FW', prev.w], ['FH', prev.h]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 240_000);
});

describe('Fill cache with a picture that sharpens over several asks (provisional)', () => {
  it('a node that is provisional three times and then final is stored once, after the fourth ask', async () => {
    const gpu = await testGpu();
    const registry = new Registry();
    registerBuiltins(registry);
    const asks = new Map<number, number>();
    let notesSeen = 0;
    registry.register(
      defineNode({
        id: 'sharpens-test',
        title: 'Sharpens (test)',
        category: 'filter',
        description: 'Test node: frame 5 is provisional three times, then final.',
        inputs: { image: { type: 'image', required: true } },
        outputs: { image: { type: 'image' } },
        params: {},
        render(ctx) {
          const n = (asks.get(ctx.time.frame) ?? 0) + 1;
          asks.set(ctx.time.frame, n);
          if (ctx.time.frame === 5) {
            if (n <= 3) ctx.provisional(`Sharpening ${n} of 4`);
            else ctx.note('Done');
            notesSeen++;
          }
          return { image: ctx.in.image! };
        },
      }),
    );
    const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
    const engine = new Engine(gpu, registry, host);
    const gate = new EvalGate(engine);
    const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
    const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
    const library = { version: 1, playing: false, assetAudio: async () => null };
    const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined } as never);
    const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const inner = player as unknown as { canvas: unknown; ctx: unknown; cache: { has(f: number, p: number): boolean } };
    inner.canvas = { width: 0, height: 0, style: {} };
    inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
    const a = addNode(createGraph('prov'), registry, 'noise', { x: 0, y: 0 }, {});
    const b = addNode(a.graph, registry, 'sharpens-test', { x: 0, y: 0 }, {});
    const c = addNode(b.graph, registry, 'image-out', { x: 0, y: 0 }, {});
    let graph = connect(c.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    graph = connect(graph, registry, { node: b.node.id, port: 'image' }, { node: c.node.id, port: 'image' });
    graph.project = { ...graph.project, width: 160, height: 90, fps: 24, duration: 8 / 24, loop: true };
    player.setViewerTarget({ cssWidth: 80, cssHeight: 45, dpr: 1 });
    player.setView({ graph, node: c.node.id, item: 0, itemCount: 1 });
    await sleep(400);
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done', 40_000)).toBe(true);
    expect(player.getState().cachedFrames.has(5)).toBe(true);
    expect(player.getState().cachedFrames.size).toBe(8);
    // frame 5 was asked four times (three provisional, one final), stored once: no other frame was asked for again
    expect(asks.get(5)).toBe(4);
    expect(notesSeen).toBe(4);
    for (const [f, n] of asks) if (f !== 5) expect(n, `frame ${f}`).toBeLessThanOrEqual(2);
    player.dispose();
  }, 90_000);
});
