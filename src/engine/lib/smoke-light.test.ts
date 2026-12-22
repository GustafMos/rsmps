import { describe, expect, it } from 'vitest';
import { SMOKE_EVEN, SMOKE_FORWARD, SMOKE_LIGHT_WGSL, smokePhase } from './smoke-light';

describe('the shared smoke light rule', () => {
  const cs = Array.from({ length: 401 }, (_, i) => -1 + i / 200);

  it('never under 1, and exactly 1 for front and side light', () => {
    for (const c of cs) expect(smokePhase(c)).toBeGreaterThanOrEqual(1);
    for (const c of [-1, -0.5, 0]) expect(smokePhase(c)).toBe(1);
  });

  it('peaks with the light behind the smoke', () => {
    const top = smokePhase(1);
    expect(top).toBeCloseTo(6.85, 6);
    for (const c of cs) expect(smokePhase(c)).toBeLessThanOrEqual(top);
    expect(smokePhase(0.9)).toBeGreaterThan(smokePhase(0.6));
  });

  it('the WGSL uses the same constants as the CPU code', () => {
    expect(SMOKE_LIGHT_WGSL).toContain('fn smokePhase(c: f32) -> f32');
    expect(SMOKE_LIGHT_WGSL).toContain(`let g = ${SMOKE_FORWARD};`);
    expect(SMOKE_LIGHT_WGSL).toContain(`max(1.0, ${SMOKE_EVEN} + ${1 - SMOKE_EVEN} * hg)`);
    expect(1 - SMOKE_EVEN).toBeCloseTo(0.65, 12);
  });
});
