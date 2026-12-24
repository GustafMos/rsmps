import { describe, expect, it } from 'vitest';
import { stepWall, type WallState } from './feel';

const go = (last: WallState | null, seconds: number, open: number) => stepWall(last, { present: true, seconds, open, item: 1, count: 4 });

describe('what a TV Wall remembers on a page', () => {
  it('shakes the set that was tapped open', () => {
    const a = go(null, 0, 0);
    const b = go(a.state, 0.02, 0.1);
    expect(b.opening).toBe(true);
    b.state.set = 2;
    const c = go(b.state, 0.04, 0.2);
    expect(c.opening).toBe(false);
    expect(c.shake()).toMatchObject({ set: 2 });
  });

  it('folds to a line before it flies back', () => {
    let last = go(null, 0, 1).state;
    let t = 0;
    const step = (open: number) => {
      const now = go(last, (t += 0.05), open);
      last = now.state;
      return now;
    };
    step(1);
    expect(step(0.6).open).toBe(1);
    const mid = step(0.2);
    expect(mid.collapse).toBeGreaterThan(0.2);
    for (let i = 0; i < 8; i++) step(0);
    expect(last.shown).toBeLessThan(0.8);
    for (let i = 0; i < 30; i++) step(0);
    expect(last.shown).toBe(0);
  });

  it('springs toward the pointed set', () => {
    let last = go(null, 0, 0).state;
    last.on = 1;
    for (let i = 1; i < 60; i++) {
      last = go(last, i / 60, 0).state;
      last.on = 1;
    }
    expect(last.lean[1]).toBeCloseTo(1, 2);
    expect(last.lean[0]).toBe(0);
  });
});
