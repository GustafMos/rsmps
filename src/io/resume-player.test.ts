/**
 * Leaving the app on a phone (real Player, lavapipe GPU): Fill cache and background work wait while the page is hidden and go on when it is
 * shown again, and a card that was lost and replaced keeps the frames Fill cache already stored (they are packed bytes in memory).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { addNode, connect, createGraph } from '../engine/graph';
import { EvalGate } from './gate';
import { FILL_WAITING_HIDDEN } from './fill-cache';
import { PlayerImpl } from './player';
import { ManualVisibility } from './visibility';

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
  const vis = new ManualVisibility(true);
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined, visibility: vis } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  const a = addNode(createGraph('fill'), registry, 'noise', { x: 0, y: 0 }, { evolution: 1 }); // moving: a still picture is not filled
  const b = addNode(a.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  const graph = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  graph.project = { ...graph.project, width: 320, height: 180, fps: 24, duration: FRAMES / 24, loop: true };
  player.setViewerTarget({ cssWidth: 160, cssHeight: 90, dpr: 1 });
  player.setView({ graph, node: b.node.id, item: 0, itemCount: 1 });
  await sleep(400);
  return { player, vis, inner, evaluations: () => evaluations };
}

async function until(fn: () => boolean, ms = 30_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(50);
  }
  return fn();
}

describe('leaving the app while it fills the cache', () => {
  it('Fill cache waits while the page is hidden, says so, and goes on when it is shown', async () => {
    const { player, vis } = await setup();
    vis.set(true);
    player.setFillCache(true);
    await sleep(900);
    const hiddenState = player.getState().fillCache;
    expect(hiddenState.cached).toBeLessThanOrEqual(1); // (the picture on show may already be stored)
    expect(hiddenState).toMatchObject({ state: 'filling', why: FILL_WAITING_HIDDEN });
    await sleep(600);
    expect(player.getState().fillCache.cached).toBe(hiddenState.cached); // nothing more was drawn
    vis.set(false);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    expect(player.getState().fillCache.cached).toBe(FRAMES);
    player.dispose();
  }, 60_000);

  it('background work (waitForSpareTime) is not let in while hidden, and is when the page comes back', async () => {
    const { player, vis } = await setup();
    await player.waitForSpareTime(10); // shown: room right away
    vis.set(true);
    let granted = false;
    const p = player.waitForSpareTime(10).then(() => (granted = true));
    await sleep(400);
    expect(granted).toBe(false);
    vis.set(false);
    await p;
    expect(granted).toBe(true);
    player.dispose();
  }, 30_000);

  it('a replaced card keeps the frames already stored and Fill cache needs no redraw', async () => {
    const { player, inner, evaluations } = await setup();
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    const before = player.getState().fillCache.cached;
    expect(before).toBe(FRAMES);
    const canvas = inner.canvas;
    inner.canvas = null; // (this test keeps its card: only what the app does with its own stored frames is under test)
    const drawn = evaluations();
    player.onDeviceReset();
    inner.canvas = canvas;
    expect(player.getState().cachedFrames.size).toBe(FRAMES); // at once: nothing was thrown away
    await sleep(800);
    const after = player.getState().fillCache;
    expect(after).toMatchObject({ state: 'done', cached: FRAMES });
    expect(evaluations() - drawn).toBeLessThan(FRAMES); // (the picture on show is drawn again; the stored frames are not)
    player.dispose();
  }, 60_000);
});
