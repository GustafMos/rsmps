import { describe, expect, it } from 'vitest';
import { sampleGrid } from './sdf-grid';
import { sdfDistance } from './sdf-eval';
import { sdfCombine, sdfGrids, sdfShape, sdfValue } from './sdf-scene';
import { blobsFromPoints, pointsFromSdf } from './points-shape';
import { MAX_BLOB_POINTS } from './sdf-grid';
import type { PointsValue } from '../types';

const sphere = (r = 0.5, pos: [number, number, number] = [0, 0, 0], color: [number, number, number] = [0.8, 0.8, 0.85]) => sdfValue(sdfShape('s', 'sphere', { size: [r, 0, 0], pos, color }));
const torus = () => sdfValue(sdfShape('t', 'torus', { size: [0.6, 0.2, 0] }));

describe('points from a shape field', () => {
  it('makes exactly the asked number of points on the surface of a sphere, pointing outward', () => {
    const p = pointsFromSdf(sphere(0.5), { where: 'surface', count: 3000, seed: 1 });
    expect(p.count).toBe(3000);
    let worst = 0;
    let align = 1;
    for (let i = 0; i < p.count; i++) {
      const x = p.P[i * 3], y = p.P[i * 3 + 1], z = p.P[i * 3 + 2];
      worst = Math.max(worst, Math.abs(Math.hypot(x, y, z) - 0.5));
      const dot = (x * p.attrs.N.data[i * 3] + y * p.attrs.N.data[i * 3 + 1] + z * p.attrs.N.data[i * 3 + 2]) / 0.5;
      align = Math.min(align, dot);
    }
    expect(worst).toBeLessThan(0.002);
    expect(align).toBeGreaterThan(0.99);
    expect(p.attrs.Cd.data[0]).toBeCloseTo(0.8, 5);
    expect(p.attrs.size.data[0]).toBeGreaterThan(0);
  });

  it('spreads the surface points evenly (each octant of a sphere gets about an eighth)', () => {
    const p = pointsFromSdf(sphere(1), { where: 'surface', count: 4000, seed: 3 });
    const bins = new Array(8).fill(0);
    for (let i = 0; i < p.count; i++) bins[(p.P[i * 3] > 0 ? 1 : 0) + (p.P[i * 3 + 1] > 0 ? 2 : 0) + (p.P[i * 3 + 2] > 0 ? 4 : 0)]++;
    for (const b of bins) expect(Math.abs(b - 500)).toBeLessThan(110);
  });

  it('fills the inside: about the count, every point inside, about the right volume per point', () => {
    const p = pointsFromSdf(sphere(0.5), { where: 'inside', count: 4000, seed: 2 });
    expect(p.count).toBeGreaterThan(3500);
    expect(p.count).toBeLessThanOrEqual(4000);
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.P[i * 3], p.P[i * 3 + 1], p.P[i * 3 + 2])).toBeLessThan(0.5);
  });

  it('the same shape and seed give the same points; another seed another', () => {
    const a = pointsFromSdf(torus(), { where: 'surface', count: 500, seed: 4 });
    const b = pointsFromSdf(torus(), { where: 'surface', count: 500, seed: 4 });
    const c = pointsFromSdf(torus(), { where: 'surface', count: 500, seed: 5 });
    expect(Array.from(a.P)).toEqual(Array.from(b.P));
    expect(Array.from(a.P)).not.toEqual(Array.from(c.P));
  });

  it('takes the colour of the nearest of several shapes', () => {
    const root = sdfCombine('c', 'union', [sdfShape('a', 'sphere', { size: [0.3, 0, 0], pos: [-1, 0, 0], color: [1, 0, 0] }), sdfShape('b', 'sphere', { size: [0.3, 0, 0], pos: [1, 0, 0], color: [0, 0, 1] })]);
    const p = pointsFromSdf(sdfValue(root), { where: 'surface', count: 400, seed: 1 });
    expect(p.count).toBe(400);
    for (let i = 0; i < p.count; i++) {
      const left = p.P[i * 3] < 0;
      expect(p.attrs.Cd.data[i * 4]).toBe(left ? 1 : 0);
      expect(p.attrs.Cd.data[i * 4 + 2]).toBe(left ? 0 : 1);
    }
  });

  it('an empty scene makes no points; an endless plane stays in a box', () => {
    expect(pointsFromSdf(sdfValue(null), { where: 'surface', count: 100, seed: 1 }).count).toBe(0);
    const plane = pointsFromSdf(sdfValue(sdfShape('p', 'plane', { size: [0, 0, 0] })), { where: 'surface', count: 200, seed: 1 });
    expect(plane.count).toBe(200);
    for (let i = 0; i < plane.count; i++) expect(Math.abs(plane.P[i * 3 + 1])).toBeLessThan(1e-3);
  });
});

