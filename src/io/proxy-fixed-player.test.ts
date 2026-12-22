/** A fixed Preview quality is kept while playing; an out-of-memory lowering says so and is cleared by picking a quality, play, pause. */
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
  player.setViewerTarget({ cssWidth: 160, cssHeight: 90, dpr: 1 });
  player.setView({ graph, node: out, item: 0, itemCount: 1 });
  await sleep(400);
  return { player };
}


describe('fixed Preview quality while playing', () => {
  it('stays at Full; an out-of-memory cap is reported and cleared', async () => {
    const { player } = await setup();
    player.setProxy(1);
    const oom = () => { for (let i = 0; i < 8; i++) player.reportGpuError('Out of memory'); };
    player.play();
    await sleep(300);
    expect(player.getState().proxy).toBe(1);
    expect(player.getState().memoryCap).toBeUndefined();
    expect(player.getState().proxyReason).toBeNull();
    oom(); // retries, then lowers the cap
    await sleep(300);
    const lowered = player.getState();
    expect(lowered.memoryCap).toBeLessThan(1);
    expect(lowered.proxy).toBeLessThan(1);
    expect(lowered.proxyReason).toBe('memory');
    player.setProxy(1); // picking a quality again
    await sleep(300);
    expect(player.getState().memoryCap).toBeUndefined();
    expect(player.getState().proxy).toBe(1);
    oom();
    await sleep(100);
    player.pause(); // playback stops
    expect(player.getState().memoryCap).toBeUndefined();
    player.releaseCaches();
  }, 60_000);

  it('says why it is small: your choice, then the small viewer', async () => {
    const { player } = await setup(); // a 160 px wide viewer on a 320 px picture
    player.setProxy(0.25);
    player.play();
    await sleep(300);
    expect(player.getState().proxyReason).toBe('chosen');
    player.setProxy('auto');
    await sleep(300);
    expect(player.getState().proxyReason).toMatch(/viewer|speed/); // a slow test GPU may also be keeping up
    player.pause();
    player.releaseCaches();
  }, 60_000);
});
