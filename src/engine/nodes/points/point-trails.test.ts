import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { buildTrails, matchPoints, thinTrails, trailSamples, MAX_TRAIL_POINTS } from '../../lib/points-trails';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';

const FPS = 24;
const project = { duration: 4, fps: FPS, loop: false };
const looped = { duration: 4, fps: FPS, loop: true };

/** A test source of three points that move: point k sits at x = frame/10, y = k. `mode` changes what else happens. */
const mover = defineNode({
  id: 'trail-mover',
  title: 'Trail mover',
  category: 'input',
  description: 'Test source: three points that move.',
  keywords: [],
  inputs: {},
  outputs: { points: { type: 'points' } },
  params: {
    mode: { type: 'string', default: 'plain' },
    still: { type: 'bool', default: false },
  },
  render(ctx) {
    // a source that stands still must not read the clock, or the node would think it moves
    const mode = ctx.params.mode;
    const total = ctx.params.still ? 1 : Math.round(ctx.time.duration * ctx.time.fps);
    const f = ctx.params.still ? 0 : Math.round(ctx.time.seconds * ctx.time.fps) % (mode === 'loop' ? total : 1e9);
    // 'shuffled': odd frames list the points the other way round (ids tell which is which); 'born': a new point appears every 10 frames
    const n = mode === 'born' ? Math.min(3, 1 + Math.floor(f / 10)) : 3;
    const order = Array.from({ length: n }, (_, k) => k);
    if (mode === 'shuffled' && f % 2) order.reverse();
    const P = new Float32Array(n * 3), id = new Float32Array(n), size = new Float32Array(n).fill(0.1), Cd = new Float32Array(n * 4);
    order.forEach((k, slot) => {
      // 'loop': one whole circle per project, so the last frame flows into the first
      const x = mode === 'loop' ? Math.cos((2 * Math.PI * f) / total) : f / 10;
      const y = mode === 'loop' ? Math.sin((2 * Math.PI * f) / total) + k : k;
      P.set([x, y, 0], slot * 3);
      id[slot] = 100 + k;
      Cd.set([k / 2, 1 - k / 2, 0.5, 1], slot * 4);
      if (mode === 'dies' && k === 2 && f >= 20) size[slot] = 0;
    });
    const attrs: PointsValue['attrs'] = { size: { size: 1, data: size }, Cd: { size: 4, data: Cd } };
    if (mode !== 'noid') attrs.id = { size: 1, data: id };
    return { points: { kind: 'points', count: n, P, attrs } as PointsValue };
  },
});

const run = async (params: Record<string, unknown>, seconds: number, src: Record<string, unknown> = {}, proj: Record<string, unknown> = project) => {
  const t = await harness([mover]);
  const out = await t.run('point-trails', params, { points: { node: 'trail-mover', params: src } }, { seconds, project: proj });
  return out as unknown as { points: PointsValue; image: unknown; model: { parts: { mesh: { triangleCount: number } }[] } };
};
const at = (v: PointsValue, i: number) => Array.from(v.P.slice(i * 3, i * 3 + 3));

