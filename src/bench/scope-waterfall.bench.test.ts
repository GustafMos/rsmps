/**
 * "Scope Waterfall" playback bench (docs/SPEED.md). WATERFALL_BENCH=1 VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json
 *   npx vitest run src/bench/scope-waterfall.bench.test.ts
 *
 * The graph of the bug report: Media In (Sound) -> Oscilloscope -> Infinite Zoom (16 levels, 2 frames older per level) -> Feedback
 * (Live trail) -> Merge over Media In's picture -> Image Out. The video is a generated gradient (Host.assetFrame answers a texture and
 * counts the decodes), the sound signal is a per-frame value kept like the app's SignalHistory (first write of a frame wins, a frame
 * nobody drew answers with the latest one before it). Prints, per evaluated frame: ms, passes (queue batches) and the nodes that
 * rendered (cache hits are absent). Lavapipe is software drawing: the counts are exact, the ms only relative.
 */
import { describe, expect, it } from 'vitest';
import { harness, renderedNodes } from '../engine/testing';
import type { Host, ImageValue } from '../engine/types';
import { DEFAULT_PROJECT, type GraphDoc } from '../engine/types';
import { SignalHistory } from '../io/signals';

const W = Number(process.env.WATERFALL_W) || 1280;
const H = Math.round((W * 9) / 16);
const FPS = 24;
const DURATION = 32; // 768 frames, like the report

function graphOf(opts: { loop: boolean; keepGoing: boolean }): GraphDoc {
  const g: GraphDoc = {
    schema: 'rsmps/graph',
    version: 2,
    name: 'Scope Waterfall',
    project: { ...DEFAULT_PROJECT, width: W, height: H, fps: FPS, duration: DURATION, loop: opts.loop, keepGoing: opts.keepGoing },
    nodes: [
      { id: 'media', type: 'media-in', x: 0, y: 0, params: { assets: ['vid'] } },
      { id: 'scope', type: 'oscilloscope', x: 0, y: 0, params: { background: [0, 0, 0, 0], gain: -10, window: 30, thickness: 3, glow: 0.8 } },
      { id: 'stack', type: 'infinite-zoom', x: 0, y: 0, params: { scale: 0.92, centre: [0.5, 0.465], levels: 16, delay: 2, fade: 0.05, hueStep: 4, dissolve: 0.05 } },
      { id: 'fb', type: 'feedback', x: 0, y: 0, params: { live: true } },
      { id: 'comp', type: 'merge', x: 0, y: 0, params: { mode: 'normal' } },
      { id: 'out', type: 'image-out', x: 0, y: 0, params: {} },
    ],
    edges: [
      { id: 'e1', from: { node: 'media', port: 'audio' }, to: { node: 'scope', port: 'audio' } },
      { id: 'e2', from: { node: 'scope', port: 'image' }, to: { node: 'stack', port: 'image' } },
      { id: 'e3', from: { node: 'stack', port: 'image' }, to: { node: 'fb', port: 'image' } },
      { id: 'e4', from: { node: 'media', port: 'image' }, to: { node: 'comp', port: 'background' } },
      { id: 'e5', from: { node: 'fb', port: 'image' }, to: { node: 'comp', port: 'foreground' } },
      { id: 'e6', from: { node: 'comp', port: 'image' }, to: { node: 'out', port: 'image' } },
    ],
  };
  return g;
}

