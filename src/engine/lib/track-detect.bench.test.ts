import { describe, it } from 'vitest';
import { harness } from '../testing';
import { squaresSource, TestGraph } from './track-testutil';

/** Gated: `FINDER_BENCH=1`. Plays 40 ms apart on the real clock; 'final' frames behave like the old always-wait code. */
describe.skipIf(!process.env.FINDER_BENCH)('finder frame cost', () => {
  it('ms per frame and read-back wait, live vs exact', async () => {
    const t = await harness([squaresSource('bench-sq', 256, (f) => [{ cx: 0.2 + 0.01 * (f % 50), cy: 0.5, hs: 0.1, color: [255, 255, 255] }])]);
    for (const node of ['detect-blobs', 'detect-color', 'detect-motion']) {
      const g = new TestGraph(t, { width: 256, height: 256, fps: 25, duration: 30 });
      const s = g.add('bench-sq');
      const d = g.add(node, node === 'detect-color' ? { color: [1, 1, 1], tolerance: 0.3 } : {});
      g.wire(s, 'image', d, 'image');
      for (const quality of ['final', 'preview'] as const) {
        const N = 60;
        const gpu = t.gpu as unknown as { readWaitMs: number };
        const w0 = gpu.readWaitMs;
        let busy = 0;
        for (let f = 0; f < N; f++) {
          const a = performance.now();
          // the 'live(after)' rows are a camera: stamped with a new liveTick each frame (a video file would be exact now)
          const doc = quality === 'final' ? g.graph : { ...g.graph, nodes: g.graph.nodes.map((n) => (n.id === s ? { ...n, params: { ...n.params, liveTick: String(f + 1) } } : n)) };
          await t.evalGraph(doc, d, { seconds: f / 25 + (quality === 'final' ? 3 : 0), port: 'regions', quality });
          busy += performance.now() - a;
          const rest = 40 - (performance.now() - a);
          if (rest > 0) await new Promise((r) => setTimeout(r, rest));
        }
        console.log(`BENCH ${node} ${quality === 'final' ? 'exact(before)' : 'live(after)'}: ${(busy / N).toFixed(2)} ms/frame, read wait counted ${((gpu.readWaitMs - w0) / N).toFixed(2)} ms/frame`);
      }
    }
  }, 120000);
});
