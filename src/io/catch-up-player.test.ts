/**
 * A live Simulate Materials far behind the frame asked for, through the real Player (lavapipe GPU, the "Sand and water" template):
 * jumping ahead shows finished frames one piece at a time and ends on the asked frame; no evaluation steps more than a piece; a frame
 * that is only provisional is never stored in the frame cache.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { registerBuiltins } from '../engine/nodes';
import { liveWork, LIVE_WORK_BUDGET } from '../engine/lib/mpm/pace';
import { MpmSolver } from '../engine/lib/mpm/solver';
import { testGpu } from '../engine/testing';
import type { Host } from '../engine/types';
import { EvalGate } from './gate';
import { PlayerImpl } from './player';
import { TEMPLATES, templateGraph } from './templates';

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
  liveWork.budget = LIVE_WORK_BUDGET;
});

async function until(fn: () => boolean, ms = 60_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(10);
  }
  return fn();
}

describe('Simulate Materials catching up (real Player)', () => {
  it('a jump far ahead shows finished frames in pieces, ends on the asked frame, and never stores a provisional frame', async () => {
    const FRAMES = 40;
    const gpu = await testGpu();
    const registry = new Registry();
    registerBuiltins(registry);
    const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: () => 0 };
    const engine = new Engine(gpu, registry, host);
    const gate = new EvalGate(engine);
    // every evaluation: how many substeps the card was asked for in it (the unit of work), and what it said about itself
    let substeps = 0;
    const perEval: number[] = [];
    const realAdvance = MpmSolver.prototype.advance;
    MpmSolver.prototype.advance = function (this: MpmSolver, n: number) {
      substeps += n;
      return realAdvance.call(this, n);
    };
    const evaluate = gate.evaluateHeld.bind(gate);
    gate.evaluateHeld = async (req) => {
      substeps = 0;
      const r = await evaluate(req);
      perEval.push(substeps);
      return r;
    };
    const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, setVolume() {}, start: async () => undefined, stop() {}, meter: () => null };
    const router = { exporting: false, fps: 24, flushHistory() {}, recordFrame() {}, onExportEnd: null };
    const library = { version: 1, playing: false, assetAudio: async () => null };
    const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, phoneAudio: undefined } as never);
    const target = gpu.device.createTexture({ size: [16, 16], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const inner = player as unknown as { canvas: unknown; ctx: unknown };
    inner.canvas = { width: 0, height: 0, style: {} };
    inner.ctx = { getCurrentTexture: () => target, configure() {}, unconfigure() {} };
    let graph = templateGraph(TEMPLATES.find((t) => t.id === 'sand-and-water')!);
    graph = { ...graph, nodes: graph.nodes.map((n) => (n.type === 'to-points' ? { ...n, params: { ...n.params, count: 300 } } : n)) };
    graph.project = { ...graph.project, width: 160, height: 90, fps: 24, duration: FRAMES / 24, loop: true };
    player.setViewerTarget({ cssWidth: 80, cssHeight: 45, dpr: 1 });
    liveWork.budget = 1; // the smallest piece: one frame an evaluation
    try {
      player.setView({ graph, node: 'out', item: 0, itemCount: 1 });
      await sleep(600); // frame 0 is up
      expect(player.getState().errors.size).toBe(0);
      perEval.length = 0;

      const target_ = 14;
      player.seek(target_ / 24);
      const sim = graph.nodes.find((n) => n.type === 'simulate-materials')!.id;
      const seen = new Set<string>();
      let storedWhileCatchingUp = false;
      await until(() => {
        const st = player.getState();
        const note = st.notes.get(sim);
        if (note) {
          seen.add(note);
          if (st.cachedFrames.has(target_)) storedWhileCatchingUp = true;
        }
        return st.frame === target_ && st.notes.size === 0 && perEval.length >= target_ - 1;
      });
      await sleep(400); // the last frame is queued for the frame cache
      const st = player.getState();
      expect(st.errors.size).toBe(0);
      expect(st.frame).toBe(target_);
      expect(st.notes.size).toBe(0); // done: the node no longer says it is catching up
      expect(seen.size).toBeGreaterThanOrEqual(5); // it showed "Catching up · frame k of 14" for several k
      for (const s of seen) expect(s).toMatch(/^Catching up · frame \d+ of 14$/);
      expect(storedWhileCatchingUp).toBe(false);
      // no evaluation stepped more than one frame of substeps (the sim's substeps per frame is the same in every evaluation)
      const maxEval = Math.max(...perEval);
      const oneFrame = Math.min(...perEval.filter((n) => n > 0));
      expect(maxEval).toBeLessThanOrEqual(oneFrame);
      // the asked frame, once finished, is stored like any other frame
      expect(st.cachedFrames.has(target_)).toBe(true);
      expect(perEval.filter((n) => n > 0).length).toBeGreaterThanOrEqual(target_ - 2);
    } finally {
      MpmSolver.prototype.advance = realAdvance;
      player.dispose();
    }
  }, 240_000);
});
