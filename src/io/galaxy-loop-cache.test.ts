/**
 * Galaxy swirl try through the real Player: after the first pass the loop must replay from the frame cache (no new renders), and the
 * simulation's own memory must be measured against the governor's budget (a heavy sim that sits over budget makes the governor drop
 * the frame cache and the simulation every second: "it keeps deleting the cache and recaching").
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
const POINTS = Number(process.env.GP ?? 20000);

async function galaxy() {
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
  let gg = createGraph('galaxy');
  const ids: Record<string, string> = {};
  const mk = (k: string, type: string, params: Record<string, unknown>) => {
    const r = addNode(gg, registry, type, { x: 0, y: 0 }, params as never);
    gg = r.graph;
    ids[k] = r.node.id;
  };
  mk('bar', 'shape', { kind: 'rectangle', width: 0.7, height: 0.12, cornerRadius: 0 });
  mk('ball', 'to-points', { from: 'picture', places: 'all', step: 4 });
  mk('sim', 'simulate-points', { born: 'start', amount: POINTS, maxPoints: POINTS, life: 30, lifeSpread: 0, speed: 0, randomSpeed: 0.2, inherit: false, color: [0.7, 0.85, 1, 1], fadeOut: false, gravity: 0, swirl: 0, drag: 0, vortex: 4, attract: 2, floorOn: false, size: 0.007 });
  mk('draw', 'draw-points', { look: 'round', size: 0.7, glow: 0.7 });
  for (const w of ['bar>ball.picture', 'ball.points>sim.points', 'sim.points>draw.points']) {
    const [a, b] = w.split('>');
    const [an, ap] = a.split('.');
    const [bn, bp] = b.split('.');
    gg = connect(gg, registry, { node: ids[an], port: ap ?? 'image' }, { node: ids[bn], port: bp });
  }
  gg.project = { ...gg.project, width: 320, height: 180, fps: 24, duration: FRAMES / 24, loop: true };
  player.setViewerTarget({ cssWidth: 160, cssHeight: 90, dpr: 1 });
  player.setView({ graph: gg, node: ids.draw, item: 0, itemCount: 1 });
  await sleep(400);
  return { player, gpu, evaluations: () => evaluations };
}

describe('Galaxy swirl loop', () => {
  it('replays the second loop from the frame cache', async () => {
    const { player, gpu, evaluations } = await galaxy();
    player.play();
    const inner = player as unknown as { cache: { frames: Set<number> } };
    const end = Date.now() + 40_000;
    while (inner.cache.frames.size < FRAMES && Date.now() < end) await sleep(100);
    expect(inner.cache.frames.size).toBe(FRAMES);
    const before = evaluations();
    await sleep(1500); // 3 more passes
    // eslint-disable-next-line no-console
    console.log(`GPU bytes with ${POINTS} points: ${gpu.allocatedBytes} (${(gpu.allocatedBytes / POINTS).toFixed(0)} per point)`);
    expect(evaluations() - before).toBe(0);
    player.pause();
    player.dispose();
  }, 90_000);
});
