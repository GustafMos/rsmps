import { describe, expect, it } from 'vitest';
import { mulberry32 } from './prng';
import { autoRadius, buildNearGrid, countWithin, distanceOrAuto, forEachWithin, nearestK } from './points-near';
import type { PointsValue } from '../types';

const cloud = (n: number, seed = 1, scale = 1): Float32Array => {
  const r = mulberry32(seed);
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) P[i] = (r() * 2 - 1) * scale;
  return P;
};
const pv = (P: Float32Array): PointsValue => ({ kind: 'points', count: P.length / 3, P, attrs: {} });

describe('points-near', () => {
  it('within-radius matches brute force', () => {
    const n = 800, P = cloud(n, 3);
    const g = buildNearGrid(P, n, 0.2);
    for (const r of [0.05, 0.2, 0.5]) {
      for (let i = 0; i < 40; i++) {
        const want: number[] = [];
        for (let j = 0; j < n; j++) if (Math.hypot(P[j * 3] - P[i * 3], P[j * 3 + 1] - P[i * 3 + 1], P[j * 3 + 2] - P[i * 3 + 2]) <= r) want.push(j);
        const got: number[] = [];
        forEachWithin(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], r, (j) => got.push(j));
        expect(got.sort((a, b) => a - b)).toEqual(want);
        expect(countWithin(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], r, i)).toBe(want.length - 1);
      }
    }
  });

  it('nearest-k matches brute force, nearest first, with and without a limit', () => {
    const n = 600, P = cloud(n, 5);
    const g = buildNearGrid(P, n, 0.25);
    const idx = new Int32Array(5), d2 = new Float64Array(5);
    for (const maxD of [Infinity, 0.2]) {
      for (let i = 0; i < 60; i++) {
        const all: [number, number][] = [];
        for (let j = 0; j < n; j++) if (j !== i) all.push([(P[j * 3] - P[i * 3]) ** 2 + (P[j * 3 + 1] - P[i * 3 + 1]) ** 2 + (P[j * 3 + 2] - P[i * 3 + 2]) ** 2, j]);
        const want = all.filter((a) => a[0] <= maxD * maxD).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 5);
        const f = nearestK(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 5, maxD, idx, d2, i);
        expect(f).toBe(want.length);
        expect(Array.from(idx.slice(0, f))).toEqual(want.map((a) => a[1]));
      }
    }
  });

  it('a question from far outside the cloud still finds the nearest point', () => {
    const P = cloud(300, 8);
    const g = buildNearGrid(P, 300, 0.3);
    const idx = new Int32Array(1), d2 = new Float64Array(1);
    expect(nearestK(g, 20, 0, 0, 1, Infinity, idx, d2)).toBe(1);
    let best = 0;
    for (let j = 1; j < 300; j++) if (P[j * 3] > P[best * 3]) best = j;
    expect(idx[0]).toBe(best);
    expect(nearestK(g, 20, 0, 0, 1, 1, idx, d2)).toBe(0);
  });

  it('handles nothing, one point, all points in one place, and a flat line', () => {
    const idx = new Int32Array(3), d2 = new Float64Array(3);
    const g0 = buildNearGrid(new Float32Array(0), 0, 0.1);
    expect(nearestK(g0, 0, 0, 0, 3, Infinity, idx, d2)).toBe(0);
    expect(countWithin(g0, 0, 0, 0, 1)).toBe(0);
    const g1 = buildNearGrid(new Float32Array([1, 2, 3]), 1, 0.1);
    expect(nearestK(g1, 1, 2, 3, 3, Infinity, idx, d2, 0)).toBe(0);
    expect(nearestK(g1, 1, 2, 3, 3, Infinity, idx, d2)).toBe(1);
    const same = new Float32Array(30).fill(0.5);
    const gs = buildNearGrid(same, 10, 0.1);
    expect(countWithin(gs, 0.5, 0.5, 0.5, 0.01, 4)).toBe(9);
    expect(nearestK(gs, 0.5, 0.5, 0.5, 3, Infinity, idx, d2, 4)).toBe(3);
    expect(Array.from(idx)).toEqual([0, 1, 2]);
    const line = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]);
    expect(countWithin(buildNearGrid(line, 3, 1.2), 1, 0, 0, 1.1)).toBe(3);
  });

  it('leaves out points that are not numbers', () => {
    const P = new Float32Array([0, 0, 0, NaN, 0, 0, 1, 0, 0, Infinity, 1, 1]);
    const g = buildNearGrid(P, 4, 0.5);
    expect(countWithin(g, 0, 0, 0, 5)).toBe(2);
  });

  it('a tiny cell on a wide cloud still answers right (the grid grows to fit)', () => {
    const n = 500, P = cloud(n, 2, 100);
    const g = buildNearGrid(P, n, 1e-6);
    expect(g.dims[0] * g.dims[1] * g.dims[2]).toBeLessThanOrEqual(Math.max(1024, n * 4));
    expect(countWithin(g, P[0], P[1], P[2], 30)).toBeGreaterThanOrEqual(1);
  });

  it('automatic distance comes from the spacing of the points', () => {
    const p = pv(cloud(1000, 4));
    expect(autoRadius(p)).toBeGreaterThan(0);
    expect(distanceOrAuto(p, 0)).toBe(autoRadius(p));
    expect(distanceOrAuto(p, 0.3)).toBe(0.3);
    expect(distanceOrAuto(pv(new Float32Array(0)), 0)).toBeGreaterThan(0);
  });

  it('is fast on 200 000 and on a million points', () => {
    for (const [n, limit] of [[200_000, 3000], [1_000_000, 12000]] as const) {
      const P = cloud(n, 9);
      const t0 = performance.now();
      const r = 2 / Math.cbrt(n) * 1.5;
      const g = buildNearGrid(P, n, r);
      let total = 0;
      const step = Math.max(1, Math.floor(n / 50_000));
      for (let i = 0; i < n; i += step) total += countWithin(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], r, i);
      expect(total).toBeGreaterThan(0);
      expect(performance.now() - t0).toBeLessThan(limit);
    }
  });
});
