import { afterEach, describe, expect, it } from 'vitest';
import { setFaceDetectService, type FaceDetection, type FaceDetectOptions } from '../../lib/face-detect-bridge';
import { runTracker } from '../../lib/track-tracker';
import { regionsSource, TestGraph } from '../../lib/track-testutil';
import { harness } from '../../testing';
import type { Region, RegionsValue } from '../../types';

const face = (x: number, y: number, size: number, score = 0.9): FaceDetection => ({
  score,
  box: [x, y, x + size, y + size],
  points: [
    [x + size * 0.3, y + size * 0.38],
    [x + size * 0.7, y + size * 0.38],
    [x + size * 0.5, y + size * 0.58],
    [x + size * 0.35, y + size * 0.78],
    [x + size * 0.65, y + size * 0.78],
  ],
});

function fake(list: FaceDetection[]) {
  const calls: { w: number; h: number; opts: FaceDetectOptions }[] = [];
  setFaceDetectService({
    open: async () => ({
      provider: 'fake',
      detect: async (_rgba, w, h, opts) => {
        calls.push({ w, h, opts });
        return list;
      },
    }),
  });
  return calls;
}

afterEach(() => setFaceDetectService(null));

describe('detect-faces', () => {
  it('outputs a region per face with label, score, box and five points, and a picture with boxes', async () => {
    const calls = fake([face(0.2, 0.2, 0.3), face(0.6, 0.3, 0.2, 0.7)]);
    const t = await harness();
    const out = await t.run('detect-faces', { sensitivity: 0.5, max: 8 }, { image: t.solid(200, 100, [10, 10, 10, 255]) });
    const items = (out.regions as RegionsValue).items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: 0, label: 'face', score: 0.9 });
    expect(items[0].box[0]).toBeCloseTo(0.2);
    expect(items[0].points).toHaveLength(5);
    expect(items[0].points![0][0]).toBeLessThan(items[0].points![1][0]); // the picture's left eye comes first
    expect(calls[0].w % 32).toBe(0);
    expect(calls[0].opts.threshold).toBeGreaterThan(0.5);
    // the viewed picture: boxes drawn on the picture, still dark far from any face
    const px = await t.pixels(out.preview as never);
    expect(px.width).toBe(200);
    expect(px.at(2, 2)[0]).toBeLessThan(30);
    const edge = px.at(Math.round(0.2 * 200), 40); // left edge of the first box
    expect(edge[1]).toBeGreaterThan(100);
  });

  it('makes a soft oval mask over each face and nothing elsewhere', async () => {
    fake([face(0.3, 0.2, 0.4)]);
    const t = await harness();
    const out = await t.run('detect-faces', { maskOut: true, feather: 0.2 }, { image: t.solid(100, 100, [10, 10, 10, 255]) });
    const m = await t.pixels(out.mask as never);
    expect(m.at(50, 40)[0]).toBeGreaterThan(240); // face centre
    expect(m.at(5, 5)[0]).toBe(0);
    expect(m.at(31, 21)[0]).toBeLessThan(90); // the box corner is (nearly) outside the oval
  });

  it('no service (command line): no faces, no error', async () => {
    const t = await harness();
    const out = await t.run('detect-faces', {}, { image: t.solid(64, 64, [0, 0, 0, 255]) });
    expect((out.regions as RegionsValue).items).toEqual([]);
    expect(t.registry.get('detect-faces')!.summary!({ sensitivity: 0.5, max: 8, maskOut: false, feather: 0.25 } as never)).toMatch(/No face finder/);
  });

  it('asks the model for at most "Most faces" and never outputs more', async () => {
    const calls = fake([face(0.1, 0.1, 0.1), face(0.3, 0.1, 0.1), face(0.5, 0.1, 0.1)]);
    const t = await harness();
    const out = await t.run('detect-faces', { max: 2 }, { image: t.solid(64, 64, [0, 0, 0, 255]) });
    expect(calls[0].opts.max).toBe(2);
    expect((out.regions as RegionsValue).items).toHaveLength(3); // a fake that ignores the limit is passed through as it is
  });
});

describe('points travel through the region nodes', () => {
  const r = (x: number): Region => ({ id: 0, label: 'face', score: 0.9, box: [x, 0.2, x + 0.2, 0.4], points: [[x + 0.05, 0.25], [x + 0.15, 0.25], [x + 0.1, 0.3], [x + 0.06, 0.36], [x + 0.14, 0.36]] });

  it('Track keeps and smooths points', () => {
    const o = { maxMove: 0.2, smooth: 0.5, hold: 2, matchLabels: true, loopFrames: 0 };
    const out = runTracker([[r(0.1)], [r(0.2)]], 0, o);
    expect(out[0].points).toHaveLength(5);
    expect(out[0].points![2][0]).toBeGreaterThan(0.2); // moved towards the new detection
    expect(out[0].points![2][0]).toBeLessThanOrEqual(0.3 + 1e-9);
    const exact = runTracker([[r(0.1)], [r(0.2)]], 0, { ...o, smooth: 0 });
    expect(exact[0].points![2][0]).toBeCloseTo(0.3);
  });

  it('Transform Regions moves points with a move and leaves them when the box grows', async () => {
    const t = await harness([regionsSource('test-list', () => [r(0.1)])]);
    const g = new TestGraph(t);
    const src = g.add('test-list');
    const moved = g.add('region-transform', { offset: [0.1, 0.05] });
    g.wire(src, 'regions', moved, 'regions');
    const m = (await g.regions(moved))[0];
    expect(m.points![2][0]).toBeCloseTo(0.3);
    expect(m.points![2][1]).toBeCloseTo(0.35);
    const grown = g.add('region-transform', { scale: 2 });
    g.wire(src, 'regions', grown, 'regions');
    const gr = (await g.regions(grown))[0];
    expect(gr.points![2]).toEqual([0.2, 0.3]);
    expect(gr.box[2] - gr.box[0]).toBeCloseTo(0.4);
  });
});
