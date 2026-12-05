import { describe, expect, it } from 'vitest';
import { buildPath, frameToScene, pathFrameAt, pathFromFrame, pathPointAt, pathTangentAt, resampleEven, sceneToFrame, splineAt } from './path';

describe('path lib', () => {
  it('splineAt passes through the control points', () => {
    const pts: [number, number][] = [[0, 0], [1, 1], [2, 0], [3, 1]];
    expect(splineAt(pts, 0, false)).toEqual([0, 0]);
    expect(splineAt(pts, 1, false)[0]).toBeCloseTo(3);
    const mid = splineAt(pts, 1 / 3, false);
    expect(mid[0]).toBeCloseTo(1);
    expect(mid[1]).toBeCloseTo(1);
  });

  it('resamples a straight line evenly by length', () => {
    const { pts, length } = resampleEven([[0, 0], [1, 0], [10, 0]], false, 11);
    expect(length).toBeCloseTo(10);
    pts.forEach((p, i) => expect(p[0]).toBeCloseTo(i));
  });

  it('closed paths wrap and do not repeat the first sample', () => {
    const p = pathFromFrame([[0, 0], [1, 0], [1, 1], [0, 1]], true, 'sharp', 64);
    expect(p.closed).toBe(true);
    expect(p.pts).toHaveLength(64);
    expect(p.length).toBeCloseTo(4 * 4); // perimeter 4 in picture units, times 4 scene units
    const a = pathPointAt(p, 0);
    const b = pathPointAt(p, 1);
    expect(a[0]).toBeCloseTo(b[0]);
    expect(a[2]).toBeCloseTo(b[2]);
    const c = pathPointAt(p, 0.25); // a quarter of the perimeter: the second corner
    expect(sceneToFrame(c)[0]).toBeCloseTo(1, 1);
    expect(sceneToFrame(c)[1]).toBeCloseTo(0, 1);
  });

  it('a picture path has frame and pts on the ground with the documented convention', () => {
    const p = pathFromFrame([[0, 0.5], [1, 0.5]], false, 'sharp', 5);
    expect(p.frame).toHaveLength(5);
    expect(p.pts[0]).toEqual([-2, 0, 0]);
    expect(p.pts[4]).toEqual([2, 0, 0]);
    expect(p.length).toBeCloseTo(4);
    expect(frameToScene(0.5, 0.5)).toEqual([0, 0, 0]);
    expect(pathFrameAt(p, 0.5)).toEqual([0.5, 0.5]);
    expect(p.closed).toBe(false);
  });

  it('samples are evenly spaced even when control points are not', () => {
    const p = pathFromFrame([[0.1, 0.5], [0.15, 0.5], [0.9, 0.5]], false, 'sharp', 100);
    const gaps = p.pts.slice(1).map((q, i) => Math.hypot(q[0] - p.pts[i][0], q[2] - p.pts[i][2]));
    const spread = Math.max(...gaps) - Math.min(...gaps);
    expect(spread).toBeLessThan(1e-6);
  });

  it('smooth bends through points, sharp keeps straight sides', () => {
    const ctrl: [number, number][] = [[0, 0], [1, 0], [1, 1]];
    const sharp = pathFromFrame(ctrl, false, 'sharp', 201);
    const smooth = pathFromFrame(ctrl, false, 'smooth', 201);
    const bulge = (p: typeof sharp) => Math.max(...(p.frame ?? []).filter((f) => f[0] < 0.9).map((f) => Math.abs(f[1])));
    expect(bulge(sharp)).toBeLessThan(1e-9); // the first side is a straight line along y = 0
    expect(bulge(smooth)).toBeGreaterThan(0.005); // the spline bends the side
  });

  it('tangent follows the direction of travel and clamps on open paths', () => {
    const p = buildPath([[0, 0, 0], [0, 0, 5]], false, 'sharp');
    const t = pathTangentAt(p, 0.5);
    expect(t[0]).toBeCloseTo(0);
    expect(t[2]).toBeCloseTo(1);
    expect(pathPointAt(p, -3)).toEqual([0, 0, 0]);
    expect(pathPointAt(p, 9)[2]).toBeCloseTo(5);
  });

  it('degenerate input does not throw', () => {
    expect(pathFromFrame([], false, 'smooth').pts).toEqual([]);
    expect(pathFromFrame([[0.5, 0.5]], true, 'smooth').length).toBe(0);
    expect(pathTangentAt(pathFromFrame([], false, 'sharp'), 0.3)).toEqual([0, 0, 0]);
  });
});
