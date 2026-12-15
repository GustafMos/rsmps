import { describe, expect, it } from 'vitest';
import { clockOf } from '../../engine/lib/clock';
import { everyText, plainSeconds, timesText } from './loopSync';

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