describe('scope waterfall bench', () => {
  it.skipIf(process.env.WATERFALL_BENCH !== '1')('prints what each frame costs', async () => {
    const hist = new Map<string, SignalHistory>();
    let decodes = 0;
    const decodeLog: number[] = [];
    let pic: ImageValue | null = null;
    const host: Host = {
      assetInfo: (id) => (id === 'vid' ? { id, name: 'vid.mp4', kind: 'video', width: W, height: H, duration: 20, fps: 30, hasAudio: true } : null),
      assetFrame: async (_id, seconds) => {
        decodes++;
        if (process.env.WATERFALL_DECODES) decodeLog.push(Math.round(seconds * 30));
        return { texture: pic!.texture, width: pic!.width, height: pic!.height };
      },
      signal: (nodeId, name, seconds) => {
        const key = `${nodeId}/${name}`;
        let h = hist.get(key);
        if (!h) hist.set(key, (h = new SignalHistory()));
        const f = Math.round(seconds * FPS);
        // like the live router: the present frame is measured now, a past one is looked up
        if (f >= h.newest) h.record(f, Math.sin(f * 0.37 + name.length) * 0.5);
        return h.nearest(f) ?? 0;
      },
    };
    const t = await harness([], host);
    pic = t.fromFn(W, H, (x, y) => [(x / W) * 255, (y / H) * 255, 128, 255]);

    const passes = () => t.gpu.stats().objects.submits;
    type Row = { f: number; ms: number; passes: number; nodes: string[]; decodes: number };
    const run = async (label: string, frames: number[], g: GraphDoc, quality: 'preview' | 'final' = 'preview', playing = false): Promise<Row[]> => {
      const rows: Row[] = [];
      for (const f of frames) {
        const p0 = passes();
        const d0 = decodes;
        decodeLog.length = 0;
        const t0 = performance.now();
        const r = await t.engine.evaluate({ graph: g, node: 'out', seconds: f / FPS, quality, playing });
        await t.gpu.device.queue.onSubmittedWorkDone();
        const ms = performance.now() - t0;
        const err = [...r.errors.entries()];
        if (err.length) throw new Error(JSON.stringify(err));
        if (process.env.WATERFALL_DECODES && f % 12 === 0) console.log(`   decoded video frames at ${f}: ${decodeLog.join(',')}`);
        rows.push({ f, ms, passes: passes() - p0, nodes: renderedNodes(r), decodes: decodes - d0 });
      }
      const counts = new Map<string, number>();
      for (const r of rows) for (const n of r.nodes) counts.set(n, (counts.get(n) ?? 0) + 1);
      const steady = rows.slice(Math.min(10, rows.length - 1));
      const avg = (k: 'ms' | 'passes' | 'decodes') => (steady.reduce((a, r) => a + r[k], 0) / steady.length).toFixed(1);
      console.log(
        `[${label}] ${rows.length} frames: ${avg('ms')} ms, ${avg('passes')} passes, ${avg('decodes')} decodes per frame (after the first 10); node renders per frame: ` +
          [...counts].map(([n, c]) => `${n} ${(c / rows.length).toFixed(2)}`).join(', '),
      );
      if (process.env.WATERFALL_ROWS) for (const r of rows.slice(-6)) console.log(`   frame ${r.f}: ${r.ms.toFixed(0)} ms, ${r.passes} passes, ${r.decodes} decodes, ${r.nodes.join(',')}`);
      return rows;
    };

    const loopGraph = graphOf({ loop: true, keepGoing: false });
    const seq = (from: number, n: number, step = 1) => Array.from({ length: n }, (_, i) => from + i * step);
    const reset = () => {
      t.engine.clear();
      hist.clear();
    };
    const go = process.env.WATERFALL_BEFORE ? [false] : [false, true];
    let fin: Row[] = [];
    let fin2: Row[] = [];
    for (const playing of go) {
      const tag = playing ? 'playing' : 'paused/exact';
      reset();
      await run(`1 every frame, ${tag}`, seq(0, 60), loopGraph, 'preview', playing);
      reset();
      await run(`2 every 3rd frame, ${tag}`, seq(0, 60, 3), loopGraph, 'preview', playing);
      // (4) one final-quality frame after (2), then the same frame again
      fin = await run(`4 final quality after (2), ${tag}`, [177], loopGraph, 'final');
      fin2 = await run(`4b final quality again`, [177], loopGraph, 'final');
      const goGraph = graphOf({ loop: false, keepGoing: true });
      const past = DURATION * FPS + 15;
      reset();
      await run(`3a keep going, every frame, ${tag}`, seq(past, 40), goGraph, 'preview', playing);
      reset();
      await run(`3b keep going, every 3rd frame, ${tag}`, seq(past, 60, 3), goGraph, 'preview', playing);
    }
    expect(fin.length + fin2.length).toBe(2);
  }, 900000);
});
