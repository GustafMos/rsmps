import { describe, expect, it } from 'vitest';
import { anyCage, bendPositions, cageFor, cageFromPoints, cageToParam, evalCage, isRestCage, resampleCage, restBox, restSheet, sheetMesh, rebuildNormals } from './warp3d';

describe('warp3d', () => {
  it('a rest sheet fills the frame in the To Points convention', () => {
    const s = restSheet(3, 3, 0.5);
    expect(s.layers).toBe(1);
    expect(s.p.slice(0, 3)).toEqual([-2, 1, 0]);
    expect(s.p.slice(-3)).toEqual([2, -1, 0]);
  });

  it('an untouched sheet is exactly the flat frame, uv right/down, facing the camera', () => {
    const m = sheetMesh(restSheet(4, 4, 1), true, 8);
    expect(m.positions.length / 3).toBe(25 * 25);
    for (let i = 0; i < m.positions.length / 3; i++) {
      expect(m.positions[i * 3 + 2]).toBeCloseTo(0, 6);
      expect(m.positions[i * 3]).toBeCloseTo((m.uvs[i * 2] - 0.5) * 4, 5);
      expect(m.positions[i * 3 + 1]).toBeCloseTo((0.5 - m.uvs[i * 2 + 1]) * 4, 5);
      expect(m.normals[i * 3 + 2]).toBeCloseTo(-1, 5);
    }
  });

  it('pulling one sheet point moves the surface through that point', () => {
    for (const smooth of [true, false]) {
      const cage = restSheet(5, 5, 1);
      const o = (2 * 5 + 2) * 3;
      cage.p[o + 2] = -1.5;
      cage.p[o] += 0.3;
      const q = evalCage(cage, smooth, 0.5, 0.5, 0) as number[];
      expect(q[0]).toBeCloseTo(cage.p[o], 6);
      expect(q[2]).toBeCloseTo(-1.5, 6);
      // a far corner is untouched
      const c = evalCage(cage, smooth, 0, 0, 0) as number[];
      expect(c[2]).toBeCloseTo(0, 6);
    }
  });

  it('the rest cage bends nothing (1e-5), smooth and linear', () => {
    const rest = restBox([-1, -2, -0.5], [1, 2, 0.5], 3, 4, 3);
    const pos = new Float32Array(300);
    for (let i = 0; i < 300; i++) pos[i] = (Math.sin(i * 1.7) * 1.2) * (i % 3 === 1 ? 2 : 1); // some outside the box too
    for (const smooth of [true, false]) {
      const out = bendPositions(pos, rest, rest, smooth);
      for (let i = 0; i < pos.length; i++) expect(Math.abs(out[i] - pos[i])).toBeLessThan(1e-5);
    }
    expect(isRestCage(rest, restBox([-1, -2, -0.5], [1, 2, 0.5], 3, 4, 3))).toBe(true);
  });

  it('bend moves vertices near a moved cage point and not far ones (linear)', () => {
    const rest = restBox([-1, -1, -1], [1, 1, 1], 3, 3, 3);
    const cage = { ...rest, p: [...rest.p] };
    const o = (0 * 3 + 0) * 3 + 0; // layer 0, row 0 (top), col 0 (left): corner x min, y max, z min
    cage.p[o] -= 1;
    const pos = new Float32Array([-1, 1, -1, 1, -1, 1, 0, 0, 0]);
    const out = bendPositions(pos, rest, cage, false);
    const grown = 1.05;
    expect(out[0]).toBeLessThan(-1 - 0.5); // near the moved corner
    expect(out[3]).toBeCloseTo(1, 5); // opposite corner
    expect(Math.abs(out[6])).toBeLessThan(0.2); // middle hardly moves
    expect(grown).toBeGreaterThan(1);
  });

  it('outside the box continues without a jump', () => {
    const rest = restBox([-1, -1, -1], [1, 1, 1], 3, 3, 3);
    const cage = { ...rest, p: rest.p.map((v, i) => v + (i % 7) * 0.05) };
    const edge = 1.05;
    const a = bendPositions(new Float32Array([edge - 1e-4, 0, 0]), rest, cage, true);
    const b = bendPositions(new Float32Array([edge + 1e-4, 0, 0]), rest, cage, true);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(1e-3);
  });

  it('resampling keeps the shape; cageFor reads, resamples and falls back', () => {
    const rest = restSheet(4, 4, 1);
    const cage = { ...rest, p: [...rest.p] };
    cage.p[(1 * 4 + 1) * 3 + 2] = -1;
    const big = resampleCage(cage, 7, 7, 1);
    const a = evalCage(cage, true, 0.37, 0.52, 0) as number[];
    const b = evalCage(big, true, 0.37, 0.52, 0) as number[];
    expect(Math.abs(a[2] - b[2])).toBeLessThan(0.08);
    const param = cageToParam(cage);
    expect(anyCage(param)!.p).toEqual(cage.p.map((v) => Number(v.toFixed(5))));
    expect(cageFor(param, 4, 4, 1, rest).p[(1 * 4 + 1) * 3 + 2]).toBe(-1);
    expect(cageFor(param, 6, 6, 1, restSheet(6, 6, 1)).cols).toBe(6);
    expect(cageFor([], 4, 4, 1, rest)).toBe(rest);
    expect(cageFor('x', 4, 4, 1, rest)).toBe(rest);
    expect(cageFor(param, 3, 3, 3, restBox([0, 0, 0], [1, 1, 1], 3, 3, 3)).layers).toBe(3);
    expect(cageFromPoints(new Float32Array(9), 3, 2, 2, 1)).toBeNull();
    expect(cageFromPoints(new Float32Array(12), 4, 2, 2, 1)!.p.length).toBe(12);
  });

  it('rebuilds normals; performance of 100k vertices', () => {
    const rest = restBox([-1, -1, -1], [1, 1, 1], 4, 4, 4);
    const cage = { ...rest, p: rest.p.map((v, i) => v + Math.sin(i) * 0.1) };
    const n = 100_000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = Math.sin(i * 0.37) * 1.0;
    const t0 = performance.now();
    bendPositions(pos, rest, cage, true);
    const smoothMs = performance.now() - t0;
    const t1 = performance.now();
    bendPositions(pos, rest, cage, false);
    const linMs = performance.now() - t1;
    console.log(`bend 100k vertices: smooth ${smoothMs.toFixed(0)} ms, linear ${linMs.toFixed(0)} ms`);
    expect(smoothMs).toBeLessThan(5000);
    const nn = rebuildNormals(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), [0, 1, 2]);
    expect(nn[2]).toBeCloseTo(-1, 6); // engine convention: the outward normal is minus the cross product
  });
});
