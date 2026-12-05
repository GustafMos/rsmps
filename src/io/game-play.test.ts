/**
 * Playing a game through the real Player: the frame goes straight to the screen. No frame packing, no readbacks, no auto-quality governor
 * lowering the picture, and the picture is as fine as the screen shows. (The same graph played as a film is measured for comparison.)
 */
import { appendFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { burrowGraph } from './templates';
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

async function setup() {
  const gpu = await testGpu();
  const registry = new Registry();
  registerBuiltins(registry);
  const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: (_n, name) => (name === 'gas' ? 1 : 0) };
  const engine = new Engine(gpu, registry, host);
  const gate = new EvalGate(engine);
  const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
  const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
  const library = { version: 1, playing: false, assetAudio: async () => null };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  const graph = burrowGraph();
  graph.project = { ...graph.project, width: 640, height: 360 };
  const out = graph.nodes.find((n) => n.type === 'image-out')!.id;
  player.setView({ graph, node: out, item: 0, itemCount: 1 });
  return { gpu, player };
}

async function play(lean: boolean) {
  const { gpu, player } = await setup();
  player.setViewerTarget({ cssWidth: 1280, cssHeight: 720, dpr: 1 });
  await sleep(300);
  let reads = 0;
  let waits = 0;
  const g2 = gpu as unknown as Record<string, (...a: unknown[]) => unknown>;
  const readRaw = g2.readRaw;
  g2.readRaw = function (this: unknown, ...a: unknown[]) {
    reads++;
    return readRaw.apply(this, a);
  };
  const q = gpu.device.queue as unknown as Record<string, (...a: unknown[]) => unknown>;
  const osw = q.onSubmittedWorkDone;
  q.onSubmittedWorkDone = function (this: unknown, ...a: unknown[]) {
    waits++;
    return osw.apply(this, a);
  };
  player.setRunOn(true);
  if (lean) player.setLean(true);
  player.seek(0);
  player.play();
  const proxies: number[] = [];
  for (let i = 0; i < 24; i++) {
    await sleep(100);
    proxies.push(Math.round(player.getState().proxy * 100));
  }
  const shown = (player as unknown as { fpsCount: number }).fpsCount;
  player.pause();
  await sleep(200);
  const cached = player.getState().cachedFrames.size;
  g2.readRaw = readRaw;
  q.onSubmittedWorkDone = osw;
  player.dispose();
  return { reads, waits, minProxyPct: Math.min(...proxies), cached, shown };
}

describe('game play', () => {
  it('lean play: no readbacks or frame packing, no extra GPU waits, never below the screen size', async () => {
    const film = await play(false);
    const lean = await play(true);
    appendFileSync(process.env.GAME_BENCH_OUT ?? '/tmp/game-bench.txt', `[player] burrow 640x360 on a 1280x720 screen, 2.4 s: film path ${JSON.stringify(film)}; lean ${JSON.stringify(lean)}\n`);
    expect(lean.reads).toBe(0);
    expect(lean.cached).toBe(0);
    expect(lean.minProxyPct).toBe(100);
    expect(lean.waits).toBeLessThanOrEqual(film.waits);
  }, 60_000);
});
