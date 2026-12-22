/**
 * Simulate Points, "Bump into picture" bench: POINTS_BENCH=1 runs 120 frames at the default point count with a still and a moving picture,
 * and times one field build on the processor and on the card (768 cells). Skipped in the normal test run.
 */
import { describe, it } from 'vitest';
import { defineNode } from '../engine/define';
import { addNode, connect, createGraph } from '../engine/graph';
import { colliderFromPixels, colliderTexture } from '../engine/lib/points-sim/collider';
import { clearPointsRuns } from '../engine/lib/points-sim/run';
import { pointsOnCpu } from '../engine/lib/points-gpu';
import { harness } from '../engine/testing';
import type { ImageValue, PointsValue } from '../engine/types';

const wgsl = `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = uv * vec2f(128.0, 64.0) - vec2f(u.shift, 0.0);
  let on = q.x >= 32.0 && q.x < 96.0 && q.y >= 40.0 && q.y < 48.0;
  return select(vec4f(0.0), vec4f(1.0), on);
}`;
const bar = defineNode({
  id: 'bench-bar',
  title: 'bar',
  category: 'input',
  description: 'bench picture',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { move: { type: 'number', default: 0, label: 'Move' } },
  render: (ctx) => {
    const shift = ctx.params.move ? Math.sin(ctx.time.seconds * 3) * ctx.params.move : 0;
    return { image: ctx.gpu.pass({ label: 'bench-bar', size: ctx.canvas, uniforms: { shift }, wgsl }) };
  },
});
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

describe.skipIf(process.env.POINTS_BENCH !== '1')('points wall bench', () => {
  it('120 frames, still and moving picture', { timeout: 590_000 }, async () => {
    const t = await harness([bar]);
    for (const move of [0, 30]) {
      const times: number[] = [];
      let sum = 0;
      for (let rep = 0; rep < 3; rep++) {
        clearPointsRuns(t.gpu.device);
        t.engine.clear();
        let g = createGraph();
        g.project = { ...g.project, width: 768, height: 432, fps: 30, duration: 5, loop: false };
        const a = addNode(g, t.registry, 'bench-bar', { x: 0, y: 0 }, { move });
        const b = addNode(a.graph, t.registry, 'simulate-points', { x: 300, y: 0 }, {});
        g = connect(b.graph, t.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'collide' });
        await t.evalGraph(g, b.node.id, { seconds: 0 });
        await t.gpu.device.queue.onSubmittedWorkDone();
        const t0 = performance.now();
        let v: PointsValue | null = null;
        for (let f = 1; f <= 120; f++) v = (await t.evalGraph(g, b.node.id, { seconds: f / 30 })) as PointsValue;
        await t.gpu.device.queue.onSubmittedWorkDone();
        times.push(performance.now() - t0);
        const c = await pointsOnCpu(t.gpu.facade(), v!);
        sum = 0;
        const words = new Uint32Array(c.P.buffer, c.P.byteOffset, c.P.length);
        for (let i = 0; i < words.length; i++) sum = (Math.imul(sum, 31) + words[i]) >>> 0;
      }
      console.log(`[bench] picture ${move ? 'moving' : 'still'}: 120 frames ${median(times).toFixed(0)} ms (${(median(times) / 120).toFixed(2)} ms a frame; runs ${times.map((x) => x.toFixed(0)).join(', ')}), state checksum ${sum}`);
    }
  });

  it('one field build at 768 x 432 cells', { timeout: 120_000 }, async () => {
    const mods = import.meta.glob('../engine/lib/points-sim/field-gpu.ts');
    const load = Object.values(mods)[0];
    const t = await harness([bar]);
    const image = t.fromFn(768, 432, (x, y) => ((x - 384) ** 2 + (y - 216) ** 2 < 150 ** 2 ? [255, 255, 255, 255] : [0, 0, 0, 0])) as ImageValue;
    const alloc = { create: (d: GPUBufferDescriptor) => t.gpu.createBuffer(d, 'bench'), destroy: (b: GPUBuffer) => t.gpu.destroyBuffer(b), createTexture: (d: GPUTextureDescriptor) => t.gpu.createTexture(d, 'bench'), destroyTexture: (x: GPUTexture) => t.gpu.destroyTexture(x) };
    const cpu: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      const data = colliderFromPixels(await t.gpu.read(image, true), 768, 432);
      const tex = colliderTexture(t.gpu.device, data, alloc);
      await t.gpu.device.queue.onSubmittedWorkDone();
      cpu.push(performance.now() - t0);
      t.gpu.destroyTexture(tex);
    }
    console.log(`[bench] processor field (read back + transform + upload): ${median(cpu).toFixed(1)} ms`);
    if (!load) return;
    const { GpuField } = (await load()) as typeof import('../engine/lib/points-sim/field-gpu');
    const field = new GpuField(t.gpu.device, alloc);
    field.build(image);
    await t.gpu.device.queue.onSubmittedWorkDone();
    const card: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      field.build(image);
      await t.gpu.device.queue.onSubmittedWorkDone();
      card.push(performance.now() - t0);
    }
    console.log(`[bench] card field: ${median(card).toFixed(1)} ms`);
    field.dispose();
  });
});
