/**
 * Live Depth without its model shows a quick guess. When the model arrives the picture is drawn again by itself: a still picture, paused,
 * where nothing else would ask for a render (real Player, lavapipe GPU, a real ModelStore with a fake download).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { addNode, connect, createGraph } from '../engine/graph';
import { depthAiReadyHint, setDepthAiService, type DepthAiService } from '../engine/lib/depth-ai-bridge';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { watchDepthModel } from './depth-ai';
import { EvalGate } from './gate';
import { DEPTH_ANYTHING_V2_SMALL_ID, modelEntry } from './model-catalogue';
import { MemoryModelBackend, ModelStore } from './models';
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
afterEach(() => setDepthAiService(null));

async function until(fn: () => boolean, ms = 20_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(40);
  }
  return fn();
}

const real = modelEntry(DEPTH_ANYTHING_V2_SMALL_ID)!;
const entry = { ...real, bytes: 4, sha256: 'ok' };

function fakeStore(backend = new MemoryModelBackend()) {
  const fetch = (async () => new Response(new Uint8Array(4))) as unknown as typeof globalThis.fetch;
  return { backend, store: new ModelStore({ fetch, backend, sha256: async () => 'ok', catalogue: [entry] }) };
}

async function setup(store: ModelStore) {
  const gpu = await testGpu();
  const registry = new Registry();
  registerBuiltins(registry);
  const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
  const engine = new Engine(gpu, registry, host);
  const gate = new EvalGate(engine);
  const service = { runs: 0 };
  const fake: DepthAiService = {
    modelReady: async () => (await store.refresh(DEPTH_ANYTHING_V2_SMALL_ID)).state === 'ready',
    open: async () => ({
      provider: 'fake',
      infer: async () => {
        service.runs++;
        return { data: Float32Array.from({ length: 32 }, (_, i) => i % 8), width: 8, height: 4 };
      },
    }),
  };
  setDepthAiService(fake);
  const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
  const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
  const library = { version: 1, playing: false, assetAudio: async () => null };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined, visibility: new ManualVisibility(true) } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  const src = addNode(createGraph('arrives'), registry, 'solid', { x: 0, y: 0 }, {});
  const d = addNode(src.graph, registry, 'depth-live', { x: 0, y: 0 }, { edge: 0 });
  const graph = connect(d.graph, registry, { node: src.node.id, port: 'image' }, { node: d.node.id, port: 'image' });
  graph.project = { ...graph.project, width: 80, height: 40 };
  player.setView({ graph, node: d.node.id, port: 'depth', item: 0, itemCount: 1 });
  return { player, service };
}

describe('the depth model arrives while a still picture is shown', () => {
  it('draws the real depth by itself, paused', async () => {
    const { store } = fakeStore();
    let changes = 0;
    let player: PlayerImpl | null = null;
    const stop = watchDepthModel(store, () => {
      changes++;
      player?.redraw();
    }, null);
    expect(await until(() => depthAiReadyHint() === false)).toBe(true);
    const t = await setup(store);
    player = t.player;
    await sleep(400);
    expect(t.service.runs).toBe(0); // the quick guess
    await store.download(DEPTH_ANYTHING_V2_SMALL_ID);
    expect(await until(() => t.service.runs > 0)).toBe(true);
    expect(changes).toBe(1);
    stop();
  });

  it('notices a download made elsewhere when the page is shown again', async () => {
    const { store, backend } = fakeStore();
    let changes = 0;
    let visible: (() => void) | null = null;
    const page = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: (_: string, fn: unknown) => (visible = fn as () => void), removeEventListener: () => undefined };
    const stop = watchDepthModel(store, () => changes++, page as never);
    expect(await until(() => visible !== null)).toBe(true);
    await backend.put(DEPTH_ANYTHING_V2_SMALL_ID, new Blob([new Uint8Array(4)]));
    expect(changes).toBe(0);
    visible!();
    expect(await until(() => changes === 1)).toBe(true);
    expect(depthAiReadyHint()).toBe(true);
    stop();
  });
});