describe('point-trails maths', () => {
  const pts = (P: number[], extra: PointsValue['attrs'] = {}): PointsValue => ({ kind: 'points', count: P.length / 3, P: new Float32Array(P), attrs: extra });

  it('matches by id, even when the order changed, and by number without ids', () => {
    const a = pts([0, 0, 0, 1, 0, 0, 2, 0, 0], { id: { size: 1, data: new Float32Array([7, 8, 9]) } });
    const b = pts([2, 0, 0, 0, 0, 0], { id: { size: 1, data: new Float32Array([9, 7]) } });
    expect(Array.from(matchPoints(a, b))).toEqual([1, -1, 0]);
    const big = pts([5, 5, 5], { id: { size: 1, data: new Float32Array([123456789.5]) } });
    expect(Array.from(matchPoints(big, big))).toEqual([0]);
    expect(Array.from(matchPoints(pts([0, 0, 0, 1, 1, 1]), pts([0, 0, 0])))).toEqual([0, -1]);
  });

  it('trail points: counts, ages 0..1, original values, id shared, speed', () => {
    const f = (x: number) => pts([x, 0, 0], { Cd: { size: 4, data: new Float32Array([x, 0, 0, 1]) } });
    const r = buildTrails([f(4), f(3), f(2), f(1)], { fps: 10, step: 1, samples: 3, fade: false });
    expect(r.heads).toBe(1);
    expect(r.tail).toBe(3);
    expect(r.points.count).toBe(4);
    expect(Array.from(r.points.P)).toEqual([4, 0, 0, 3, 0, 0, 2, 0, 0, 1, 0, 0]);
    expect(Array.from(r.points.attrs.age.data).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.333, 0.667, 1]);
    expect(Array.from(r.points.attrs.Cd.data.filter((_, i) => i % 4 === 0))).toEqual([4, 3, 2, 1]);
    expect(Array.from(r.points.attrs.v.data.slice(0, 3))).toEqual([10, 0, 0]);
    expect(Array.from(r.pairs)).toEqual([0, 1, 1, 2, 2, 3]);
    expect(Array.from(r.points.attrs.id.data)).toEqual([0, 0, 0, 0]);
  });

  it('a trail ends where the point was not alive, was not there, or was born again', () => {
    const mk = (x: number, size: number, age: number, id = 1) => pts([x, 0, 0], { size: { size: 1, data: new Float32Array([size]) }, age: { size: 1, data: new Float32Array([age]) }, id: { size: 1, data: new Float32Array([id]) } });
    // age 0.5 -> 0.4 -> 0.3 -> 5 (older, larger: a different life that ended there)
    const r = buildTrails([mk(4, 1, 0.5), mk(3, 1, 0.4), mk(2, 1, 5), mk(1, 1, 0.1)], { fps: 10, step: 1, samples: 3, fade: false });
    expect(r.tail).toBe(1);
    expect(buildTrails([mk(4, 1, 0), mk(3, 0, 0)], { fps: 10, step: 1, samples: 1, fade: false }).tail).toBe(0);
    expect(buildTrails([mk(4, 0, 0), mk(3, 1, 0)], { fps: 10, step: 1, samples: 1, fade: false }).tail).toBe(0);
    expect(buildTrails([mk(4, 1, 0, 1), mk(3, 1, 0, 2)], { fps: 10, step: 1, samples: 1, fade: false }).tail).toBe(0);
    expect(buildTrails([mk(4, 1, 0), null], { fps: 10, step: 1, samples: 1, fade: false }).tail).toBe(0);
  });

  it('fade makes the tail points smaller; long tails on very many points are cut; lines can be thinned by whole trails', () => {
    const f = (x: number) => pts([x, 0, 0, x, 1, 0], { size: { size: 1, data: new Float32Array([1, 1]) } });
    const r = buildTrails([f(2), f(1)], { fps: 10, step: 1, samples: 1, fade: true });
    expect(Array.from(r.points.attrs.size.data).map((v) => Math.round(v * 100) / 100)).toEqual([1, 1, 0.2, 0.2]);
    expect(trailSamples(10, 50)).toBe(50);
    expect(trailSamples(200_000, 10)).toBe(Math.floor(MAX_TRAIL_POINTS / 200_000) - 1);
    expect(trailSamples(MAX_TRAIL_POINTS * 2, 10)).toBe(0);
    expect(trailSamples(10, 9999)).toBe(120);
    expect(thinTrails(r, 100)).toBe(r.pairs);
    expect(thinTrails(r, 1).length).toBe(2);
  });
});

