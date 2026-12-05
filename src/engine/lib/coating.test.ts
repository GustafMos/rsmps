import { describe, expect, it } from 'vitest';
import { coatModel, type CoatingParams } from './coating';
import { primitiveMesh } from './primitive-mesh';
import type { ModelPart } from '../types';

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const part = (shape: string): ModelPart => ({ mesh: primitiveMesh(shape)!, matrix: IDENT });
const base: CoatingParams = { howFar: 0.5, thickness: 0.04, wavy: 0.5, drips: 0.5, seed: 1, roundness: 0.6, detail: 0.5 };
const size = (m: ModelPart) => Math.max(...m.mesh.bounds.max.map((v, i) => v - m.mesh.bounds.min[i]));

describe('coating', () => {
  for (const shape of ['torus', 'sphere']) {
    it(`covers a ${shape}: not empty, no NaN, within the thickness`, () => {
      const src = part(shape);
      const r = coatModel([src], base);
      expect(r.mesh).not.toBeNull();
      const m = r.mesh!;
      expect(m.triangleCount).toBeGreaterThan(200);
      for (const v of m.positions) expect(Number.isFinite(v)).toBe(true);
      for (const v of m.normals) expect(Number.isFinite(v)).toBe(true);
      expect(m.indices.every((i) => i < m.vertexCount)).toBe(true);
      // every vertex sits within ~thickness outside the source bounds, and never far inside
      const s = size(src);
      const slack = base.thickness * s * 1.05 + s * 1e-3;
      for (let i = 0; i < 3; i++) {
        expect(m.bounds.max[i]).toBeLessThanOrEqual(src.mesh.bounds.max[i] + slack);
        expect(m.bounds.min[i]).toBeGreaterThanOrEqual(src.mesh.bounds.min[i] - slack);
      }
    });
  }

  it('coverage grows with How far down', () => {
    const area = (h: number) => coatModel([part('sphere')], { ...base, howFar: h, drips: 0 }).mesh!.triangleCount;
    // lowest vertex of the coat goes down as well
    const low = (h: number) => coatModel([part('sphere')], { ...base, howFar: h, drips: 0 }).mesh!.bounds.min[1];
    expect(low(0.2)).toBeGreaterThan(low(0.5));
    expect(low(0.5)).toBeGreaterThan(low(0.9));
    expect(low(1)).toBeLessThan(-0.9);
    expect(area(0.5)).toBeGreaterThan(area(0.1));
  });

  it('drips hang below the edge', () => {
    const low = (d: number) => coatModel([part('sphere')], { ...base, howFar: 0.4, wavy: 0, drips: d }).mesh!.bounds.min[1];
    expect(low(1)).toBeLessThan(low(0) - 0.02);
  });

  it('is deterministic for a seed and differs for another', () => {
    const a = coatModel([part('torus')], base).mesh!;
    const b = coatModel([part('torus')], base).mesh!;
    const c = coatModel([part('torus')], { ...base, seed: 7 }).mesh!;
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(a.triangleCount === c.triangleCount && Array.from(a.positions).every((v, i) => v === c.positions[i])).toBe(false);
  });

  it('counts the drips and handles an empty model', () => {
    expect(coatModel([part('sphere')], { ...base, drips: 0 }).dripCount).toBe(0);
    expect(coatModel([part('sphere')], { ...base, drips: 0.5 }).dripCount).toBe(6);
    expect(coatModel([], base).mesh).toBeNull();
  });
});
