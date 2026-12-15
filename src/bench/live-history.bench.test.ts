/** Live history bench: LIVE_BENCH=1 runs a fake live source -> blur -> Echo (default count) for 30 frames at 640x360, with the history off and on. Skipped in the normal test run. */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { harness, RenderTally } from '../engine/testing';
import { DEFAULT_PROJECT, type GraphDoc } from '../engine/types';

let sourceDraws = 0;
const liveSource = defineNode({
  id: 'bench-live',
  title: 'live',
  category: 'input',
  description: 'a stand-in camera (stamped with a new liveTick every frame)',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    n: { type: 'number', default: 0, label: 'Counter' },
  },
  render: (ctx) => {
    sourceDraws++;
    void ctx.time.frame;
    return { image: ctx.gpu.pass({ label: 'bench-live', size: ctx.canvas, uniforms: { c: [(ctx.params.n % 25) / 25, 0.3, 0.5, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.c.x * uv.x, u.c.y * uv.y, u.c.z, 1.0); }` }) };
  },
});

describe('live history bench', () => {
  it.skipIf(process.env.LIVE_BENCH !== '1')('source -> blur -> echo, 30 frames at 640x360', async () => {
    for (const history of [false, true]) {
      const t = await harness([liveSource]);
      t.engine.liveHistory = history;
      const base: GraphDoc = {
        schema: 'rsmps/graph',
        version: 2,
        name: 'bench',
        project: { ...DEFAULT_PROJECT, width: 640, height: 360, fps: 30, duration: 10, loop: false },
        nodes: [
          { id: 'src', type: 'bench-live', x: 0, y: 0, params: {} },
          { id: 'fx', type: 'blur', x: 0, y: 0, params: { radius: 6 } },
          { id: 'echo', type: 'echo', x: 0, y: 0, params: {} },
        ],
        edges: [
          { id: 'e1', from: { node: 'src', port: 'image' }, to: { node: 'fx', port: 'image' } },
          { id: 'e2', from: { node: 'fx', port: 'image' }, to: { node: 'echo', port: 'image' } },
        ],
      };
      const tally = new RenderTally();
      sourceDraws = 0;
      const ms: number[] = [];
      for (let f = 0; f < 30; f++) {
        const g: GraphDoc = { ...base, nodes: base.nodes.map((n) => (n.id === 'src' ? { ...n, params: { liveTick: String(f + 1), n: f } } : n)) };
        const t0 = performance.now();
        tally.add(await t.engine.evaluate({ graph: g, node: 'echo', seconds: f / 30 }));
        await t.gpu.device.queue.onSubmittedWorkDone();
        ms.push(performance.now() - t0);
      }
      const steady = ms.slice(10);
      console.log(`live history ${history ? 'ON ' : 'OFF'}: source draws/frame ${(sourceDraws / 30).toFixed(2)}, ${(steady.reduce((a, b) => a + b, 0) / steady.length).toFixed(1)} ms/frame (frames 10-29)`);
      expect(tally.get('echo')).toBe(30);
    }
  }, 600000);
});
