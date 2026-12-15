import { describe, expect, it } from 'vitest';
import { renderAudioOffline } from '../../audio/offline';
import { SR, audioRegistry, getDef, makeGraph, runKernel } from '../../audio/testing';
import type { OutlinePathData } from '../../audio/types';
import { harness } from '../../testing';
import { createGraph } from '../../graph';
import { pointsToGpu } from '../../lib/points-gpu';
import type { GraphDoc, Host, PointsValue } from '../../types';
import def, { pointsToPath } from './points-to-sound.node';

const pts = (xy: number[]): PointsValue => {
  const P = new Float32Array((xy.length / 2) * 3);
  for (let i = 0; i < xy.length / 2; i++) {
    P[i * 3] = xy[i * 2];
    P[i * 3 + 1] = xy[i * 2 + 1];
  }
  return { kind: 'points', count: xy.length / 2, P, attrs: {} };
};

describe('points-to-sound, the drawing', () => {
  it('is a sound source that the host evaluates itself, and shares the Outlines to Sound kernel', () => {
    const d = getDef('points-to-sound');
    expect(d.pictureTap).toBe(true);
    expect(d.audio).toBe(getDef('outlines-to-sound').audio);
    expect(d.inputs.points.type).toBe('points');
    expect(d.outputs.audio.type).toBe('audio');
    expect(d.summary!({ speed: 110 } as never, new Set())).toBe('Wire points in');
  });

  it('keeps the order of the points and fills the scope when Fill the scope is on', () => {
    const path = pointsToPath(pts([10, 0, 12, 0, 12, 4, 10, 4]), true, 2);
    expect(Array.from(path.points)).toEqual([-0.5, -1, 0.5, -1, 0.5, 1, -0.5, 1]); // (the longest side runs -1..1, the shape keeps its proportions)
    expect(Array.from(path.jump)).toEqual([0, 0, 0, 0]);
    expect(path.drawLength).toBeCloseTo(4, 5);
  });

  it('keeps the scene size when it is off: Scene reach from the middle is full scale, and the rest is clipped', () => {
    const path = pointsToPath(pts([0, 0, 1, 0, 4, 0]), false, 2);
    expect(Array.from(path.points)).toEqual([0, 0, 0.5, 0, 1, 0]);
  });

  it('marks a step much longer than the usual one as a jump, so strokes are not joined', () => {
    const path = pointsToPath(pts([0, 0, 0.1, 0, 0.2, 0, 5, 0, 5.1, 0, 5.2, 0]), false, 10);
    expect(Array.from(path.jump)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(path.jumpLength).toBeGreaterThan(0.4);
  });

  it('no points is an empty drawing, a lot of points are thinned to fit, and bad numbers do not get through', () => {
    expect(pointsToPath(pts([]), true, 2).points.length).toBe(0);
    const many = new Array(20000).fill(0).map((_, i) => (i % 2 ? Math.cos(i) : Math.sin(i)));
    expect(pointsToPath(pts(many), true, 2).points.length).toBeLessThanOrEqual(4096 * 2);
    const bad = pointsToPath(pts([NaN, Infinity, 1, 1]), false, 2);
    expect(Array.from(bad.points).every(Number.isFinite)).toBe(true);
  });
});

describe('points-to-sound, the sound', () => {
  const square = pointsToPath(pts([-1, -1, 1, -1, 1, 1, -1, 1]), true, 2);

  it('plays the drawing: left = x, right = y, Volume scales it, and Pitch is how many draws a second', () => {
    const r = runKernel(def as never, { params: { speed: 100, size: 0.5 }, frames: SR / 5, path: square });
    const [l, rr] = r.out.audio;
    for (let i = 0; i < l.length; i += 5) expect(Math.max(Math.abs(l[i]), Math.abs(rr[i]))).toBeCloseTo(0.5, 1);
    // 100 draws a second: the beam is back at the start every 480 samples
    expect(l[480]).toBeCloseTo(l[0], 1);
    expect(Math.hypot(l[240] - l[0], rr[240] - rr[0])).toBeGreaterThan(0.5);
  });

  it('is silent with no drawing', () => {
    const r = runKernel(def as never, { frames: 4800, params: {} });
    expect(Math.max(...r.out.audio[0].map(Math.abs))).toBe(0);
  });

  it('an export plays the drawing of each video frame, the same every time', async () => {
    const g = makeGraph({ nodes: [{ id: 'p', type: 'points-to-sound', params: { speed: 50, size: 1 } }, { id: 'out', type: 'audio-out' }], edges: ['p.audio -> out.audio'] }, { fps: 24, duration: 1 });
    const paths = (_: string, frame: number): OutlinePathData => (frame < 12 ? square : pointsToPath(pts([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]), false, 1));
    const go = () => renderAudioOffline(g, audioRegistry(), async () => null, { duration: 1, loop: false, fps: 24, paths });
    const a = (await go())!;
    const b = (await go())!;
    expect(Array.from(a.channels[0])).toEqual(Array.from(b.channels[0]));
    expect(Math.max(...Array.from(a.channels[0].subarray(4000, 6000)).map(Math.abs))).toBeGreaterThan(0.3);
  });
});

describe('points-to-sound, picture side', () => {
  it('hands the drawing of the wired points to the host under its own id', { timeout: 120_000 }, async (ctx) => {
    const got: { id: string; path: OutlinePathData }[] = [];
    const host = { publishPath: (id: string, path: OutlinePathData) => got.push({ id, path }) } as unknown as Host;
    const t = await harness([], host).catch(() => null);
    if (!t) return ctx.skip();
    const g = createGraph('t');
    const doc: GraphDoc = {
      ...g,
      nodes: [
        { id: 'p', type: 'to-points', x: 0, y: 0, params: {} },
        { id: 's', type: 'points-to-sound', x: 100, y: 0, params: {} },
      ],
      edges: [{ id: 'e', from: { node: 'p', port: 'points' }, to: { node: 's', port: 'points' } }],
    };
    await t.evalGraph(doc, 's', { port: 'audio' });
    expect(got.length).toBe(1);
    expect(got[0].id).toBe('s');
    expect(got[0].path.points.length).toBe(2000 * 2); // the ball of 2000 points
  });

  it('plays points that live only on the graphics card (a simulation): their positions are read back', { timeout: 120_000 }, async (ctx) => {
    const got: OutlinePathData[] = [];
    const host = { publishPath: (_id: string, path: OutlinePathData) => got.push(path) } as unknown as Host;
    let current: PointsValue = pts([-1, -1, 1, -1, 1, 1, -1, 1]);
    const source = {
      id: 'test-gpu-points',
      title: 'Test points',
      category: 'points',
      description: 'Test source: points that are only on the graphics card.',
      keywords: [],
      inputs: {},
      outputs: { out: { type: 'points' } },
      params: { rev: { type: 'number', default: 0, min: 0, max: 99 } },
      render: (c: { gpu: Parameters<typeof pointsToGpu>[0] }) => ({ out: { ...pointsToGpu(c.gpu, current), P: new Float32Array(0), attrs: {} } }),
    };
    const t = await harness([source as never], host).catch(() => null);
    if (!t) return ctx.skip();
    const g = createGraph('t');
    const doc: GraphDoc = {
      ...g,
      nodes: [
        { id: 'p', type: 'test-gpu-points', x: 0, y: 0, params: {} },
        { id: 's', type: 'points-to-sound', x: 100, y: 0, params: { fit: false, reach: 2 } },
      ],
      edges: [{ id: 'e', from: { node: 'p', port: 'out' }, to: { node: 's', port: 'points' } }],
    };
    await t.evalGraph(doc, 's', { port: 'audio' });
    expect(got.length).toBe(1);
    expect(Array.from(got[0].points)).toEqual([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]);
  });
});
