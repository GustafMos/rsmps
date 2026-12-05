import { describe, expect, it } from 'vitest';
import { buildPath } from './path';
import { copyMatrices, copyStops, mul4 } from './path-copies';
import type { Vec3 } from '../types';

const ring = buildPath(Array.from({ length: 48 }, (_, i) => [2 * Math.cos((i / 48) * 2 * Math.PI), 0, 2 * Math.sin((i / 48) * 2 * Math.PI)] as Vec3), true, 'sharp');
const rail = buildPath([[-2, 0, 0], [2, 0, 0]], false, 'sharp');
const o = { count: 4, align: true, scale: 1, scaleEnd: 1, slide: 0 };

describe('path-copies', () => {
  it('copies are spread evenly: round a loop, or across a line (centred in their slots)', () => {
    expect(copyStops(ring, 4, 0)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(copyStops(rail, 4, 0)).toEqual([0.125, 0.375, 0.625, 0.875]);
  });

  it('slide wraps round: a whole slide is the same picture, half a slot moves every copy', () => {
    const a = copyMatrices(ring, o).matrices.map((m) => m.slice(12, 15));
    const b = copyMatrices(ring, { ...o, slide: 1 }).matrices.map((m) => m.slice(12, 15));
    a.forEach((p, i) => p.forEach((v, k) => expect(b[i][k]).toBeCloseTo(v, 6)));
    const c = copyMatrices(ring, { ...o, slide: 0.125 }).matrices[0];
    expect(c[12]).not.toBeCloseTo(a[0][0], 2);
  });

  it('faces along the path: the front (+z) points along the tangent; Face off leaves them unturned', () => {
    const m = copyMatrices(rail, o).matrices[0];
    expect([m[8], m[9], m[10]].map((v) => Math.round(v))).toEqual([1, 0, 0]); // front along +x
    expect(Math.hypot(m[0], m[1], m[2])).toBeCloseTo(1, 6);
    expect(Math.abs(m[5])).toBeCloseTo(1, 6); // still upright
    const flat = copyMatrices(rail, { ...o, align: false }).matrices[0];
    expect([flat[8], flat[9], flat[10]]).toEqual([0, 0, 1]);
  });

  it('size ramps from the first to the last place on the path', () => {
    const { matrices } = copyMatrices(rail, { ...o, count: 5, scaleEnd: 3 });
    const sizes = matrices.map((m) => Math.hypot(m[8], m[9], m[10]));
    expect(sizes[0]).toBeLessThan(sizes[4]);
    expect(sizes[4] / sizes[0]).toBeGreaterThan(2);
  });

  it('mul4 multiplies column-major matrices (identity, and translate after scale)', () => {
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const S = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1];
    expect(mul4(I, S)).toEqual(S);
    const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1];
    expect(mul4(T, S).slice(12, 15)).toEqual([11, 2, 3]);
  });
});
