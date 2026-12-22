import { describe, expect, it } from 'vitest';
import { DEFAULT_SPEED_PHONE_POS, DEFAULT_SPEED_POS, clampSpeedPos, clampSpeedSize, parseSpeedPos, sanitiseSpeedPos } from './speedPanelPos';

const none = { x: null, y: null, w: null, h: null };

describe('sanitiseSpeedPos', () => {
  it('keeps a good value', () => expect(sanitiseSpeedPos({ x: 10.4, y: 20, folded: true, w: 250.6, h: 300 })).toEqual({ x: 10, y: 20, folded: true, w: 251, h: 300 }));
  it('falls back to the default place for junk', () => {
    expect(sanitiseSpeedPos(null)).toEqual(DEFAULT_SPEED_POS);
    expect(sanitiseSpeedPos([1, 2])).toEqual(DEFAULT_SPEED_POS);
    expect(sanitiseSpeedPos({ x: 'a', y: 3, folded: 'yes', w: 'b', h: NaN })).toEqual({ ...none, folded: false });
    expect(sanitiseSpeedPos({ x: Infinity, y: 3, w: -5 })).toEqual({ ...none, folded: false });
  });
  it('needs both coordinates', () => expect(sanitiseSpeedPos({ x: 5, folded: true })).toEqual({ ...none, folded: true }));
  it('never remembers a size below the minimum', () => expect(sanitiseSpeedPos({ w: 10, h: 10 })).toMatchObject({ w: 180, h: 120 }));
});

describe('parseSpeedPos', () => {
  it('reads JSON (also from before sizes existed) and survives broken text', () => {
    expect(parseSpeedPos('{"x":1,"y":2,"folded":false}')).toEqual({ ...none, x: 1, y: 2, folded: false });
    expect(parseSpeedPos('{oops')).toEqual(DEFAULT_SPEED_POS);
    expect(parseSpeedPos(null)).toEqual(DEFAULT_SPEED_POS);
  });
  it('a phone starts folded and remembers unfolding', () => {
    expect(parseSpeedPos(null, DEFAULT_SPEED_PHONE_POS).folded).toBe(true);
    expect(parseSpeedPos('{"folded":false}', DEFAULT_SPEED_PHONE_POS).folded).toBe(false);
  });
});

describe('clampSpeedPos', () => {
  it('keeps the head inside the window', () => {
    expect(clampSpeedPos(-50, -5, 320, 1000, 800)).toEqual({ x: 0, y: 0 });
    expect(clampSpeedPos(900, 790, 320, 1000, 800)).toEqual({ x: 680, y: 764 });
    expect(clampSpeedPos(100, 200, 320, 1000, 800)).toEqual({ x: 100, y: 200 });
  });
  it('shifts up so the whole height is on screen', () => expect(clampSpeedPos(8, 780, 240, 390, 844, 200)).toEqual({ x: 8, y: 644 }));
  it('a window narrower than the panel pins it to the left', () => expect(clampSpeedPos(40, 10, 320, 300, 800).x).toBe(0));
});

describe('clampSpeedSize', () => {
  it('holds the size between the minimum and the window less 8 px', () => {
    expect(clampSpeedSize(50, 50, 390, 844)).toEqual({ w: 180, h: 120 });
    expect(clampSpeedSize(900, 900, 390, 844)).toEqual({ w: 382, h: 836 });
    expect(clampSpeedSize(250, 300, 390, 844)).toEqual({ w: 250, h: 300 });
  });
});
