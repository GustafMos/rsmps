import { describe, expect, it } from 'vitest';
import { clockFieldView, patchLoop, patchLoops } from './clockFields';

const P = (duration: number, loopLength?: number, fps = 25) => ({ duration, fps, loop: true, ...(loopLength !== undefined ? { loopLength } : {}) });

describe('transport clock fields', () => {
  it('a plain project shows 1 loop', () => {
    const v = clockFieldView(P(4));
    expect(v.loopSeconds).toBe(4);
    expect(v.length).toEqual({ value: 1, unit: 'loop', whole: true });
  });
  it('shows whole loops, and seconds when the length is not a multiple', () => {
    expect(clockFieldView(P(12, 4)).length).toEqual({ value: 3, unit: 'loops', whole: true });
    expect(clockFieldView(P(10, 4)).length).toEqual({ value: 10, unit: 's', whole: false });
  });
  it('typing Loop on a 1-loop project changes both (old habits)', () => {
    expect(patchLoop(P(4), 8, false)).toEqual({ duration: 8, loopLength: undefined });
  });
  it('typing Loop on a 3-loop project keeps 3 loops', () => {
    expect(patchLoop(P(12, 4), 2, false)).toEqual({ duration: 6, loopLength: 2 });
  });
  it('typing Loop when the length is not whole or is set by the Media Timeline only changes the loop', () => {
    expect(patchLoop(P(10, 4), 2, false)).toEqual({ loopLength: 2 });
    expect(patchLoop(P(10), 10, false)).toEqual({ duration: 10, loopLength: undefined });
    expect(patchLoop(P(4), 2, true)).toEqual({ loopLength: 2 });
    expect(patchLoop(P(4), 4, true)).toEqual({ loopLength: 4 });
  });
  it('Length in loops writes duration = loop x n', () => {
    expect(patchLoops(P(4), 3)).toEqual({ duration: 12, loopLength: 4 });
    expect(patchLoops(P(12, 4), 1)).toEqual({ duration: 4, loopLength: undefined });
    expect(patchLoops(P(10, 4), 2)).toEqual({ duration: 8, loopLength: 4 });
  });
});
