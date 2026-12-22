import { afterEach, describe, expect, it } from 'vitest';
import { setDepthAiService, type DepthAiService } from '../../lib/depth-ai-bridge';
import { setLiveDetectClock } from '../../lib/live-detect';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

afterEach(() => {
  setLiveDetectClock(null);
  setDepthAiService(null);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Call 1: near on the right. Later calls: near on the left, and held back until released. */
function fake(ready = true) {
  const f = { calls: 0, release: () => {} };
  const gate = new Promise<void>((r) => (f.release = r));
  const service: DepthAiService = {
    modelReady: async () => ready,
    open: async () => ({
      provider: 'fake',
      infer: async () => {
        const call = ++f.calls;
        if (call > 1) await gate;
        return { data: Float32Array.from({ length: 32 }, (_, i) => (call === 1 ? i % 8 : 7 - (i % 8))), width: 8, height: 4 };
      },
    }),
  };
  setDepthAiService(service);
  return f;
}

async function scene() {
  const t = await harness();
  let g = createGraph('t');
  g = { ...g, project: { ...g.project, width: 80, height: 40 } };
  const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, {});
  const d = addNode(src.graph, t.registry, 'depth-live', { x: 0, y: 0 }, { edge: 0 });
  g = connect(d.graph, t.registry, { node: src.node.id, port: 'image' }, { node: d.node.id, port: 'image' });
  const at = (seconds: number, quality?: 'preview' | 'final') => t.evalGraph(g, d.node.id, { seconds, port: 'depth', quality });
  /** Right minus left of the depth picture, on the middle row. */
  const slope = async (v: unknown) => {
    const img = v as ImageValue;
    const px = await t.pixels(img);
    const y = Math.floor(img.height / 2);
    return px.at(img.width - 2, y)[0] - px.at(1, y)[0];
  };
  return { t, d, at, slope };
}

describe('depth-live frames', () => {
  it('live frames do not wait for a slow model and show the previous result; final waits for its own frame', async () => {
    let wall = 0;
    setLiveDetectClock(() => (wall += 33));
    const f = fake();
    const s = await scene();
    expect(await s.slope(await s.at(0))).toBeGreaterThan(100);
    expect(await s.slope(await s.at(0.03))).toBeGreaterThan(100); // job 2 starts, the old depth is shown
    expect(await s.slope(await s.at(0.06))).toBeGreaterThan(100); // busy
    await sleep(30);
    expect(f.calls).toBe(2);
    let done = false;
    const fin = s.at(0.09, 'final').then((r) => {
      done = true;
      return r;
    });
    await sleep(60);
    expect(done).toBe(false);
    f.release();
    // its own result, with nothing of the earlier frames blended in
    expect(await s.slope(await fin)).toBeLessThan(-100);
    expect(f.calls).toBe(3);
  });

  it('without the model it shows the quick guess and runs nothing', async () => {
    const f = fake(false);
    const s = await scene();
    const img = await s.at(0) as ImageValue;
    expect([img.width, img.height]).toEqual([80, 40]);
    expect((await s.t.pixels(img)).data[3]).toBe(255);
    expect(f.calls).toBe(0);
  });
});
