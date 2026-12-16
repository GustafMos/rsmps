import { describe, expect, it } from 'vitest';
import type { CameraValue } from '../types';
import type { V3 } from './gen-camera';
import { projectPoint, solveProjector, type ProjectorPoint } from './projector-solve';

const W = 192, H = 108;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const cam = (position: V3, target: V3, fov: number, roll = 0, shift: [number, number] = [0, 0]): CameraValue => ({ kind: 'camera', projection: 'perspective', fov, orthoSize: 2, position, target, roll, shift });
const cloud = (n: number, flat = false): V3[] => Array.from({ length: n }, () => [rnd() * 2 - 1, flat ? 0.3 : rnd() * 2 - 1, rnd() * 2 - 1]);
const pairs = (c: CameraValue, ps: V3[], noise = 0): ProjectorPoint[] =>
  ps.map((p) => {
    const a = projectPoint(c, p, W, H)!;
    return { p, a: [a[0] + ((rnd() - 0.5) * 2 * noise) / W, a[1] + ((rnd() - 0.5) * 2 * noise) / H] };
  });

describe('projectPoint', () => {
  it('centres the target, puts +x right and +y up, y down in the frame', () => {
    const c = cam([0, 0, -5], [0, 0, 0], 40);
    expect(projectPoint(c, [0, 0, 0], W, H)).toEqual([0.5, 0.5]);
    expect(projectPoint(c, [1, 0, 0], W, H)![0]).toBeGreaterThan(0.5);
    expect(projectPoint(c, [0, 1, 0], W, H)![1]).toBeLessThan(0.5);
    expect(projectPoint(c, [0, 0, -9], W, H)).toBeNull();
  });
  it('fov is over the shorter side; shift moves the picture by 2*shift of half a short side', () => {
    const c = cam([0, 0, -5], [0, 0, 0], 90);
    // tan 45 = 1: a point at x = z lands at the right edge of the SHORT side's half width: 0.5 + (short/W)/2
    expect(projectPoint(c, [5, 0, 0], W, H)![0]).toBeCloseTo(0.5 + (H / W) / 2, 6);
    expect(projectPoint(c, [0, 5, 0], W, H)![1]).toBeCloseTo(0, 6);
    expect(projectPoint({ ...c, shift: [0.25, 0] }, [0, 0, 0], W, H)![0]).toBeCloseTo(0.5 + (0.25 * H) / W, 6);
  });
});

describe('solveProjector', () => {
  const truths = [
    cam([2, 1.5, -6], [0, 0, 0], 38, 7, [0.1, -0.2]),
    cam([-3, 2, -4], [0.2, 0, 0], 55, -12, [-0.15, 0.3]),
    cam([0.5, -1, -7], [0, 0, 0.3], 25, 0, [0, 0.4]),
  ];
  it('round trip with 8 non-flat points: position, fov and shift come back', () => {
    for (const t of truths) {
      const s = solveProjector(pairs(t, cloud(8)), { width: W, height: H })!;
      expect(s).not.toBeNull();
      expect(s.solvedShift).toBe(true);
      for (let k = 0; k < 3; k++) expect(Math.abs(s.camera.position[k] - t.position[k])).toBeLessThan(1e-3);
      expect(Math.abs(s.camera.fov - t.fov)).toBeLessThan(0.05);
      expect(Math.abs(s.camera.shift[0] - t.shift[0])).toBeLessThan(1e-3);
      expect(Math.abs(s.camera.shift[1] - t.shift[1])).toBeLessThan(1e-3);
      expect(s.rms).toBeLessThan(0.01);
    }
  });
  it('6 points with 0.5 px noise fit under 1.5 px', () => {
    const t = truths[0];
    const s = solveProjector(pairs(t, cloud(6), 0.5), { width: W, height: H })!;
    expect(s.rms).toBeLessThan(1.5);
    expect(s.errors).toHaveLength(6);
  });
  it('4 and 5 points fit with the given shift', () => {
    const t = cam([2, 1.5, -6], [0, 0, 0], 38, 5, [0.1, 0.05]);
    for (const n of [4, 5]) {
      const s = solveProjector(pairs(t, cloud(n)), { width: W, height: H, shift: [0.1, 0.05] })!;
      expect(s).not.toBeNull();
      expect(s.solvedShift).toBe(false);
      expect(s.rms).toBeLessThan(0.5);
    }
  });
  it('flat points (6 on one plane) still solve with the given shift', () => {
    const t = cam([1, 2, -6], [0, 0, 0], 40, 0, [0, 0]);
    const s = solveProjector(pairs(t, cloud(6, true)), { width: W, height: H, shift: [0, 0] })!;
    expect(s).not.toBeNull();
    expect(s.solvedShift).toBe(false);
    expect(s.rms).toBeLessThan(0.5);
  });
  it('fewer than 4 points: null', () => {
    expect(solveProjector(pairs(truths[0], cloud(3)), { width: W, height: H })).toBeNull();
  });
  it('never picks a solution with points behind the camera', () => {
    const t = truths[0];
    const s = solveProjector(pairs(t, cloud(8)), { width: W, height: H })!;
    for (const p of cloud(8)) void p;
    const pts = pairs(t, cloud(6));
    const r = solveProjector(pts, { width: W, height: H })!;
    for (const q of pts) expect(projectPoint(r.camera, q.p, W, H)).not.toBeNull();
    expect(s.camera.position[2]).toBeLessThan(0);
  });
});

describe('hand-aimed points', () => {
  const corners: V3[] = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]];
  const truth = cam([2.5, 2, -6], [0, 0.2, 0], 35, 2, [0.05, 0.2]);
  const aimed = (n: number, px: number, w: number, h: number): ProjectorPoint[] =>
    corners.slice(0, n).map((p) => {
      const a = projectPoint(truth, p, w, h)!;
      return { p, a: [a[0] + ((rnd() - 0.5) * 2 * px) / w, a[1] + ((rnd() - 0.5) * 2 * px) / h] };
    });

  it('six and seven cube corners a few pixels off still give a near camera, never a far long lens', () => {
    for (const n of [6, 7]) for (let trial = 0; trial < 12; trial++) {
      const s = solveProjector(aimed(n, 3, 1920, 1080), { width: 1920, height: 1080 })!;
      expect(s).not.toBeNull();
      expect(s.camera.fov).toBeGreaterThan(4);
      const d = Math.hypot(s.camera.position[0] - 2.5, s.camera.position[1] - 2, s.camera.position[2] + 6);
      expect(d, `n=${n} trial=${trial} fov=${s.camera.fov}`).toBeLessThan(3);
      expect(s.rms).toBeLessThan(8);
    }
  });

  it('the answer does not depend on the preview size', () => {
    const pts = aimed(6, 0, 1920, 1080).map((q, i) => ({ p: q.p, a: [q.a[0] + (i % 2 ? 0.002 : -0.0015), q.a[1] + (i % 3 ? -0.002 : 0.001)] as [number, number] }));
    const big = solveProjector(pts, { width: 1920, height: 1080 })!;
    const small = solveProjector(pts, { width: 640, height: 360 })!;
    for (let k = 0; k < 3; k++) expect(small.camera.position[k]).toBeCloseTo(big.camera.position[k], 6);
    expect(small.camera.fov).toBeCloseTo(big.camera.fov, 6);
    expect(small.rms * 3).toBeCloseTo(big.rms, 6);
  });
});
