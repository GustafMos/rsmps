/**
 * "Rain onto this picture" bench: POINTS_BENCH=1 shows 60 frames of the one-step setup, fed by a still picture and by a live-like one that
 * changes every frame, and reports the time and the simulation steps per shown frame. Skipped in the normal test run.
 */
import { describe, it, vi } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, createGraph } from '../engine/graph';
import { clearPointsRuns } from '../engine/lib/points-sim/run';
import { PointsSolver } from '../engine/lib/points-sim/solver';
import { rainOnPicture } from '../engine/lib/rain-setup';
import { harness } from '../engine/testing';

let shift = 0;
const wgsl = `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = uv * vec2f(128.0, 64.0) - vec2f(u.shift, 0.0);
  let on = q.x >= 32.0 && q.x < 96.0 && q.y >= 36.0 && q.y < 48.0;
  return select(vec4f(0.0), vec4f(1.0), on);
}`;
const still = defineNode({
  id: 'rain-still', title: 'still', category: 'input', description: 'bench picture', inputs: {}, outputs: { image: { type: 'image' } }, params: {},
  render: (ctx) => ({ image: ctx.gpu.pass({ label: 'rain-still', size: ctx.canvas, uniforms: { shift: 0 }, wgsl }) }),
});
const live = defineNode({
  id: 'rain-live', title: 'live', category: 'input', description: 'bench live picture', inputs: {}, outputs: { image: { type: 'image' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false } },
  render: (ctx) => ({ image: ctx.gpu.pass({ label: 'rain-live', size: ctx.canvas, uniforms: { shift }, wgsl }) }),
});

describe.skipIf(process.env.POINTS_BENCH !== '1')('rain onto this picture bench', () => {
  it('60 shown frames, still and live picture', { timeout: 1_800_000 }, async () => {
    const t = await harness([still, live]);
    let steps = 0;
    const real = PointsSolver.prototype.advance;
    vi.spyOn(PointsSolver.prototype, 'advance').mockImplementation(function (this: PointsSolver, n: number) {
      steps += Math.max(0, n);
      return real.call(this, n);
    });
    for (const id of ['rain-still', 'rain-live']) {
      clearPointsRuns(t.gpu.device);
      t.engine.clear();
      let g = createGraph();
      g.project = { ...g.project, width: 768, height: 432, fps: 30, duration: 10, loop: false };
      const pic = addNode(g, t.registry, id, { x: 0, y: 0 }, {});
      g = rainOnPicture(pic.graph, t.registry, pic.node.id).graph;
      const sim = g.nodes.find((n) => n.type === 'simulate-points')!.id;
      const at = async (f: number) => {
        shift = 16 * Math.sin(f / 9);
        const doc = id === 'rain-live' ? { ...g, nodes: g.nodes.map((n) => (n.id === pic.node.id ? { ...n, params: { ...n.params, liveTick: String(f + 1) } } : n)) } : g;
        await t.evalGraph(doc, sim, { seconds: f / 30 });
      };
      await at(0);
      await t.gpu.device.queue.onSubmittedWorkDone();
      const first = steps;
      steps = 0;
      const t0 = performance.now();
      for (let f = 1; f <= 60; f++) await at(f);
      await t.gpu.device.queue.onSubmittedWorkDone();
      const ms = (performance.now() - t0) / 60;
      console.log(`[rain bench] ${id}: first frame ${first} steps; 60 frames: ${ms.toFixed(1)} ms per shown frame, ${(steps / 60).toFixed(2)} steps per shown frame (${steps} in all)`);
      steps = 0;
    }
  });
});
