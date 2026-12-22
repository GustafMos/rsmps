/**
 * "Live delay": a look-back on a live source counts drawn pictures (default) or goes by the project time they were drawn at.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { harness } from '../testing';
import { liveDelayParam } from '../lib/live-delay';
import { wrapSeconds } from '../lib/util-time';
import { DEFAULT_PROJECT, type GraphDoc, type ImageValue } from '../types';

const cam = defineNode({
  id: 'ld-cam',
  title: 'cam',
  category: 'input',
  description: 'a stand-in camera: shows the number stamped into it',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick' }, n: { type: 'number', default: 0, label: 'Picture' } },
  render: (ctx) => (void ctx.time.frame, { image: ctx.gpu.pass({ label: 'ld-cam', size: ctx.canvas, uniforms: { c: [ctx.params.n / 255, 0, 0, 1] }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }' }) }),
});

const seen: ImageValue[] = [];
const probe = defineNode({
  id: 'ld-probe',
  title: 'probe',
  category: 'time',
  description: 'looks `back` frames into the past',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: { back: { type: 'number', default: 3, label: 'Back' }, liveDelay: liveDelayParam },
  render: async (ctx) => {
    const past = (await ctx.pull('image', { seconds: ctx.time.loop ? wrapSeconds(ctx.time.seconds - ctx.params.back / ctx.time.fps, ctx.time.loopSeconds, ctx.time.fps) : Math.max(0, ctx.time.seconds - ctx.params.back / ctx.time.fps), liveBy: ctx.params.liveDelay })) as ImageValue;
    seen.push(past);
    return { image: ctx.in.image };
  },
});

async function run(times: number[], mode: string | undefined, opts: { loop?: boolean; back?: number } = {}): Promise<number[]> {
  const t = await harness([cam, probe]);
  seen.length = 0;
  const levels: number[] = [];
  for (let i = 0; i < times.length; i++) {
    const graph: GraphDoc = {
      schema: 'rsmps/graph',
      version: 2,
      name: 'live delay',
      project: { ...DEFAULT_PROJECT, width: 4, height: 4, fps: 10, duration: 10, loop: !!opts.loop },
      nodes: [
        { id: 'c', type: 'ld-cam', x: 0, y: 0, params: { liveTick: String(i + 1), n: i + 1 } },
        { id: 'p', type: 'ld-probe', x: 0, y: 0, params: { back: opts.back ?? 3, ...(mode ? { liveDelay: mode } : {}) } },
      ],
      edges: [{ id: 'e', from: { node: 'c', port: 'image' }, to: { node: 'p', port: 'image' } }],
    };
    await t.engine.evaluate({ graph, node: 'p', seconds: times[i] });
    levels.push(Math.round((await t.pixels(seen[seen.length - 1])).at(1, 1)[0]));
  }
  return levels;
}

// pictures are numbered 1, 2, 3 ... in the order drawn; the delay is 3 frames = 0.3 s
const UNEVEN = [1, 1.1, 1.3, 1.35, 1.7, 1.8, 1.9, 2.0, 2.05, 2.1, 2.6];

describe('live delay', () => {
  it('by pictures (the default, also for saved projects): the 3rd picture before this one', async () => {
    const want = UNEVEN.map((_, i) => Math.max(1, i + 1 - 3));
    expect(await run(UNEVEN, undefined)).toEqual(want);
    expect(await run(UNEVEN, 'pictures')).toEqual(want);
  });

  it('by the clock: the newest picture drawn at least 0.3 s ago, else the oldest', async () => {
    const want = UNEVEN.map((now, i) => {
      let k = 1;
      for (let j = 0; j <= i; j++) if (UNEVEN[j] <= now - 0.3 + 1e-6) k = j + 1;
      return k;
    });
    expect(await run(UNEVEN, 'clock')).toEqual(want);
  });

  it('by the clock keeps enough pictures when they are drawn faster than the frame rate', async () => {
    const fast = Array.from({ length: 30 }, (_, i) => 1 + i * 0.025); // 40 pictures a second, a delay of 0.3 s = 12 pictures
    const got = await run(fast, 'clock');
    expect(got.slice(13)).toEqual(fast.slice(13).map((_, i) => i + 13 + 1 - 12));
  });

  it('by the clock works across the loop seam', async () => {
    const times = [9.6, 9.7, 9.8, 9.9, 0, 0.1, 0.2, 0.3];
    expect(await run(times, 'clock', { loop: true })).toEqual([1, 1, 1, 1, 2, 3, 4, 5]);
  });

  it('a stopped project clock counts pictures', async () => {
    expect(await run([1, 1, 1, 1, 1, 1], 'clock')).toEqual([1, 1, 1, 1, 2, 3]);
  });
});
