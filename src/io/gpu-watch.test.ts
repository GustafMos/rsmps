import { describe, expect, it } from 'vitest';
import { GpuRecovery } from './gpu-watch';

describe('GpuRecovery', () => {
  it('never resets for out of memory', () => {
    const r = new GpuRecovery();
    expect(r.shouldReset('The GPU ran out of memory: x', 0)).toBe(false);
  });
  it('resets on the first validation error, not again within 2 s', () => {
    const r = new GpuRecovery();
    expect(r.shouldReset('GPU error: bad texture', 1000)).toBe(true);
    expect(r.shouldReset('GPU error: bad texture', 2500)).toBe(false);
    expect(r.shouldReset('GPU error: bad texture', 3100)).toBe(true);
  });
  it('allows at most 3 resets in 60 s', () => {
    const r = new GpuRecovery();
    expect(r.shouldReset('GPU error: a', 0)).toBe(true);
    expect(r.shouldReset('GPU error: a', 5000)).toBe(true);
    expect(r.shouldReset('GPU error: a', 10000)).toBe(true);
    expect(r.shouldReset('GPU error: a', 20000)).toBe(false);
    expect(r.shouldReset('GPU error: a', 60001)).toBe(true);
  });
});
