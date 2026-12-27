/**
 * A picture that builds on the frames before it (Depth Fire & Smoke's gas), through the real Player (lavapipe GPU): the saved frames that
 * playback replays are one unbroken run from the first frame. Frames of different runs side by side made the picture flash.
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

const FRAMES = 12;

async function setup() {
  const gpu = await testGpu();
  const registry = new Registry();
  registerBuiltins(registry);
  const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
  const gate = new EvalGate(new Engine(gpu, registry, host));
  const drawn: number[] = [];
  const evaluate = gate.evaluateHeld.bind(gate);
  gate.evaluateHeld = (req) => {
    drawn.push(Math.round((req.seconds ?? 0) * 24));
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
  const a = addNode(createGraph('past'), registry, 'depth-fire-smoke', { x: 0, y: 0 }, { detail: 'phone' });
  const b = addNode(a.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  const graph = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
  graph.project = { ...graph.project, width: 160, height: 90, fps: 24, duration: FRAMES / 24, loop: true };
  player.setViewerTarget({ cssWidth: 80, cssHeight: 45, dpr: 1 });
  player.setView({ graph, node: b.node.id, item: 0, itemCount: 1 });
  await sleep(400);
  return { player, drawn };
}

async function until(ok: () => boolean, max = 90_000): Promise<boolean> {
  const start = performance.now();
  while (performance.now() - start < max) {
    if (ok()) return true;
    await sleep(50);
  }
  return false;
}

describe('a picture that builds on the frames before it', () => {
  it('is filled in one run from the first frame, wherever the playhead is, and replayed from it', async () => {
    const { player, drawn } = await setup();
    player.seek(5 / 24);
    await sleep(500);
    const before = drawn.length;
    player.setFillCache(true);
    expect(await until(() => player.getState().fillCache.state === 'done')).toBe(true);
    // (the playhead may still be redrawn first)
    expect(drawn.slice(before).slice(-FRAMES)).toEqual(Array.from({ length: FRAMES }, (_, i) => i));
    // a complete run: scrubbing and playing draw nothing more
    const after = drawn.length;
    player.seek(2 / 24);
    await sleep(300);
    player.play();
    await sleep(900);
    player.pause();
    await sleep(300);
    expect(drawn.length).toBe(after);
    player.dispose();
  }, 180_000);

  it('never replays part of a run', async () => {
    const { player, drawn } = await setup();
    // frames visited out of order: none of them may come back from the cache
    for (const f of [3, 7, 3, 7]) {
      const n = drawn.length;
      player.seek(f / 24);
      expect(await until(() => drawn.length > n)).toBe(true);
      await sleep(300);
    }
    player.dispose();
  }, 180_000);
});
