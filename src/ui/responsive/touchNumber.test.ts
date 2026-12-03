import { describe, expect, it } from 'vitest';
import { isWideRange, scrubRate, scrubIntent, stepValue, wantsSteppers } from './touchNumber';

describe('scrubIntent', () => {
  it('waits inside the slop (a tap may follow)', () => {
    expect(scrubIntent(3, 2)).toBe('undecided');
  });
  it('horizontal drags scrub, vertical ones are page scroll', () => {
    expect(scrubIntent(20, 4)).toBe('scrub');
    expect(scrubIntent(-20, 8)).toBe('scrub');
    expect(scrubIntent(4, 30)).toBe('scroll');
    expect(scrubIntent(14, 14)).toBe('scroll'); // a diagonal is ambiguous: scrolling wins
  });
});

describe('stepValue', () => {
  it('adds and subtracts one step without float dust', () => {
    expect(stepValue(0.2, 1, { step: 0.1 })).toBe(0.3);
    expect(stepValue(0.3, -1, { step: 0.1 })).toBe(0.2);
    expect(stepValue(1.005, 1, { step: 0.01 })).toBe(1.015);
  });
  it('clamps to the range', () => {
    expect(stepValue(0.95, 1, { step: 0.1, max: 1 })).toBe(1);
    expect(stepValue(1, -1, { step: 5, min: 1 })).toBe(1);
  });
  it('moves integers by at least one', () => {
    expect(stepValue(24, 1, { step: 0.1, integer: true })).toBe(25);
    expect(stepValue(24, -1, { step: 2, integer: true })).toBe(22);
  });
});

describe('wantsSteppers', () => {
  it('only on touch and only when there is room', () => {
    expect(wantsSteppers(true, 300)).toBe(true);
    expect(wantsSteppers(true, 92)).toBe(false);
    expect(wantsSteppers(false, 300)).toBe(false);
  });
});

describe('scrubRate', () => {
  const from = { step: 0.01, min: -1e6, max: 1e6, defaultValue: 0 };
  it('a huge default-0 range scrubs gently (Animate From)', () => {
    expect(isWideRange(from)).toBe(true);
    expect(scrubRate(0, from) * 100).toBeCloseTo(0.5, 6);
  });
  it('is proportional to the value at the start of the drag', () => {
    expect(scrubRate(1000, from) * 100).toBeCloseTo(500, 6);
  });
  it('keeps the old rate for a 0..1 field', () => {
    const o = { step: 0.01, min: 0, max: 1 };
    expect(isWideRange(o)).toBe(false);
    expect(scrubRate(0.5, o)).toBeCloseTo(0.0025, 8);
  });
  it('keeps the default-based narrowing for blur-like 0..400 default 8', () => {
    const o = { step: 0.1, min: 0, max: 400, defaultValue: 8 };
    expect(isWideRange(o)).toBe(false);
    expect(scrubRate(8, o)).toBeCloseTo(0.1 / Math.min(12, 400 / 1280), 8);
  });
  it('respects scrubSpan', () => {
    expect(scrubRate(0, { ...from, scrubSpan: 40 })).toBeCloseTo(0.1, 8);
  });
  it('integer +-1e6 field with step 1 moves 0.5 per px at 0', () => {
    expect(scrubRate(0, { step: 1, min: -1e6, max: 1e6 })).toBe(0.5);
  });
  it('a small integer range is never widened by its default (Repeats per loop 0..64, default 1)', () => {
    const o = { step: 1, min: 0, max: 64, defaultValue: 1 };
    expect(scrubRate(1, o)).toBeCloseTo(64 / 400, 8); // about 6 px per repeat, not 1 px
  });
});
