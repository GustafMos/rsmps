/**
 * Live sound over a loop: an echo that looks back over wrapped frames hears what was live at that MOMENT, on every pass, and nothing is
 * drawn again only because the loop came round.
 */
import { describe, expect, it } from 'vitest';
import { SignalRouter } from '../../io/signals';
import { defineAudio } from '../audio/types';
import { defineNode } from '../define';
import { pullSliceFrames } from '../lib/time-slices';
import { harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type Host, type ImageValue, type NodeInstance } from '../types';

const W = 8;
const H = 8;
/** Short, so that the picture cache still holds a frame when the next pass comes to it. */
const LOOP = 8;
const BACK = [1, 2, 3];
const drawn: string[] = [];

const scope = defineNode({
  id: 'sound-level-picture',
  title: 'level',
  category: 'generate',
  description: 'the live level as a flat picture',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  audio: defineAudio({ worklet: 'none', create: () => ({}) } as never),
  render: (ctx) => {
    const v = ctx.host.signal?.(ctx.nodeId, 'level', ctx.time.seconds) ?? 0;
    drawn.push(`scope@${ctx.time.frame}`);
    return { image: ctx.gpu.pass({ label: 'level', size: ctx.canvas, uniforms: { c: [v / 255, 0, 0, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return u.c; }` }) };
  },
});

/** Four columns: the input now and 1, 2 and 3 frames ago. */
const echo = defineNode({
  id: 'back-columns',
  title: 'back',
  category: 'time',
  description: 'the input now and earlier, side by side',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: async (ctx) => {
    drawn.push(`echo@${ctx.time.frame}`);
    const [a, b, c] = await pullSliceFrames(ctx as never, 'image', BACK.map((k) => -k));
    return {
      image: ctx.gpu.pass({
        label: 'columns',
        size: ctx.canvas,
        textures: { t0: ctx.in.image as ImageValue, t1: a, t2: b, t3: c },
        wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = vec2f(0.5, 0.5);
  if (px.x < 2.0) { return textureSampleLevel(t0, smp, s, 0.0); }
  if (px.x < 4.0) { return textureSampleLevel(t1, smp, s, 0.0); }
  if (px.x < 6.0) { return textureSampleLevel(t2, smp, s, 0.0); }
  return textureSampleLevel(t3, smp, s, 0.0);
}`,
      }),
    };
  },
});

const node = (id: string, type: string): NodeInstance => ({ id, type, x: 0, y: 0, params: {} });
const edge: Edge = { id: 's-e', from: { node: 's', port: 'image' }, to: { node: 'e', port: 'image' } };
const graph: GraphDoc = {
  schema: 'rsmps/graph',
  version: 2,
  name: 'live sound loop',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: LOOP / 10, loop: true },
  nodes: [node('s', scope.id), node('e', echo.id)],
  edges: [edge],
};

describe('live sound under an echo, over the loop', () => {
  // playing: looks back are answered from kept pictures; not playing: they are pulled and found in the picture cache by their keys
  for (const [step, playing] of [[1, true], [3, true], [1, false], [3, false]] as const) {
    it(`shows each level at its own moment and draws no more at the wrap (every ${step}. frame, playing ${playing})`, async () => {
      const router = new SignalRouter();
      router.fps = 10;
      let level = 0;
      router.live = () => level;
      const host: Host = { assetInfo: () => null, assetFrame: async () => null, signal: (id, n, s) => router.signal(id, n, s), signalMoments: () => router.signalMoments() };
      const t = await harness([scope, echo], host);
      router.flushHistory(0, LOOP);
      const was = new Map<number, number>(); // moment -> what was live then
      const draws = new Map<number, number>(); // moment -> nodes drawn
      for (let m = 0; m < 3 * LOOP; m += step) {
        const frame = m % LOOP;
        if (m && frame < step) await t.engine.newPass();
        level = 10 + m;
        was.set(m, level);
        router.recordFrame(frame, LOOP);
        drawn.length = 0;
        const res = await t.engine.evaluate({ graph, node: 'e', seconds: frame / 10, playing });
        expect([...res.errors]).toEqual([]);
        draws.set(m, drawn.length);
        const px = (await t.pixels(res.value as ImageValue)).data;
        // the latest recorded moment at or before the asked one
        const at = (x: number) => was.get(Math.floor(x / step) * step)!;
        const got = [0, 1, 2, 3].map((i) => px[i * 2 * 4]);
        const past = [0, ...BACK].map((k) => m - k);
        for (let i = 0; i < 4; i++) if (past[i] >= 0) expect([m, i, got[i]]).toEqual([m, i, at(past[i])]);
      }
      if (step === 1 && playing) for (let m = LOOP; m < 3 * LOOP; m++) expect([m, draws.get(m)]).toEqual([m, 2]);
    });
  }
});
