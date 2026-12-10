/**
 * Fill cache through the real Player (lavapipe GPU): the missing frames are drawn in the background without moving the playhead,
 * a full cache plays from the cache at the finest playback size (even after the quality control lowered it), a small memory limit
 * stops the filling for good, and waitForSpareTime resolves when the player is idle.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { addNode, connect, createGraph } from '../engine/graph';
import { EvalGate } from './gate';
import { PlayerImpl } from './player';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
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

const FRAMES = 12;

async function setup() {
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
  const a = addNode(createGraph('fill'), registry, 'noise', { x: 0, y: 0 }, {});
  const b = addNode(a.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  const graph = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  graph.project = { ...graph.project, width: 320, height: 180, fps: 24, duration: FRAMES / 24, loop: true };
  const out = b.node.id;
  player.setViewerTarget({ cssWidth: 160, cssHeight: 90, dpr: 1 }); // the screen shows half size: the playback ceiling is 0.5
  player.setView({ graph, node: out, item: 0, itemCount: 1 });
  await sleep(400);
  return { player, evaluations: () => evaluations };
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
