import { describe, expect, it } from 'vitest';
import { forwardShare, smokePhase, smokePhaseRel, SMOKE_PHASE } from './smoke-light';

describe('smoke phase function', () => {
  it('integrates to 1 over all directions, whatever the forward share', () => {
    for (const f of [0, SMOKE_PHASE.forward, 0.93]) {
      const n = 4000;
      let s = 0;
      for (let i = 0; i < n; i++) s += smokePhase(-1 + (2 * (i + 0.5)) / n, f) * 2 * Math.PI * (2 / n);
      expect(s).toBeCloseTo(1, 4);
    }
  });

  it('has a forward peak; side light is 1; no glow is even', () => {
    expect(smokePhaseRel(0)).toBeCloseTo(1, 12);
    expect(smokePhaseRel(1)).toBeGreaterThan(8);
    expect(smokePhaseRel(-1)).toBeLessThan(1);
    expect(smokePhaseRel(1)).toBeGreaterThan(smokePhaseRel(0.5));
    expect(smokePhaseRel(1, forwardShare(0))).toBeCloseTo(1, 12);
    expect(forwardShare(SMOKE_PHASE.glow)).toBeCloseTo(SMOKE_PHASE.forward, 12);
  });
});
