import { beforeAll, describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { stableRun } from '../../lib/depth-stable';
import { harness } from '../../lib/mask-test';
import type { Harness } from '../../testing';
import type { ImageValue } from '../../types';

/** A near disc going right 3 pixels and down 1.5 per frame over a far background, 192 x 144. */
const mover = defineNode({
  id: 'test-depth-mover',
  title: 'Mover',
  category: 'input',
  description: 'test source',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    return {
      image: ctx.gpu.pass({
        label: 'test-depth-mover',
        size: { width: 192, height: 144 },
        uniforms: { f: ctx.time.frame },
        wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let d = select(0.2, 0.8, distance(px, vec2f(60.0 + 3.0 * u.f, 50.0 + 1.5 * u.f)) < 26.0); return vec4f(d, d, d, 1.0); }',
      }),
    };
  },
});

let t: Harness;
beforeAll(async () => {
  t = await harness([mover]);
});

describe('depth-stabilizer node', () => {
  it('is quiet with nothing wired and says what it is missing', async () => {
    const out = await t.run('depth-stabilizer', {});
    expect(out.depth).toBeNull();
    expect(out.motion).toBeNull();
    const def = t.registry.get('depth-stabilizer')!;
    expect(def.summary!(Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, (p as { default: unknown }).default])) as never, new Set())).toBe('Wire a depth picture into Depth');
  });

  it('gives a grey depth, motion in fractions of the picture per frame, and normals', async () => {
    let graph = createGraph('t');
    graph.project = { ...graph.project, fps: 30, duration: 2, loop: false };
    const a = addNode(graph, t.registry, 'test-depth-mover', { x: 0, y: 0 });
    const b = addNode(a.graph, t.registry, 'depth-stabilizer', { x: 1, y: 0 });
    graph = connect(b.graph, t.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'depth' });
    let motion!: ImageValue;
    for (let f = 0; f < 8; f++) motion = (await t.evalGraph(graph, b.node.id, { seconds: f / 30, port: 'motion' })) as ImageValue;
    // fractions per frame are small and signed: scale up so 8 bits can read them
    const big = t.gpu.pass({ label: 'test-scale', size: motion, textures: { src: motion }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.5 + 10.0 * textureLoad(src, vec2i(px), 0).rg, 0.0, 1.0); }' });
    const m = await t.pixels(big);
    const at = m.at(Math.round((60 + 3 * 7) / 4), Math.round((50 + 1.5 * 7) / 4) - 6);
    const x = (at[0] / 255 - 0.5) / 10;
    const y = (at[1] / 255 - 0.5) / 10;
    console.log(`node motion: ${x.toFixed(4)}, ${y.toFixed(4)} of the picture per frame, want ${(3 / 192).toFixed(4)}, ${(1.5 / 144).toFixed(4)}`);
    expect(Math.abs(x - 3 / 192)).toBeLessThan(0.3 * (3 / 192));
    expect(Math.abs(y - 1.5 / 144)).toBeLessThan(0.3 * (1.5 / 144));

    const depth = await t.pixels((await t.evalGraph(graph, b.node.id, { seconds: 7 / 30, port: 'depth' })) as ImageValue);
    expect(depth.width).toBe(192);
    expect(depth.at(81, 60)[0]).toBeCloseTo(204, -1);
    expect(depth.at(5, 140)).toEqual([51, 51, 51, 255]);
    const normals = await t.pixels((await t.evalGraph(graph, b.node.id, { seconds: 7 / 30, port: 'normals' })) as ImageValue);
    expect(normals.at(81, 60)[2]).toBeGreaterThan(250);
  });

  it('keeps its history over the loop seam while playing, not on a scrub or an export', async () => {
    let graph = createGraph('t');
    graph.project = { ...graph.project, fps: 30, duration: 12 / 30, loop: true };
    const a = addNode(graph, t.registry, 'test-depth-mover', { x: 0, y: 0 });
    const b = addNode(a.graph, t.registry, 'depth-stabilizer', { x: 1, y: 0 });
    graph = connect(b.graph, t.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'depth' });
    const steps = async (how: { playing?: boolean; quality?: 'final' }) => {
      for (let f = 0; f < 12; f++) await t.engine.evaluate({ graph, node: b.node.id, port: 'depth', seconds: f / 30, ...how });
      await t.engine.evaluate({ graph, node: b.node.id, port: 'depth', seconds: 0, ...how });
      return stableRun(t.gpu as never, b.node.id).stepped;
    };
    expect(await steps({ playing: true })).toBe(13);
    expect(await steps({})).toBe(1);
    expect(await steps({ quality: 'final' })).toBe(1);
  });
});
