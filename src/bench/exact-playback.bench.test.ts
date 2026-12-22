/**
 * Exact playback bench: EXACT_BENCH=1. An animated chain looked back into (Echo; Infinite Zoom delay) at 640x360, playing, with every frame,
 * every second frame and irregular skips. Compares 'nearest', the plain exact way (no history at all) and 'exact' (kept pictures). Prints the
 * draws of the source per shown frame and ms per frame. Skipped in the normal test run.
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../engine/define';
import { harness } from '../engine/testing';
import { DEFAULT_PROJECT, type GraphDoc, type NodeInstance } from '../engine/types';

let draws = 0;
const source = defineNode({
  id: 'bench-anim',
  title: 'anim',
  category: 'generate',
  description: 'counts its renders in front of the noise',
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => (draws++, { image: ctx.gpu.pass({ label: 'bench-anim', size: ctx.in.image, textures: { src: ctx.in.image }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' }) }),
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (from: string, to: string) => ({ id: `${from}-${to}`, from: { node: from, port: 'image' }, to: { node: to, port: 'image' } });

/** noise (evolving) -> counter -> fx... : `draws` counts how often the noise is drawn anew. */
const chain = (name: string, rest: NodeInstance[], extra: [string, string][]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name,
  project: { ...DEFAULT_PROJECT, width: 640, height: 360, fps: 30, duration: 10, loop: false },
  nodes: [node('n', 'noise', { evolution: 2 }), node('c', 'bench-anim'), ...rest],
  edges: [wire('n', 'c'), ...extra.map(([a, b]) => wire(a, b))],
});

const CASES = [
  { name: 'noise -> blur -> echo (6)', graph: chain('echo', [node('b', 'blur', { radius: 12 }), node('o', 'echo', { count: 6 })], [['c', 'b'], ['b', 'o']]) },
  { name: 'noise -> infinite zoom (delay 2, levels 16)', graph: chain('zoom', [node('o', 'infinite-zoom', { delay: 2, levels: 16 })], [['c', 'o']]) },
];
const PATTERNS = [
  { name: 'every frame', step: () => 1 },
  { name: 'every 2nd', step: () => 2 },
  { name: 'irregular', step: (i: number) => [1, 2, 1, 3][i % 4] },
];
const MODES = ['nearest', 'exact, not kept', 'exact'] as const;
const SHOWN = 60;

describe('exact playback bench', () => {
  it.skipIf(process.env.EXACT_BENCH !== '1')('draws and time per shown frame', async () => {
    for (const c of CASES) {
      for (const p of PATTERNS) {
        for (const mode of MODES) {
          const t = await harness([source]);
          if (mode === 'nearest') t.engine.playbackHistory = 'nearest';
          if (mode === 'exact, not kept') t.engine.liveHistory = false;
          let frame = 60;
          draws = 0;
          let ms = 0;
          for (let i = 0; i < SHOWN + 10; i++) {
            const t0 = performance.now();
            const r = await t.engine.evaluate({ graph: { ...c.graph }, node: 'o', seconds: frame / 30, playing: true });
            await t.gpu.device.queue.onSubmittedWorkDone();
            expect([...r.errors.values()]).toEqual([]);
            if (i === 9) draws = 0; // the first pictures fill the history
            if (i >= 10) ms += performance.now() - t0;
            frame += p.step(i);
          }
          console.log(`${c.name} | ${p.name} | ${mode} | ${(draws / SHOWN).toFixed(2)} source draws/frame | ${(ms / SHOWN).toFixed(1)} ms/frame`);
          t.engine.resetState();
        }
      }
    }
  }, 900000);
});
