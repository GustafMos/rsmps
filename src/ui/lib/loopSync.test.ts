import { describe, expect, it } from 'vitest';
import { clockOf } from '../../engine/lib/clock';
import { convertRate, everyText, jumpsAtLoop, plainSeconds, timesText } from './loopSync';

const loopOf = (p: { fps: number; duration: number; loop: boolean; loopLength?: number }) => clockOf(p).loopSeconds;

describe('loop sync words', () => {
  it('shows the value as x-times', () => {
    expect(timesText(1)).toBe('x1');
    expect(timesText(3)).toBe('x3');
    expect(timesText(0)).toBe('x0');
    expect(timesText(-2)).toBe('x-2');
    expect(timesText(1.5)).toBe('x1.5');
  });
  it('says the plain time', () => {
    expect(everyText(1, 4)).toBe('every 4 s');
    expect(everyText(2, 4)).toBe('every 2 s');
    expect(everyText(3, 4)).toBe('every 1.33 s');
    expect(everyText(8, 4)).toBe('every 0.5 s');
    expect(everyText(0, 4)).toBe('still');
    expect(everyText(-2, 4)).toBe('every 2 s, backwards');
    expect(everyText(1, 150)).toBe('every 2 min 30 s');
  });
  it('follows the project Loop, including a loop length shorter than the project', () => {
    expect(everyText(1, loopOf({ fps: 25, duration: 4, loop: true }))).toBe('every 4 s');
    expect(everyText(1, loopOf({ fps: 25, duration: 4, loop: true, loopLength: 2 }))).toBe('every 2 s');
    expect(everyText(2, loopOf({ fps: 25, duration: 8, loop: true, loopLength: 2 }))).toBe('every 1 s');
  });
  it('formats seconds', () => {
    expect(plainSeconds(12.34)).toBe('12.3 s');
    expect(plainSeconds(0.04)).toBe('0.04 s');
    expect(plainSeconds(120)).toBe('2 min');
  });
});

describe('per loop / per second', () => {
  it('keeps the speed when the unit changes', () => {
    expect(convertRate(2, true, 4)).toBe(0.5);
    expect(convertRate(0.5, false, 4)).toBe(2);
    expect(convertRate(-3, true, 4)).toBe(-0.75);
    expect(convertRate(0.37, false, 4)).toBe(1);
  });
  it('rounds per loop to a whole number that is only 0 when the speed was 0', () => {
    expect(convertRate(0.01, false, 4)).toBe(1);
    expect(convertRate(-0.01, false, 4)).toBe(-1);
    expect(convertRate(0, false, 4)).toBe(0);
  });
  it('holds the setting inside its own range, with a positive minimum lowered per second', () => {
    expect(convertRate(1, true, 4, 1, 16)).toBe(0.25);
    expect(convertRate(8, false, 4, 1, 16)).toBe(16);
  });
  it('says when a per second speed does not come round with the project', () => {
    expect(jumpsAtLoop(0.5, 4, true)).toBe(false);
    expect(jumpsAtLoop(0.3, 4, true)).toBe(true);
    expect(jumpsAtLoop(0.3, 4, false)).toBe(false);
  });
});
