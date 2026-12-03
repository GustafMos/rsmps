import { expect, it } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { animatedSource } from '../lib/util-testsource';
import { harness } from '../testing';
import type { ImageValue } from '../types';

const seenFrames: number[] = [];
const probe = (fractional: boolean) =>
  defineNode({
    id: fractional ? 'frac-probe' : 'whole-probe',
    title: 'probe',
    category: 'time',
    description: 'pulls its input at 0.25 s',
    inputs: { image: { type: 'image', required: true } },
    outputs: { image: { type: 'image' } },
    params: {},
    async render(ctx) {
      const v = await ctx.pull('image', { seconds: 0.25, fractional } as never);
      return { image: v ?? ctx.in.image };
    },
  });

const src = defineNode({
  id: 'frac-src',
  title: 'src',
  category: 'input',
  description: 'brightness = 0.4 x seconds; records the frame number it sees',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    seenFrames.push(ctx.time.frame);
    const v = 0.4 * ctx.time.seconds;
    return { image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) };
  },
});

async function pulled(fractional: boolean): Promise<number> {
  const t = await harness([src, probe(fractional), animatedSource('unused', () => 0)]);
  let g = createGraph('frac');
  g.project = { ...g.project, fps: 10, duration: 2, loop: false, width: 4, height: 4 };
  const s = addNode(g, t.registry, 'frac-src');
  const p = addNode(s.graph, t.registry, fractional ? 'frac-probe' : 'whole-probe');
  g = connect(p.graph, t.registry, { node: s.node.id, port: 'image' }, { node: p.node.id, port: 'image' });
  const img = (await t.evalGraph(g, p.node.id, { seconds: 0 })) as ImageValue;
  return (await t.pixels(img)).at(1, 1)[0];
}

it('a fractional pull gives a picture between the two whole frames; a plain pull still rounds', async () => {
  seenFrames.length = 0;
  const whole = await pulled(false); // 0.25 s = frame 2.5 rounds to frame 3 = 0.3 s = 0.12
  const frac = await pulled(true); // 0.25 s exactly = 0.1
  expect(Math.abs(whole - Math.round(255 * 0.12))).toBeLessThanOrEqual(1);
  expect(Math.abs(frac - Math.round(255 * 0.1))).toBeLessThanOrEqual(1);
  expect(frac).toBeLessThan(whole);
});

it('ctx.time.frame stays a whole number under a fractional pull', async () => {
  seenFrames.length = 0;
  await pulled(true);
  expect(seenFrames.length).toBeGreaterThan(0);
  for (const f of seenFrames) expect(Number.isInteger(f)).toBe(true);
});
