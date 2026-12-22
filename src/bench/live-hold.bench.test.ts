/**
 * Held live pictures bench: HOLD_BENCH=1. A stand-in camera -> blur -> stand-in finder (2 frames), and the camera -> a few effects -> merged
 * with the finder's output; 60 playing frames at 640x360 with Hold picture off and on. Skipped in the normal test run.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { createLiveTracker, setLiveDetectClock } from '../engine/lib/live-detect';
import { HOLD_PARAM, runHeld } from '../engine/lib/live-hold';
import { harness } from '../engine/testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type NodeInstance } from '../engine/types';

const FRAMES = 60;
const TAKES = 2;

const camera = defineNode({
  id: 'bench-camera',
  title: 'camera',
  category: 'input',
  description: 'a stand-in camera',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    n: { type: 'number', default: 0, label: 'Counter' },
  },
  render: (ctx) => {
    void ctx.time.frame;
    return { image: ctx.gpu.pass({ label: 'bench-camera', size: ctx.canvas, uniforms: { c: [(ctx.params.n % 25) / 25, 0.3, 0.5, 1] }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.c.x * uv.x, u.c.y * uv.y, u.c.z, 1.0); }` }) };
  },
});

let frame = 0;
let gates: { due: number; open: () => void; done: Promise<unknown> }[] = [];
const tracker = createLiveTracker<number>();

const finder = defineNode({
  id: 'bench-finder',
  title: 'finder',
  category: 'track',
  description: 'a stand-in finder that takes a few frames',
  inputs: { image: { type: 'image', required: true, freshLive: true } },
  outputs: { image: { type: 'image' } },
  params: { holdPicture: HOLD_PARAM },
  render: async (ctx) => {
    const v = await runHeld(ctx, ctx.params.holdPicture, tracker, ctx.path, ctx.in.image, (pic) => ({
      timeMs: ctx.time.seconds * 1000,
      exact: false,
      job: (live: boolean) => {
        const read = ctx.gpu.read(pic, false);
        let open = () => {};
        const gate = live ? new Promise<void>((r) => (open = r)) : Promise.resolve();
        const done = Promise.all([read, gate]).then(([d]) => d[0]);
        if (live) gates.push({ due: frame + TAKES - 1, open, done });
        return done;
      },
    }));
    return { image: ctx.gpu.pass({ label: 'bench-finder', size: ctx.in.image, uniforms: { c: v / 255 }, textures: { src: ctx.in.image }, wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0) * u.c; }` }) };
  },
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, port: string): Edge => ({ id: `${from}-${to}-${port}`, from: { node: from, port: 'image' }, to: { node: to, port } });

afterEach(() => setLiveDetectClock(null));

describe('live hold bench', () => {
  it.skipIf(process.env.HOLD_BENCH !== '1')('60 playing frames at 640x360, hold off and on', async () => {
    let clock = 0;
    setLiveDetectClock(() => clock);
    const lines: string[] = [];
    // (the first round warms the shaders and pools up and is not reported)
    for (const [round, hold] of [false, false, true, false, true].entries()) {
      const t = await harness([camera, finder]);
      tracker.reset();
      gates = [];
      const base: GraphDoc = {
        schema: 'rsmps/graph',
        version: 2,
        name: 'bench',
        project: { ...DEFAULT_PROJECT, width: 640, height: 360, fps: 30, duration: 10, loop: false },
        nodes: [node('cam', 'bench-camera'), node('pre', 'blur', { radius: 4 }), node('find', 'bench-finder', { holdPicture: hold }), node('soft', 'blur', { radius: 8 }), node('grade', 'color-adjust', { saturation: 1.4 }), node('sharp', 'blur', { radius: 2 }), node('out', 'merge')],
        edges: [edge('cam', 'pre', 'image'), edge('pre', 'find', 'image'), edge('cam', 'soft', 'image'), edge('soft', 'grade', 'image'), edge('grade', 'sharp', 'image'), edge('sharp', 'out', 'background'), edge('find', 'out', 'foreground')],
      };
      const renders = new Map<string, number>();
      const realBegin = t.gpu.begin.bind(t.gpu);
      t.gpu.begin = (label: string) => {
        const id = label.split(':')[1];
        if (id && frame >= 20) renders.set(id, (renders.get(id) ?? 0) + 1);
        realBegin(label);
      };
      const ms: number[] = [];
      for (frame = 0; frame < FRAMES; frame++) {
        clock += 33;
        const g: GraphDoc = { ...base, nodes: base.nodes.map((n) => (n.id === 'cam' ? { ...n, params: { liveTick: String(frame + 1), n: frame } } : n)) };
        const t0 = performance.now();
        const r = await t.engine.evaluate({ graph: g, node: 'out', seconds: frame / 30, playing: true });
        await t.gpu.device.queue.onSubmittedWorkDone();
        ms.push(performance.now() - t0);
        expect([...r.errors]).toEqual([]);
        for (const gate of gates.filter((x) => x.due <= frame)) {
          gate.open();
          await gate.done;
        }
        gates = gates.filter((x) => x.due > frame);
        await new Promise((res) => setTimeout(res, 0));
      }
      t.gpu.begin = realBegin;
      const steady = ms.slice(20).sort((a, b) => a - b);
      const mean = steady.reduce((a, b) => a + b, 0) / steady.length;
      const per = base.nodes.map((n) => `${n.id} ${((renders.get(n.id) ?? 0) / (FRAMES - 20)).toFixed(2)}`).join(', ');
      if (round) lines.push(`hold ${hold ? 'on ' : 'off'}: mean ${mean.toFixed(2)} ms, median ${steady[steady.length >> 1].toFixed(2)} ms | renders/frame: ${per} | cache ${(t.engine.cachedBytes / 1048576).toFixed(1)} MB`);
      t.engine.clear();
    }
    console.log(lines.join('\n'));
  }, 600000);
});
