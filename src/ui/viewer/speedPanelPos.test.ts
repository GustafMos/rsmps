import { describe, expect, it } from 'vitest';
import { clampSpeedPos, parseSpeedPos, sanitiseSpeedPos } from './speedPanelPos';

describe('sanitiseSpeedPos', () => {
  it('keeps a good value', () => expect(sanitiseSpeedPos({ x: 10.4, y: 20, folded: true })).toEqual({ x: 10, y: 20, folded: true }));
  it('falls back to the default place for junk', () => {
    expect(sanitiseSpeedPos(null)).toEqual({ x: null, y: null, folded: false });
    expect(sanitiseSpeedPos([1, 2])).toEqual({ x: null, y: null, folded: false });
    expect(sanitiseSpeedPos({ x: 'a', y: 3, folded: 'yes' })).toEqual({ x: null, y: null, folded: false });
    expect(sanitiseSpeedPos({ x: Infinity, y: 3 })).toEqual({ x: null, y: null, folded: false });
  });
  it('needs both coordinates', () => expect(sanitiseSpeedPos({ x: 5, folded: true })).toEqual({ x: null, y: null, folded: true }));
});

describe('parseSpeedPos', () => {
  it('reads JSON and survives broken text', () => {
    expect(parseSpeedPos('{"x":1,"y":2,"folded":false}')).toEqual({ x: 1, y: 2, folded: false });
    expect(parseSpeedPos('{oops')).toEqual({ x: null, y: null, folded: false });
    expect(parseSpeedPos(null)).toEqual({ x: null, y: null, folded: false });
  });
});

describe('clampSpeedPos', () => {
  it('keeps the head inside the window', () => {
    expect(clampSpeedPos(-50, -5, 320, 1000, 800)).toEqual({ x: 0, y: 0 });
    expect(clampSpeedPos(900, 790, 320, 1000, 800)).toEqual({ x: 680, y: 764 });
    expect(clampSpeedPos(100, 200, 320, 1000, 800)).toEqual({ x: 100, y: 200 });
  });
  it('a window narrower than the panel pins it to the left', () => expect(clampSpeedPos(40, 10, 320, 300, 800).x).toBe(0));
});
