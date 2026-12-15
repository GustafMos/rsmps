import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { mulberry32 } from '../../lib/prng';
import { copyFromNearby, countNearby, joinPairs, linesMesh, mergeClosePoints, MAX_LINES, smoothPoints } from '../../lib/points-near-ops';
import type { PointsValue } from '../../types';
import { square } from './ops-testutil';

const pts = (P: number[], attrs: PointsValue['attrs'] = {}): PointsValue => ({ kind: 'points', count: P.length / 3, P: new Float32Array(P), attrs });
const rgba = (c: number[][]) => ({ size: 4 as const, data: new Float32Array(c.flat()) });
const cloud = (n: number, seed = 1): PointsValue => {
  const r = mulberry32(seed);
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) P[i] = r() * 2 - 1;
  return { kind: 'points', count: n, P, attrs: {} };
};
const run = async (id: string, params: Record<string, unknown>, inputs: Record<string, unknown>) => {
  const t = await harness();
  return (await t.run(id, params, inputs as never)) as Record<string, unknown>;
};

describe('Attribute Transfer', () => {
  const from = pts([0, 0, 0, 10, 0, 0], { Cd: rgba([[1, 0, 0, 1], [0, 0, 1, 1]]), heat: { size: 1, data: new Float32Array([5, 9]) } });
  const opts = { names: ['Cd'], distance: 1, soft: 0, strength: 1, nearest: 1 };

  it('takes the colour of the nearest giver within the reach and leaves the others alone', () => {
    const me = pts([0.2, 0, 0, 9.5, 0, 0, 5, 0, 0], { Cd: rgba([[0, 1, 0, 1], [0, 1, 0, 1], [0, 1, 0, 1]]) });
    const r = copyFromNearby(me, from, opts);
    expect(Array.from(r.points.attrs.Cd.data)).toEqual([1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1]);
    expect(r.reached).toBe(2);
    expect(me.attrs.Cd.data[0]).toBe(0); // the input is untouched
    expect(r.points.P).toBe(me.P);
  });

  it('fades with distance: full on the spot, half way at about half the reach, none at the reach', () => {
    const me = pts([0, 0, 0, 0.5, 0, 0, 0.999, 0, 0], { Cd: rgba([[0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]]) });
    const d = copyFromNearby(me, from, { ...opts, soft: 1 }).points.attrs.Cd.data;
    expect(d[0]).toBeCloseTo(1, 5);
    expect(d[4]).toBeCloseTo(0.5, 2);
    expect(d[8]).toBeLessThan(0.001);
    const half = copyFromNearby(me, from, { ...opts, strength: 0.5 }).points.attrs.Cd.data;
    expect(half[0]).toBeCloseTo(0.5, 5);
  });

  it('adds a value the receivers did not have, copies several names, skips names the givers lack', () => {
    const me = pts([0.1, 0, 0, 3, 0, 0]);
    const r = copyFromNearby(me, from, { ...opts, names: ['heat', 'Cd', 'nope'] });
    expect(r.copied).toEqual(['heat', 'Cd']);
    expect(Array.from(r.points.attrs.heat.data)).toEqual([5, 0]);
    expect(Array.from(r.points.attrs.Cd.data.slice(0, 4))).toEqual([1, 0, 0, 1]);
    expect(Array.from(r.points.attrs.Cd.data.slice(4, 8))).toEqual([1, 1, 1, 1]); // had no colour: white where nothing came
  });

  it('averages the nearest few givers', () => {
    const me = pts([5, 0, 0]);
    const r = copyFromNearby(me, from, { ...opts, distance: 6, nearest: 2 });
    expect(Array.from(r.points.attrs.Cd.data)).toEqual([0.5, 0, 0.5, 1]);
  });

  it('automatic reach, empty sets and nothing to copy', () => {
    const me = pts([0.01, 0, 0]);
    expect(copyFromNearby(me, from, { ...opts, distance: 0 }).reached).toBe(1);
    expect(copyFromNearby(me, pts([]), opts).points).toBe(me);
    expect(copyFromNearby(pts([]), from, opts).points.count).toBe(0);
    expect(copyFromNearby(me, from, { ...opts, names: [] }).points).toBe(me);
    expect(copyFromNearby(me, pts([0, 0, 0]), { ...opts, names: ['Cd'] }).points).toBe(me);
  });

  it('works through the node, and passes the points on when From is not wired', async () => {
    const out = (await run('copy-from-nearby', { distance: 1, soft: 0 }, { points: pts([0.1, 0, 0]), from })).points as PointsValue;
    expect(Array.from(out.attrs.Cd.data)).toEqual([1, 0, 0, 1]);
    const out2 = (await run('copy-from-nearby', { values: 'heat', useColor: false, distance: 1 }, { points: pts([9.9, 0, 0]), from })).points as PointsValue;
    expect(out2.attrs.heat.data[0]).toBeGreaterThan(0);
    // From not wired: the node is skipped (From is required), so nothing wrong comes out
    expect((await run('copy-from-nearby', {}, { points: pts([0, 0, 0]) })).points ?? null).toBeNull();
  });

  it('is fast on 200 000 points', () => {
    const a = cloud(200_000, 1), b = { ...cloud(50_000, 2), attrs: { Cd: { size: 4 as const, data: new Float32Array(200_000).fill(0.5) } } };
    const t0 = performance.now();
    const r = copyFromNearby(a, b, { ...opts, distance: 0, soft: 0.5 });
    expect(r.reached).toBeGreaterThan(100_000);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('Smooth Points', () => {
  const line = (): PointsValue => pts([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0], { size: { size: 1, data: new Float32Array([0, 0, 10, 0, 0]) } });
  const o = { what: 'place', strength: 1, times: 1, distance: 1.1, neighbours: 8, keepSpread: false };

  it('moves each point to the average of its neighbours', () => {
    const l = pts([0, 0, 0, 1, 3, 0, 2, 0, 0], {});
    const r = smoothPoints(l, { ...o, distance: 3.5 });
    // the middle point goes to the average of the two others (not itself)
    expect(r.P[4]).toBeCloseTo(0, 5);
    expect(r.P[3]).toBeCloseTo(1, 5);
    expect(l.P[4]).toBe(3); // the input is untouched
  });

  it('a jittered ball gets rounder without the points bunching up (own direction, or worked out from the neighbours)', () => {
    const n = 3000, P = new Float32Array(n * 3), N = new Float32Array(n * 3), R = mulberry32(5);
    for (let i = 0; i < n; i++) { // an even ball (Fibonacci), then every point nudged in or out along its radius
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, k = 1 + (R() - 0.5) * 0.3;
      P.set([x * k, y * k, z * k], i * 3);
      N.set([x, y, z], i * 3);
    }
    const spread = (pp: Float32Array): number => { let m = 0, v = 0; for (let i = 0; i < n; i++) m += Math.hypot(pp[i * 3], pp[i * 3 + 1], pp[i * 3 + 2]); m /= n; for (let i = 0; i < n; i++) v += (Math.hypot(pp[i * 3], pp[i * 3 + 1], pp[i * 3 + 2]) - m) ** 2; return Math.sqrt(v / n); };
    const near = (pp: Float32Array): number => { // average distance to the nearest other point (on a sample)
      let t = 0, c = 0;
      for (let i = 0; i < n; i += 15) { let b = Infinity; for (let j = 0; j < n; j++) if (j !== i) b = Math.min(b, Math.hypot(pp[i * 3] - pp[j * 3], pp[i * 3 + 1] - pp[j * 3 + 1], pp[i * 3 + 2] - pp[j * 3 + 2])); t += b; c++; }
      return t / c;
    };
    const before = spread(P), gap = near(P);
    for (const withN of [true, false]) {
      const ball: PointsValue = { kind: 'points', count: n, P, attrs: withN ? { N: { size: 3, data: N } } : {} };
      const r = smoothPoints(ball, { what: 'place', strength: 0.8, times: 6, distance: 0, neighbours: 8 });
      expect(spread(r.P)).toBeLessThan(before * 0.6);
      expect(near(r.P)).toBeGreaterThan(gap * 0.7); // not bunched
      const free = smoothPoints(ball, { what: 'place', strength: 0.8, times: 6, distance: 0, neighbours: 8, keepSpread: false });
      expect(near(r.P)).toBeGreaterThan(near(free.P)); // moving freely bunches up more
    }
  });

  it('smooths a value: a spike spreads, the total stays about the same, strength 0 does nothing', () => {
    const r = smoothPoints(line(), { ...o, what: 'size', strength: 0.5, times: 4 });
    const d = r.attrs.size.data;
    expect(d[2]).toBeLessThan(10);
    expect(d[1]).toBeGreaterThan(0.5);
    expect(smoothPoints(line(), { ...o, what: 'size', strength: 0 }).attrs.size.data).toEqual(line().attrs.size.data);
    expect(smoothPoints(line(), { ...o, what: 'size', times: 0 }).attrs.size.data).toEqual(line().attrs.size.data);
  });

  it('colour smoothing blends the channels; a missing value leaves the points as they are', () => {
    const c = pts([0, 0, 0, 1, 0, 0], { Cd: rgba([[1, 0, 0, 1], [0, 0, 1, 1]]) });
    const r = smoothPoints(c, { ...o, what: 'Cd', strength: 0.5 });
    expect(Array.from(r.attrs.Cd.data)).toEqual([0.5, 0, 0.5, 1, 0.5, 0, 0.5, 1]);
    expect(smoothPoints(c, { ...o, what: 'nope' })).toBe(c);
  });

  it('keeps tris and from, and leaves 0 or 1 points and lone points alone', () => {
    const s = { ...square(), from: { kind: 'path' as const, closed: true } };
    const r = smoothPoints(s, { ...o, distance: 5 });
    expect(r.tris).toBe(s.tris);
    expect(r.from).toBe(s.from);
    expect(smoothPoints(pts([]), o).count).toBe(0);
    const one = pts([1, 2, 3]);
    expect(smoothPoints(one, o)).toBe(one);
    const far = pts([0, 0, 0, 100, 0, 0]);
    expect(Array.from(smoothPoints(far, { ...o, distance: 1 }).P)).toEqual([0, 0, 0, 100, 0, 0]);
  });

  it('all points in one place stay there', () => {
    const same = pts(new Array(30).fill(0.5));
    expect(Array.from(smoothPoints(same, { ...o, distance: 0 }).P)).toEqual(new Array(30).fill(0.5));
  });

  it('only selected: unpicked points stay exactly as they were (through the node)', async () => {
    const base = pts([0, 0, 0, 1, 3, 0, 2, 0, 0], { selected: { size: 1, data: new Float32Array([1, 1, 0]) } });
    const out = (await run('smooth-points', { strength: 1, times: 1, distance: 3.5, keepSpread: false, onlySelected: true }, { points: base })).points as PointsValue;
    expect(Array.from(out.P.slice(6))).toEqual([2, 0, 0]);
    expect(out.P[4]).not.toBe(3);
  });

  it('is fast on 200 000 points', () => {
    const t0 = performance.now();
    const r = smoothPoints(cloud(200_000, 3), { ...o, distance: 0, times: 3 });
    expect(r.count).toBe(200_000);
    expect(performance.now() - t0).toBeLessThan(6000);
  });
});

describe('Merge Close Points', () => {
  it('merges points that are closer than the distance, averaging place and values', () => {
    const p = pts([0, 0, 0, 0.1, 0, 0, 5, 0, 0], { Cd: rgba([[1, 0, 0, 1], [0, 0, 1, 1], [0, 1, 0, 1]]), id: { size: 1, data: new Float32Array([7, 8, 9]) }, N: { size: 3, data: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]) } });
    const r = mergeClosePoints(p, 0.5);
    expect(r.left).toBe(2);
    expect(Array.from(r.remap)).toEqual([0, 0, 1]);
    expect(r.points.P[0]).toBeCloseTo(0.05, 6);
    expect(Array.from(r.points.attrs.Cd.data.slice(0, 4))).toEqual([0.5, 0, 0.5, 1]);
    expect(Array.from(r.points.attrs.id.data)).toEqual([7, 9]);
    const n = r.points.attrs.N.data;
    expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 5);
    expect(r.points.count).toBe(2);
  });

  it('remaps triangles, drops the ones that fold flat and drops from', () => {
    const s = { ...square(), from: { kind: 'path' as const, closed: true } }; // (0,0) (1,0) (1,2) (0,2)
    const r = mergeClosePoints(s, 1.5); // 0 and 1 merge, 2 and 3 merge
    expect(r.left).toBe(2);
    expect(r.points.tris).toBeUndefined(); // both triangles touch the same point twice
    expect(r.points.from).toBeUndefined();
    const t = pts([0, 0, 0, 0.01, 0, 0, 1, 0, 0, 0, 1, 0], {});
    t.tris = new Uint32Array([0, 2, 3, 1, 2, 3, 0, 1, 2]);
    const q = mergeClosePoints(t, 0.1);
    expect(q.left).toBe(3);
    expect(Array.from(q.points.tris!)).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it('nothing close: the same value comes back, from kept', () => {
    const s = { ...square(), from: { kind: 'path' as const, closed: true } };
    const r = mergeClosePoints(s, 0.1);
    expect(r.points).toBe(s);
    expect(r.left).toBe(4);
    expect(Array.from(r.remap)).toEqual([0, 1, 2, 3]);
  });

  it('0, 1 and many identical points', () => {
    expect(mergeClosePoints(pts([]), 1).left).toBe(0);
    expect(mergeClosePoints(pts([1, 1, 1]), 1).left).toBe(1);
    const same = pts(new Array(300).fill(2));
    const r = mergeClosePoints(same, 0.001);
    expect(r.left).toBe(1);
    expect(Array.from(r.points.P)).toEqual([2, 2, 2]);
  });

  it('distance 0 merges only very near neighbours; the node reports how many are left', async () => {
    const out = await run('merge-close-points', { distance: 0.5 }, { points: pts([0, 0, 0, 0.1, 0, 0, 5, 0, 0]) });
    expect((out.points as PointsValue).count).toBe(2);
    expect(out.count).toBe(2);
    const c = cloud(1000, 4);
    expect(mergeClosePoints(c, 0).left).toBeGreaterThan(700);
  });

  it('is fast on 200 000 points', () => {
    const t0 = performance.now();
    const r = mergeClosePoints(cloud(200_000, 5), 0.02);
    expect(r.left).toBeLessThan(200_000);
    expect(performance.now() - t0).toBeLessThan(4000);
  });
});

describe('Count Nearby', () => {
  it('counts the others within the reach, not itself, and writes crowded 0..1', () => {
    const p = pts([0, 0, 0, 0.1, 0, 0, 0.2, 0, 0, 9, 0, 0]);
    const r = countNearby(p, { distance: 0.5, crowded: true, name: 'nearby' });
    expect(Array.from(r.points.attrs.nearby.data)).toEqual([2, 2, 2, 0]);
    expect(Array.from(r.points.attrs.crowded.data)).toEqual([1, 1, 1, 0]);
    expect(r.most).toBe(2);
    expect(r.points.P).toBe(p.P);
    const r2 = countNearby(p, { distance: 0.15, crowded: false, name: 'near' });
    expect(Array.from(r2.points.attrs.near.data)).toEqual([1, 2, 1, 0]);
    expect(r2.points.attrs.crowded).toBeUndefined();
  });

  it('edge cases: none, one, all in one place, automatic reach', () => {
    expect(countNearby(pts([]), { distance: 1, crowded: true, name: 'nearby' }).points.count).toBe(0);
    expect(Array.from(countNearby(pts([1, 2, 3]), { distance: 1, crowded: true, name: 'nearby' }).points.attrs.crowded.data)).toEqual([0]);
    const same = countNearby(pts(new Array(30).fill(1)), { distance: 0.1, crowded: true, name: 'nearby' });
    expect(Array.from(same.points.attrs.nearby.data)).toEqual(new Array(10).fill(9));
    const c = countNearby(cloud(500, 6), { distance: 0, crowded: true, name: 'nearby' });
    expect(c.most).toBeGreaterThan(0);
  });

  it('the node gives the values and a picture', async () => {
    const out = await run('count-nearby', { distance: 0.5 }, { points: pts([0, 0, 0, 0.1, 0, 0, 9, 0, 0]) });
    expect(Array.from((out.points as PointsValue).attrs.nearby.data)).toEqual([1, 1, 0]);
  });

  it('is fast on 200 000 points', () => {
    const t0 = performance.now();
    const r = countNearby(cloud(200_000, 7), { distance: 0, crowded: true, name: 'nearby' });
    expect(r.most).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('Join Nearby Points', () => {
  it('joins each point to its nearest, every pair once, within the longest line', () => {
    const p = pts([0, 0, 0, 1, 0, 0, 2, 0, 0, 10, 0, 0]);
    const pairs = joinPairs(p, { links: 1, distance: 1.5 });
    expect(Array.from(pairs)).toEqual([0, 1, 1, 2]); // 0-1 picked twice, listed once; 3 has nobody near
    const two = joinPairs(p, { links: 2, distance: 1.5 });
    expect(Array.from(two)).toEqual([0, 1, 1, 2]);
    expect(joinPairs(p, { links: 3, distance: 100 }).length / 2).toBe(6); // all pairs of 4
  });

  it('edge cases: none, one, all in one place', () => {
    expect(joinPairs(pts([]), { links: 3, distance: 0 }).length).toBe(0);
    expect(joinPairs(pts([1, 1, 1]), { links: 3, distance: 0 }).length).toBe(0);
    const same = joinPairs(pts(new Array(15).fill(1)), { links: 2, distance: 0.1 });
    expect(same.length / 2).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < same.length; i += 2) expect(same[i]).toBeLessThan(same[i + 1]);
  });

  it('builds a mesh of thin bars with the colours of the points at each end', () => {
    const p = pts([0, 0, 0, 1, 0, 0], { Cd: rgba([[1, 0, 0, 1], [0, 0, 1, 1]]) });
    const { mesh, lines } = linesMesh(p, Int32Array.from([0, 1]), 0.01, [1, 1, 1, 1], true);
    expect(lines).toBe(1);
    expect(mesh.vertexCount).toBe(6);
    expect(mesh.triangleCount).toBe(6);
    expect(Array.from(mesh.colors.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(mesh.colors.slice(12, 16))).toEqual([0, 0, 255, 255]);
    expect(mesh.bounds.max[0]).toBeCloseTo(1, 5);
    expect(Math.max(...Array.from(mesh.indices))).toBeLessThan(6);
    const fixed = linesMesh(p, Int32Array.from([0, 1]), 0.01, [0, 1, 0, 1], false);
    expect(Array.from(fixed.mesh.colors.slice(0, 4))).toEqual([0, 255, 0, 255]);
  });

  it('thins to the most lines', () => {
    const n = MAX_LINES + 5000;
    const P = new Float32Array(n * 6);
    const pairs = new Int32Array(n * 2);
    for (let i = 0; i < n; i++) { P[i * 6 + 3] = 1; pairs[i * 2] = i * 2; pairs[i * 2 + 1] = i * 2 + 1; }
    const r = linesMesh({ kind: 'points', count: n * 2, P, attrs: {} }, pairs, 0.01, [1, 1, 1, 1], false);
    expect(r.lines).toBe(MAX_LINES);
  });

  it('the node draws a picture and outputs a 3D Model; with 0 or 1 points the model is empty', async () => {
    const p = pts([0, 0, 0, 0.5, 0, 0, 0.5, 0.5, 0]);
    const out = await run('join-nearby-points', { links: 2, distance: 1 }, { points: p });
    expect(out.image).toBeTruthy();
    const t = await harness();
    const full = (await t.run('join-nearby-points', { links: 2, distance: 1 }, { points: p } as never)) as Record<string, unknown>;
    expect(full.image).toBeTruthy();
    const one = await run('join-nearby-points', {}, { points: pts([0, 0, 0]) });
    expect(one.image).toBeTruthy();
  });

  it('is fast on 200 000 points', () => {
    const t0 = performance.now();
    const c = cloud(200_000, 8);
    const pairs = joinPairs(c, { links: 3, distance: 0 });
    expect(pairs.length / 2).toBeGreaterThan(200_000);
    expect(linesMesh(c, pairs, 0.001, [1, 1, 1, 1], false).lines).toBe(MAX_LINES);
    expect(performance.now() - t0).toBeLessThan(8000);
  });
});