describe('point-trails node', () => {
  it('Length in frames: that many earlier moments, ages 0..1 from the head, head speed from the last step', async () => {
    const r = await run({ length: 5 }, 20 / FPS);
    const v = r.points;
    expect(v.count).toBe(3 + 3 * 5);
    // the first three are the points as they are now (frame 20)
    expect(at(v, 0)).toEqual([expect.closeTo(2, 5), 0, 0]);
    expect(v.attrs.age.data[0]).toBe(0);
    // one step back is frame 19: x = 1.9
    expect(at(v, 3)[0]).toBeCloseTo(1.9, 5);
    expect(v.attrs.age.data[3]).toBeCloseTo(0.2, 5);
    expect(v.attrs.age.data[v.count - 1]).toBeCloseTo(1, 5);
    expect(at(v, v.count - 1)[0]).toBeCloseTo(1.5, 5);
    // 0.1 per frame at 24 frames per second
    expect(v.attrs.v.data[0]).toBeCloseTo(2.4, 4);
    // each trail point has the colour of its own point
    expect(v.attrs.Cd.data[3 * 4 + 0]).toBeCloseTo(0, 5);
    expect(v.attrs.Cd.data[4 * 4 + 0]).toBeCloseTo(0.5, 5);
    // the lines come out as a 3D model and a picture
    expect(r.model.parts).toHaveLength(1);
    expect(r.model.parts[0].mesh.triangleCount).toBe(3 * 5 * 6);
    expect(r.image).toBeTruthy();
  });

  it('is shorter at the start of the project (nothing before frame 0) and a longer Length changes nothing there', async () => {
    const r = await run({ length: 8 }, 3 / FPS);
    expect(r.points.count).toBe(3 + 3 * 3);
    const a = await run({ length: 30 }, 3 / FPS);
    expect(Array.from(a.points.P)).toEqual(Array.from(r.points.P));
    expect((await run({ length: 8 }, 0)).points.count).toBe(3);
  });

  it('follows points by id when the list is shuffled from frame to frame', async () => {
    const r = await run({ length: 4 }, 20 / FPS, { mode: 'shuffled' });
    const v = r.points;
    const idOf = (i: number) => v.attrs.id.data[i];
    for (let i = 3; i < v.count; i++) {
      // every trail point is at the height (y) its own point flies at
      expect(v.P[i * 3 + 1]).toBe(idOf(i) - 100);
    }
    // the trail x values go back in time
    const first = Array.from({ length: v.count }, (_, i) => i).filter((i) => idOf(i) === 101).map((i) => v.P[i * 3]);
    expect(first.map((x) => Math.round(x * 10) / 10)).toEqual([2, 1.9, 1.8, 1.7, 1.6]);
  });

  it('without ids the points are followed by their number', async () => {
    const r = await run({ length: 2 }, 20 / FPS, { mode: 'noid' });
    expect(r.points.count).toBe(9);
    expect(r.points.P[3 * 3 + 1]).toBe(0);
  });

  it('a point that dies stops leaving a trail; one that is born later has a short one', async () => {
    const dies = await run({ length: 5 }, 22 / FPS, { mode: 'dies' });
    // frame 22: point 2 is dead (size 0): no trail for it; the other two have 5 samples each
    expect(dies.points.count).toBe(3 + 2 * 5);
    const born = await run({ length: 12 }, 25 / FPS, { mode: 'born' });
    // frame 25: points born at frames 0, 10, 20 -> trails of 12, 12 and 5 steps
    expect(born.points.count).toBe(3 + 12 + 12 + 5);
  });

  it('points that stand still leave no trail', async () => {
    const r = await run({ length: 6 }, 30 / FPS, { still: true });
    expect(r.points.count).toBe(3);
    expect(r.image).toBeTruthy();
    expect(r.model.parts).toHaveLength(0);
  });

  it('Frames apart takes every n-th frame over the same stretch of time', async () => {
    const r = await run({ length: 4, step: 3 }, 30 / FPS);
    expect(r.points.count).toBe(3 + 3 * 4);
    expect(r.points.P[3 * 3]).toBeCloseTo(2.7, 5);
    expect(r.points.attrs.v.data[0]).toBeCloseTo(2.4, 4);
  });

  it('loops cleanly: the trail at frame 0 reaches back over the end of the loop, and the loop end equals the start', async () => {
    const total = 4 * FPS;
    const a = await run({ length: 6 }, 0, { mode: 'loop' }, looped);
    const b = await run({ length: 6 }, 4, { mode: 'loop' }, looped);
    expect(Array.from(b.points.P)).toEqual(Array.from(a.points.P));
    expect(a.points.count).toBe(3 + 18);
    // one sample back from frame 0 is the last frame of the loop
    const f = total - 1;
    expect(a.points.P[3 * 3]).toBeCloseTo(Math.cos((2 * Math.PI * f) / total), 4);
    // the same maths from a step in the middle of the loop is just as smooth: the seam step is the same size as any other step
    const step = (v: PointsValue) => Math.hypot(v.P[0] - v.P[9], v.P[1] - v.P[10]);
    const mid = await run({ length: 6 }, 30 / FPS, { mode: 'loop' }, looped);
    expect(step(a.points)).toBeCloseTo(step(mid.points), 4);
  });
});

describe('point-trails after Simulate Points', () => {
  it('a fountain gets tails: trail points exist for points that are alive and the sim is pulled at earlier frames', async () => {
    const t = await harness();
    const sim = { node: 'simulate-points', params: { rate: 4000, life: 1, maxPoints: 5000 } };
    const t0 = performance.now();
    const out = (await t.run('point-trails', { length: 6 }, { points: sim as never }, { seconds: 20 / FPS, project })) as { points: PointsValue };
    const ms = performance.now() - t0;
    const v = out.points;
    console.log(`trails on a 5000 point fountain: ${v.count} points in ${ms.toFixed(0)} ms`);
    expect(v.count).toBeGreaterThan(5000);
    expect(v.count).toBeLessThanOrEqual(5000 * 7);
    // a point and its trail: the older sample is not far from the newer one (a fountain moves a few units per second)
    const first = v.attrs.age.data.findIndex((a) => a > 0);
    expect(first).toBeGreaterThanOrEqual(5000);
    let near = 0;
    for (let i = 5000; i < Math.min(v.count, 6000); i++) if (Math.hypot(v.P[i * 3] - v.P[(i % 5000) * 3], v.P[i * 3 + 1] - v.P[(i % 5000) * 3 + 1], v.P[i * 3 + 2] - v.P[(i % 5000) * 3 + 2]) < 1.5) near++;
    expect(near).toBeGreaterThan(500);
  });
});
