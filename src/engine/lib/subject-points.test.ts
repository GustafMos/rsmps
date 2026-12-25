import { describe, expect, it } from 'vitest';
import { dragPoint, editSlot, parsePoints, pointAt, setPoint, slotOf, MIDDLE } from './subject-points';

describe('subject points list', () => {
  it('reads the text, forgiving bad input', () => {
    expect(parsePoints('0.53 0.27, 0.22 0.42')).toEqual([[0.53, 0.27], [0.22, 0.42]]);
    expect(parsePoints('2 -1; -, nonsense\n0.5,')).toEqual([[1, 0], null, null, null]);
    expect(parsePoints('[[0.1,0.2], [0.3, 0.4]]')).toEqual([[0.1, 0.2], [0.3, 0.4]]);
    expect(parsePoints(undefined)).toEqual([]);
    expect(parsePoints('  ')).toEqual([]);
    expect(parsePoints('0.123456789 0.5')).toEqual([[0.123456789, 0.5]]);
  });

  it('wraps like a Media Switcher, over the list or over Pictures', () => {
    const list = parsePoints('0.1 0.1, 0.2 0.2, 0.3 0.3');
    expect([0, 2, 3, -1, 1.9].map((i) => slotOf(list, i, 0))).toEqual([0, 2, 0, 2, 1]);
    expect(slotOf(list, 5, 22)).toBe(5);
    expect(pointAt(list, slotOf(list, 5, 22))).toEqual(MIDDLE);
    expect(slotOf(list, 23, 22)).toBe(1);
    expect(pointAt([], slotOf([], 7, 0))).toEqual(MIDDLE);
  });

  it('a tap past the end of a growing list makes a new entry, never overwrites an earlier one', () => {
    const list = parsePoints('0.1 0.1');
    expect(editSlot(list, 1, 0)).toBe(1);
    expect(editSlot(list, 4, 0)).toBe(4);
    expect(editSlot(list, -1, 0)).toBe(0);
    expect(editSlot(list, 23, 22)).toBe(1);
    expect(setPoint('0.1 0.1', 3, [0.6, 2])).toBe('0.1 0.1, -, -, 0.6 1');
    expect(setPoint('0.1 0.1, 0.2 0.2', 0, [0.9, 0.8])).toBe('0.9 0.8, 0.2 0.2');
  });

  it('turns a finger on screen into a place on the picture', () => {
    const r = { left: 100, top: 50, width: 400, height: 200 };
    expect(dragPoint({ x: 300, y: 100 }, r)).toEqual([0.5, 0.25]);
    expect(dragPoint({ x: 290, y: 90 }, r, { x: 10, y: 10 })).toEqual([0.5, 0.25]);
    expect(dragPoint({ x: 0, y: 999 }, r)).toEqual([0, 1]);
    expect(dragPoint({ x: 233, y: 50 }, r)).toEqual([0.333, 0]);
  });
});
