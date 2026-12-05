import { describe, expect, it } from 'vitest';
import { buildTrack, nearestOnTrack, progressOf, startPose, trackMesh, wallDistance, wrapDelta } from './track';

const SHAPES = ['oval', 'kidney', 'eight', 'twisty', 'random'];

describe('track geometry', () => {
  it('every shape is a closed loop of evenly spaced points with a real length', () => {
    for (const shape of SHAPES) {
      const t = buildTrack(shape, 7, 15, 3);
      const n = t.points.length;
      expect(n).toBeGreaterThanOrEqual(48);
      let sum = 0;
      const gaps: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = t.points[i];
        const b = t.points[(i + 1) % n];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        gaps.push(d);
        sum += d;
      }
      expect(sum).toBeGreaterThan(40);
      expect(Math.abs(sum - t.length) / t.length).toBeLessThan(0.01); // the closing gap is like the others
      expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.3);
    }
  });
  it('the same seed gives the same road, another seed another road', () => {
    const a = buildTrack('random', 3, 15, 3);
    const b = buildTrack('random', 3, 15, 3);
    const c = buildTrack('random', 4, 15, 3);
    expect(a.points).toEqual(b.points);
    expect(a.points).not.toEqual(c.points);
  });
  it('starts at the bottom heading along +x for the oval', () => {
    const s = startPose(buildTrack('oval', 1, 15, 3));
    expect(s.heading).toBeCloseTo(90, 0);
  });
  it('nearest point and distance along the road', () => {
    const t = buildTrack('oval', 1, 15, 3);
    const [x0, z0] = t.points[0];
    const h0 = nearestOnTrack(t, x0, z0 - 1);
    expect(h0.dist).toBeCloseTo(1, 1);
    expect(h0.s).toBeLessThan(0.5);
    // the left of a road running +x is +z, so the right is -z
    expect(h0.lateral).toBeGreaterThan(0.9);
    const mid = t.points[Math.floor(t.points.length / 2)];
    const hm = nearestOnTrack(t, mid[0], mid[1]);
    expect(progressOf(t, hm.s)).toBeCloseTo(0.5, 1);
    expect(hm.dist).toBeLessThan(0.01);
  });
  it('a hint keeps the figure eight on its own branch at the crossing', () => {
    const t = buildTrack('eight', 1, 15, 3);
    const n = t.points.length;
    // the crossing is at the origin; find the two visits
    const near = t.points.map((p, i) => ({ i, d: Math.hypot(p[0], p[1]) })).filter((q) => q.d < 0.6).map((q) => q.i);
    const first = near[0];
    const second = near.find((i) => Math.abs(i - first) > n / 4)!;
    expect(second).toBeDefined();
    const h = nearestOnTrack(t, 0, 0, second);
    expect(Math.abs(h.seg - second)).toBeLessThan(n / 8);
  });
  it('wrapDelta and wall distance', () => {
    const t = buildTrack('oval', 1, 15, 3);
    expect(wrapDelta(t, t.length - 1)).toBeCloseTo(-1, 5);
    expect(wrapDelta(t, 2)).toBeCloseTo(2, 5);
    expect(wallDistance(t)).toBeGreaterThan(t.width / 2 + 1);
  });
  it('the mesh lies flat at the floor, with colors for every vertex', () => {
    const t = buildTrack('kidney', 1, 15, 3);
    const m = trackMesh(t, { road: [0, 0, 0, 1], curbA: [1, 0, 0, 1], curbB: [0, 1, 0, 1], line: [1, 1, 1, 1] }, true, -1);
    for (let i = 0; i < m.vertexCount; i++) expect(m.positions[i * 3 + 1]).toBe(-1);
    expect(m.colors.length).toBe(m.vertexCount * 4);
    expect(Math.max(...m.indices)).toBeLessThan(m.vertexCount);
  });
});
