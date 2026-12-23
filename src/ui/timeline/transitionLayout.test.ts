import { describe, expect, it } from 'vitest';
import { cutTrimSide, transitionBlockLayout } from './transitionLayout';

describe('transitionBlockLayout', () => {
  it('a very short block keeps a tap target, has its grips outside and no text', () => {
    expect(transitionBlockLayout(0.1, 60, false)).toEqual({ box: 24, drawn: 6, grip: 12, inside: false, label: '' });
    expect(transitionBlockLayout(0.1, 60, true)).toMatchObject({ box: 40, inside: false, label: '' });
  });

  it('a long block holds its grips and its length', () => {
    expect(transitionBlockLayout(1, 60, false)).toEqual({ box: 60, drawn: 60, grip: 12, inside: true, label: '1 s' });
    expect(transitionBlockLayout(3, 60, true)).toMatchObject({ inside: true, label: '3 s' });
  });

  it('on a finger the grips go outside until both and a tap area fit', () => {
    expect(transitionBlockLayout(1, 60, true)).toMatchObject({ inside: false, label: '1 s' });
    expect(transitionBlockLayout(2, 60, true).inside).toBe(true);
  });
});

describe('cutTrimSide: a press on the "+" of a cut', () => {
  it('stays a click until the pointer moves past the threshold', () => {
    expect(cutTrimSide(-5, 3, false)).toBeNull();
    expect(cutTrimSide(-5, -4, false)).toBe('r');
    expect(cutTrimSide(-5, 6, true)).toBeNull();
    expect(cutTrimSide(-5, 7, true)).toBe('r');
  });
  it('takes the side that was pressed, whichever way it moves', () => {
    expect(cutTrimSide(-9, 20, false)).toBe('r');
    expect(cutTrimSide(9, -20, false)).toBe('l');
  });
  it('right on the cut: the side it moves away from', () => {
    expect(cutTrimSide(0, -20, false)).toBe('r');
    expect(cutTrimSide(0.5, 20, false)).toBe('l');
  });
});
