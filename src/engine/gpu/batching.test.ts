import { describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import { addNode, connect, createGraph } from '../graph';
import { harness } from '../testing';
import type { ImageValue } from '../types';

/** A chain of N single-pass nodes (invert, exposure, ...) behind a source, evaluated at the last node. */
async function chain(n: number) {
  const t = await harness();
  const srcType = t.source(t.scene(64, 64));
  let g = createGraph();
  g.project = { ...g.project, width: 64, height: 64 };
  const src = addNode(g, t.registry, srcType);
  g = src.graph;
  let prev = src.node.id;
  let prevPort = 'out';
  for (let i = 0; i < n; i++) {
    const r = addNode(g, t.registry, i % 2 ? 'invert' : 'exposure', { x: 0, y: 0 }, i % 2 ? {} : { exposure: 0.1 });
    g = connect(r.graph, t.registry, { node: prev, port: prevPort }, { node: r.node.id, port: 'image' });
    prev = r.node.id;
    prevPort = 'image';
  }
  return { t, g, last: prev };
}

describe('batched GPU passes', () => {
  it('a chain of 50 nodes submits O(1) times per evaluate, and gives the same pixels as one submit per pass', async () => {
    const { t, g, last } = await chain(50);
    const run = async (batching: boolean) => {
      t.gpu.batching = batching;
      const engine = new Engine(t.gpu, t.registry, t.engine.host);
      const q0 = t.gpu.queueSubmits;
      const p0 = t.gpu.stats().objects.submits;
      const r = await engine.evaluate({ graph: g, node: last, seconds: 0 });
      expect(r.errors.size).toBe(0);
      const queue = t.gpu.queueSubmits - q0;
      const passes = t.gpu.stats().objects.submits - p0;
      const px = await t.pixels(r.value as ImageValue);
      engine.clear();
      return { queue, passes, px };
    };
    const old = await run(false);
    const batched = await run(true);
    t.gpu.batching = true;
    expect(old.passes).toBeGreaterThanOrEqual(50);
    expect(old.queue).toBeGreaterThanOrEqual(50);
    expect(batched.passes).toBe(old.passes);
    expect(batched.queue).toBeLessThanOrEqual(3);
    for (const [x, y] of [[3, 3], [32, 32], [60, 10]]) expect(Array.from(batched.px.at(x, y))).toEqual(Array.from(old.px.at(x, y)));
    console.log(`submits per evaluate, 50-node chain: before ${old.queue}, after ${batched.queue} (${batched.passes} passes)`);
  });

  it('uploads and readbacks in the middle keep their order', async () => {
    const t = await harness();
    const a = t.gpu.upload(new Uint8Array([255, 0, 0, 255]), 1, 1, 1);
    const b = t.gpu.pass({ label: 'a', size: { width: 1, height: 1 }, textures: { src: a }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0).gbra; }' });
    expect(t.gpu.hasPending).toBe(true);
    const c = t.gpu.upload(new Uint8Array([0, 255, 0, 255]), 1, 1, 1);
    expect(t.gpu.hasPending).toBe(false); // the upload flushed first
    const px = await t.pixels(b);
    expect(px.at(0, 0)[0]).toBe(0);
    expect(c).toBeTruthy();
  });
});
