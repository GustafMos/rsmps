import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { sampleAt, sourceChain } from '../../lib/util-testsource';
import { harness } from '../../testing';
import { repeatTime } from './repeat.node';

const ramp = defineNode({
  id: 'rep-ramp',
  title: 'rep-ramp',
  category: 'input',
  description: 'test: brightness = seconds / 10',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    const v = ctx.time.seconds / 10;
    return { image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) };
  },
});
/** Brightness = what the node upstream sees as the project length / 10 (loop off: 0.9). */
const lens = defineNode({
  id: 'rep-len',
  title: 'rep-len',
  category: 'input',
  description: 'test: brightness = duration / 10',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    const v = ctx.time.loop ? ctx.time.duration / 10 : 0.9;
    return { image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) };
  },
});
/** Builds on the frame before it (like the Oscilloscope's 3D waterfall, Feedback, Motion Smear): brightness = the previous frame's + 0.05. */
const accum = defineNode({
  id: 'rep-accum',
  title: 'rep-accum',
  category: 'input',
  description: 'test: brightness grows by 0.05 per frame, from the previous frame',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  usesPrevious: true,
  async render(ctx) {
    void ctx.time.seconds;
    const prev = ctx.previous();
    const size = { width: 4, height: 4 };
    if (!prev) return { image: ctx.gpu.pass({ size, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.05, 0.05, 0.05, 1.0); }' }) };
    return { image: ctx.gpu.pass({ size, format: 'rgba16float', textures: { prev }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = textureLoad(prev, vec2i(1, 1), 0).r + 0.05; return vec4f(v, v, v, 1.0); }' }) };
  },
});
const px = (v: number) => Math.round(255 * v);
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

describe('repeat', () => {
  it('maps time: own length, speed, start, keep running', () => {
    expect(repeatTime(5, { length: 4, speed: 1, keepRunning: false, start: 0 })).toBeCloseTo(1);
    expect(repeatTime(1.5, { length: 4, speed: 2, keepRunning: false, start: 0 })).toBeCloseTo(3);
    expect(repeatTime(2.5, { length: 4, speed: 2, keepRunning: false, start: 0 })).toBeCloseTo(1);
    expect(repeatTime(1, { length: 4, speed: 1, keepRunning: false, start: 2 })).toBeCloseTo(3);
    expect(repeatTime(9, { length: 4, speed: 1, keepRunning: true, start: 0 })).toBeCloseTo(9);
  });

  it('repeats on its own length, whatever the project length (project: 2 s)', async () => {
    const t = await harness([ramp]);
    const c = sourceChain(t, 'rep-ramp', 'repeat', { length: 1 });
    near(await sampleAt(t, c.graph, c.node, 0.5), px(0.05));
    near(await sampleAt(t, c.graph, c.node, 1.3), px(0.03)); // 1.3 mod 1
  });

  it('speed changes how fast it moves, not the loop length', async () => {
    const t = await harness([ramp]);
    const c = sourceChain(t, 'rep-ramp', 'repeat', { length: 4, speed: 2 });
    near(await sampleAt(t, c.graph, c.node, 1), px(0.2));
    near(await sampleAt(t, c.graph, c.node, 1.9), px(0.38)); // wraps only at 4 s of its own time
  });

  it('keep running never starts over, even past the project length', async () => {
    const t = await harness([ramp]);
    const c = sourceChain(t, 'rep-ramp', 'repeat', { keepRunning: true }, { duration: 1 });
    near(await sampleAt(t, c.graph, c.node, 0.8), px(0.08));
  });

  it('what is wired in sees the Repeat length as the project length', async () => {
    const t = await harness([lens]);
    const c = sourceChain(t, 'rep-len', 'repeat', { length: 4 });
    near(await sampleAt(t, c.graph, c.node, 0.5), px(0.4)); // project is 2 s, upstream sees 4
    const k = sourceChain(t, 'rep-len', 'repeat', { keepRunning: true });
    near(await sampleAt(t, k.graph, k.node, 0.5), px(0.9)); // upstream sees "not looping"
    const p = sourceChain(t, 'rep-len', 'retime', {}); // no Repeat: unchanged, project's own 2 s
    near(await sampleAt(t, p.graph, p.node, 0.5), px(0.2));
  });

  it('Keep running does not stop a node that builds on earlier frames (waterfall, feedback...)', async () => {
    const run = async (type?: string) => {
      const t = await harness([accum]);
      const c = sourceChain(t, 'rep-accum', type ?? 'retime', type ? { keepRunning: true } : {}, { loop: false, duration: 10 });
      const out: number[] = [];
      for (let f = 0; f < 5; f++) out.push(await sampleAt(t, c.graph, c.node, f / 10));
      return out;
    };
    const plain = await run();
    const kept = await run('repeat');
    expect(plain[4]).toBeGreaterThan(plain[0] + 40);
    expect(kept).toEqual(plain);
  });
});
