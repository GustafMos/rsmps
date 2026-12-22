import { describe, expect, it } from 'vitest';
import type { CurveValue } from '../types';
import { blendCurves, blendCurvesToEdit, evalCurve, presetLinear } from './util-curve';

describe('blendCurvesToEdit', () => {
  const bent: CurveValue = { keys: [{ t: 0, v: 0, interp: 'smooth' }, { t: 0.4, v: 0.7, interp: 'smooth' }, { t: 1, v: 1, interp: 'smooth' }] };
  it('gives the few points of both curves, on the exact blend', () => {
    const e = blendCurvesToEdit(presetLinear(), bent, 0.5);
    expect(e.keys.map((k) => k.t)).toEqual([0, 0.4, 1]);
    const exact = blendCurves(presetLinear(), bent, 0.5);
    expect(exact.keys).toHaveLength(65);
    for (const t of [0, 0.2, 0.4, 0.7, 1]) expect(Math.abs(evalCurve(e, t) - evalCurve(exact, t))).toBeLessThan(0.06);
  });
  it('at a key it is that key, point for point', () => {
    expect(blendCurvesToEdit(presetLinear(), bent, 0)).toEqual(presetLinear());
    expect(blendCurvesToEdit(presetLinear(), bent, 1)).toEqual(bent);
  });
});
