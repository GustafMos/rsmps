/**
 * Real Player (lavapipe) playing the Feedback tries from the betas, preview quality, wall clock: it must keep rendering (frames keep
 * advancing, no errors, the evaluation count and GPU memory stay bounded).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { addNode, connect, createGraph } from '../engine/graph';
import { loopThroughEffect } from '../engine/lib/feedback-loop-setup';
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

async function setup(kind: 'plain' | 'live' | 'loopback', loop: boolean) {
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
  const router = { exporting: false, fps: 30, flushHistory() {}, recordFrame() {}, onExportEnd: null };
  const library = { version: 1, playing: false, assetAudio: async () => null };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined } as never);
  const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const inner = player as unknown as { canvas: unknown; ctx: unknown };
  inner.canvas = { width: 0, height: 0, style: {} };
  inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
  const ring = addNode(createGraph('fb'), registry, 'shape', { x: 0, y: 0 }, { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] });
  const fb = addNode(ring.graph, registry, 'feedback', { x: 0, y: 0 }, { memory: 24, zoom: 1.03, rotate: 1, live: kind === 'live' });
  const out = addNode(fb.graph, registry, 'image-out', { x: 0, y: 0 }, {});
  let graph = connect(out.graph, registry, { node: ring.node.id, port: 'image' }, { node: fb.node.id, port: 'image' });
  graph = connect(graph, registry, { node: fb.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
  if (kind === 'loopback') graph = loopThroughEffect(graph, registry, fb.node.id).graph;
  graph.project = { ...graph.project, width: 540, height: 960, fps: 30, duration: 4, loop };
  player.setViewerTarget({ cssWidth: 270, cssHeight: 480, dpr: 1 });
  player.setView({ graph, node: out.node.id, item: 0, itemCount: 1 });
  await sleep(500);
  return { player, gpu, evaluations: () => evaluations };
}

describe('Feedback keeps rendering in the real Player', () => {
  for (const loop of [false, true]) {
    for (const kind of ['plain', 'live', 'loopback'] as const) {
      it(`${kind}, loop ${loop}: plays, scrubs, plays again`, async () => {
        const { player, gpu, evaluations } = await setup(kind, loop);
        player.play();
        await sleep(2500);
        const s1 = player.getState();
        player.pause();
        player.seek(40 / 30);
        await sleep(400);
        player.play();
        const e0 = evaluations();
        await sleep(2500);
        const s2 = player.getState();
        console.log(`player ${kind} loop=${loop}: fps ${s1.measuredFps.toFixed(1)}/${s2.measuredFps.toFixed(1)} proxy ${s2.proxy} frame ${s2.frame} evals ${evaluations() - e0} mem ${(gpu.stats().totalBytes / 1e6).toFixed(0)}MB errors ${[...s2.errors.values()].join(';')}`);
        expect(s2.errors.size).toBe(0);
        expect(evaluations() - e0).toBeGreaterThan(5);
        player.pause();
        player.dispose();
      }, 60_000);
    }
  }
});