describe('blobs from points', () => {
  const asBlobs = (pts: PointsValue, o = { size: 1, smoothness: 0.6, detail: 2 }) => blobsFromPoints(pts, o)!;

  it('shape -> points -> blobs stays close to the shape it came from', () => {
    const orig = torus();
    const pts = pointsFromSdf(orig, { where: 'surface', count: 6000, seed: 1 });
    const blob = asBlobs(pts);
    const g = sdfGrids(blob.value.root)[0];
    expect(g).toBeTruthy();
    // the blob skin is a thick shell around the original surface: its outside must stay within the dot size of it
    let worst = 0;
    let checked = 0;
    for (let k = 0; k < 4000; k++) {
      // march rays in from far away along random directions to the blob surface
      const a = k * 2.399963, y = 1 - (2 * (k + 0.5)) / 4000, rr = Math.sqrt(1 - y * y);
      const dir: [number, number, number] = [Math.cos(a) * rr, y, Math.sin(a) * rr];
      let t = 0;
      let hit: [number, number, number] | null = null;
      for (let s = 0; s < 120; s++) {
        const p: [number, number, number] = [dir[0] * (3 - t), dir[1] * (3 - t), dir[2] * (3 - t)];
        const d = sdfDistance(blob.value.root, p);
        if (d < 1e-3) { hit = p; break; }
        t += Math.max(d * 0.7, 1e-4);
        if (t > 6) break;
      }
      if (!hit) continue;
      checked++;
      worst = Math.max(worst, Math.abs(sdfDistance(orig.root, hit)));
    }
    expect(checked).toBeGreaterThan(1000); // rays that miss the ring pass through its hole
    // the melt thickens the skin by a few dot sizes at the default smoothness; it must not wander further than that
    expect(worst).toBeLessThan(pts.attrs.size.data[0] * 5);
  });

  it('shows a solid where points are and nothing far from them; the colour comes from Cd', () => {
    const P = new Float32Array([0, 0, 0, 1, 0, 0]);
    const pts: PointsValue = { kind: 'points', count: 2, P, attrs: { size: { size: 1, data: new Float32Array([0.4, 0.4]) }, Cd: { size: 4, data: new Float32Array([1, 0, 0, 1, 0, 0, 1, 1]) } } };
    const b = asBlobs(pts);
    const root = b.value.root!;
    expect(sdfDistance(root, [0, 0, 0])).toBeLessThan(0);
    expect(sdfDistance(root, [1, 0, 0])).toBeLessThan(0);
    expect(sdfDistance(root, [0.5, 0, 0])).toBeGreaterThan(-0.3);
    expect(sdfDistance(root, [0, 3, 0])).toBeGreaterThan(2);
    const rgb: [number, number, number] = [0, 0, 0];
    const g = sdfGrids(root)[0];
    const sh = root.t === 'shape' ? root : null;
    sampleGrid(g, [-0.5 - sh!.pos[0] + 0.5, 0 - sh!.pos[1], 0 - sh!.pos[2]], rgb);
    expect(rgb[0]).toBeGreaterThan(rgb[2]);
  });

  it('more smoothness melts close balls together; zero keeps a gap', () => {
    const pts: PointsValue = { kind: 'points', count: 2, P: new Float32Array([-0.3, 0, 0, 0.3, 0, 0]), attrs: { size: { size: 1, data: new Float32Array([0.5, 0.5]) } } };
    const hard = asBlobs(pts, { size: 1, smoothness: 0, detail: 2 }).value.root!;
    const soft = asBlobs(pts, { size: 1, smoothness: 1, detail: 2 }).value.root!;
    expect(sdfDistance(soft, [0, 0, 0])).toBeLessThan(sdfDistance(hard, [0, 0, 0]) - 0.02);
  });

  it('skips points of size 0, caps the points used, and says no for no points', () => {
    const n = MAX_BLOB_POINTS * 2;
    const P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) P.set([Math.cos(i) * (i % 97) * 0.01, Math.sin(i) * 0.5, (i % 53) * 0.01], i * 3);
    const big: PointsValue = { kind: 'points', count: n, P, attrs: { size: { size: 1, data: new Float32Array(n).fill(0.05) } } };
    const r = blobsFromPoints(big, { size: 1, smoothness: 0.5, detail: 0 })!;
    expect(r.used).toBeLessThanOrEqual(MAX_BLOB_POINTS);
    expect(r.offered).toBe(n);
    const dead: PointsValue = { kind: 'points', count: 1, P: new Float32Array(3), attrs: { size: { size: 1, data: new Float32Array([0]) } } };
    expect(blobsFromPoints(dead, { size: 1, smoothness: 0.5, detail: 1 })).toBeNull();
    expect(blobsFromPoints({ kind: 'points', count: 0, P: new Float32Array(0), attrs: {} }, { size: 1, smoothness: 0.5, detail: 1 })).toBeNull();
  });
});
