import { describe, expect, it } from 'vitest';
import { changeRadius, FALLOFF_SHAPES, falloffWeight, falloffWeights, pinchRadius, seeded } from './falloff';

describe('falloff', () => {
  it('lists the seven shapes with pro labels', () => {
    expect(FALLOFF_SHAPES.map((s) => s.value)).toEqual(['smooth', 'sphere', 'root', 'sharp', 'linear', 'constant', 'random']);
    expect(FALLOFF_SHAPES.map((s) => s.label)).toEqual(['Smooth', 'Sphere', 'Root', 'Sharp', 'Linear', 'Constant', 'Random']);
  });
  it('every shape is 1 at the centre and 0 at the radius and beyond (constant / random stop at the radius)', () => {
    for (const { value } of FALLOFF_SHAPES) {
      if (value !== 'random') expect(falloffWeight(value, 0, 10, 3)).toBe(1);
      expect(falloffWeight(value, 10, 10, 3)).toBe(0);
      expect(falloffWeight(value, 99, 10, 3)).toBe(0);
      expect(falloffWeight(value, 1, 0, 3)).toBe(0);
    }
  });
  it('has the documented curves at half way (t = 0.5)', () => {
    expect(falloffWeight('smooth', 5, 10)).toBeCloseTo(0.5);
    expect(falloffWeight('sphere', 5, 10)).toBeCloseTo(Math.sqrt(0.75));
    expect(falloffWeight('root', 5, 10)).toBeCloseTo(Math.SQRT1_2);
    expect(falloffWeight('sharp', 5, 10)).toBeCloseTo(0.25);
    expect(falloffWeight('linear', 5, 10)).toBeCloseTo(0.5);
    expect(falloffWeight('constant', 9.99, 10)).toBe(1);
    expect(falloffWeight('smooth', 2.5, 10)).toBeCloseTo(0.84375);
  });
  it('random is stable per seed, 0..1, and differs between seeds', () => {
    expect(falloffWeight('random', 1, 10, 4)).toBe(falloffWeight('random', 1, 10, 4));
    const vals = new Set([1, 2, 3, 4, 5, 6].map((s) => falloffWeight('random', 1, 10, s)));
    expect(vals.size).toBeGreaterThan(4);
    for (const v of vals) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    expect(seeded(3)).toBe(seeded(3));
  });
  it('weights a list of 2D or 3D points around the centre one, with a per-axis metric', () => {
    const pts = [[0, 0], [1, 0], [0, 1], [5, 5]];
    const w = falloffWeights('linear', pts, 0, 2);
    expect(w[0]).toBe(1);
    expect(w[1]).toBeCloseTo(0.5);
    expect(w[3]).toBe(0);
    const wide = falloffWeights('linear', pts, 0, 2, [2, 1]); // x counts double
    expect(wide[1]).toBe(0);
    expect(wide[2]).toBeCloseTo(0.5);
    const w3 = falloffWeights('linear', [[0, 0, 0], [0, 0, 1], [0, 0, 3]], 0, 2);
    expect(w3).toEqual([1, 0.5, 0]);
    expect(falloffWeights('linear', pts, 9, 2)).toEqual([0, 0, 0, 0]);
  });
  it('the wheel changes the radius by about 10% a notch and stays in range', () => {
    expect(changeRadius(1, -100, { min: 0.05, max: 1.5 })).toBeCloseTo(Math.exp(0.1));
    expect(changeRadius(1, 100, { min: 0.05, max: 1.5 })).toBeLessThan(1);
    expect(changeRadius(1.4, -1000, { min: 0.05, max: 1.5 })).toBe(1.5);
    expect(changeRadius(0.06, 1000, { min: 0.05, max: 1.5 })).toBe(0.05);
  });
  it('a pinch scales the radius at the start of the pinch', () => {
    expect(pinchRadius(0.4, 1.5, { min: 0.05, max: 1.5 })).toBeCloseTo(0.6);
    expect(pinchRadius(0.4, 0, { min: 0.05, max: 1.5 })).toBe(0.4);
    expect(pinchRadius(0.4, 10, { min: 0.05, max: 1.5 })).toBe(1.5);
  });
});
