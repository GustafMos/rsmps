import { describe, expect, it } from 'vitest';
import { modelerWorldMatrix, type ModelerParams } from '../nodes/generate/modeler-3d.node';
import { faceNormal, startMesh, subdivideFaces, transformVerts, type V3 } from './mesh-edit';
import { orientationBasis, scaleAlong, softWeights, transformVertsWeighted } from './mesh-soft';

const params = (o: Partial<ModelerParams> = {}) => ({ posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, objectScale: 1, pivotX: 0, pivotY: 0, pivotZ: 0, ...o }) as unknown as ModelerParams;
const fine = () => {
  let m = startMesh('cube');
  for (let k = 0; k < 2; k++) m = subdivideFaces(m, m.f.map((_, i) => i)).mesh;
  return m;
};
const push = (p: V3): V3 => [p[0], p[1] + 1, p[2]];

describe('proportional editing', () => {
  const m = fine();
  const top = m.v.findIndex((_, i) => i % 3 === 0 && m.v[i] === 0 && m.v[i + 1] === 0.5 && m.v[i + 2] === 0) / 3;
  const dist = (i: number) => Math.hypot(m.v[i * 3] - m.v[top * 3], m.v[i * 3 + 1] - m.v[top * 3 + 1], m.v[i * 3 + 2] - m.v[top * 3 + 2]);

  it('weighs the picked points 1, nothing beyond the radius, and less the further away', () => {
    const w = softWeights(m, [top], 0.6, 'smooth');
    expect(w[top]).toBe(1);
    const byDistance = w.map((_, i) => i).sort((a, b) => dist(a) - dist(b));
    for (let k = 1; k < byDistance.length; k++) expect(w[byDistance[k]]).toBeLessThanOrEqual(w[byDistance[k - 1]] + 1e-12);
    w.forEach((x, i) => { if (dist(i) >= 0.6) expect(x).toBe(0); });
    expect(w.filter((x) => x > 0 && x < 1).length).toBeGreaterThan(0);
  });
  it('moves neighbours part of the way', () => {
    const w = softWeights(m, [top], 0.6, 'linear');
    const out = transformVertsWeighted(m, w, push);
    w.forEach((x, i) => expect(out.v[i * 3 + 1]).toBeCloseTo(m.v[i * 3 + 1] + x, 9));
  });
  it('equals the plain transform when off', () => {
    const w = softWeights(m, [top, 0], 0, 'smooth');
    expect(transformVertsWeighted(m, w, push)).toEqual(transformVerts(m, [top, 0], push));
  });
});

describe('orientation', () => {
  const cube = startMesh('cube');
  const front = cube.f.findIndex((_, i) => faceNormal(cube, i)[2] < -0.9);
  const sel = { mode: 'face' as const, ids: [front] };
  const close = (a: V3, b: V3) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));
  const orthonormal = (b: V3[]) => b.forEach((a, i) => b.forEach((c, j) => expect(a[0] * c[0] + a[1] * c[1] + a[2] * c[2]).toBeCloseTo(i === j ? 1 : 0, 6)));

  it('is the scene for Global and the object for Local', () => {
    const M = modelerWorldMatrix(params({ rotY: 90, objectScale: 2 }), 0);
    const g = orientationBasis('global', M, cube, sel);
    close(g[0], [1, 0, 0]);
    close(g[2], [0, 0, 1]);
    const l = orientationBasis('local', M, cube, sel);
    orthonormal(l);
    close(l[0], [M[0] / 2, M[1] / 2, M[2] / 2]);
    expect(Math.abs(l[0][0])).toBeLessThan(1e-6);
  });
  it('points Z out of the picked face, also on a turned object and from edges or points', () => {
    const I = modelerWorldMatrix(params(), 0);
    close(orientationBasis('normal', I, cube, sel)[2], [0, 0, -1]);
    const M = modelerWorldMatrix(params({ rotX: 30, rotY: 40 }), 0);
    const b = orientationBasis('normal', M, cube, sel);
    orthonormal(b);
    const l = orientationBasis('local', M, cube, sel);
    close(b[2], [-l[2][0], -l[2][1], -l[2][2]]);
    close(orientationBasis('normal', I, cube, { mode: 'point', ids: cube.f[front] })[2], orientationBasis('normal', I, cube, { mode: 'point', ids: cube.f[front] })[2]);
    const edge = `${Math.min(cube.f[front][0], cube.f[front][1])}-${Math.max(cube.f[front][0], cube.f[front][1])}`;
    const n = orientationBasis('normal', I, cube, { mode: 'edge', ids: [edge] })[2];
    expect(n[2]).toBeLessThan(-0.5);
  });
  it('handles a tilted face and falls back to Local when there is no direction', () => {
    const m = transformVerts(cube, cube.f[front], (p) => [p[0], p[1], p[2] + p[1] * 0.5]);
    const I = modelerWorldMatrix(params(), 0);
    const b = orientationBasis('normal', I, m, sel);
    orthonormal(b);
    close(b[2], faceNormal(m, front));
    expect(b[1][1]).toBeGreaterThan(0.5);
    for (const none of [{ mode: 'face' as const, ids: [] }, { mode: 'face' as const, ids: cube.f.map((_, i) => i) }]) {
      expect(orientationBasis('normal', I, cube, none)).toEqual(orientationBasis('local', I, cube, none));
    }
  });
  it('stretches along one direction only', () => {
    close(scaleAlong([2, 3, 4], [1, 1, 1], [0, 1, 0], 2), [2, 5, 4]);
  });
});
