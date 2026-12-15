import { describe, expect, it } from 'vitest';
import { clockOf, frameDistance, phaseAt, wholeLoops } from './clock';
import { loopClockOf } from './loop-snap';

/** The numbers every reader computed by hand before the split (duration = loop length). */
const OLD = (duration: number, fps: number) => Math.max(1, Math.round(duration * fps));
const oldOffset = (from: number, to: number, loop: boolean, total: number) => {
  const d = to - from;
  if (!loop) return d;
  const m = ((d % total) + total) % total;
  return m > total / 2 ? m - total : m;
};
const oldPhase = (frame: number, loop: boolean, total: number) => (loop || frame < 0 ? (((frame % total) + total) % total) / total : frame / total);

describe('clockOf', () => {
  it('with loopLength absent the loop is the project length (today\'s numbers)', () => {
    for (const [duration, fps] of [[4, 25], [0.01, 30], [3.3, 24], [10, 60]] as const) {
      const c = clockOf({ duration, fps, loop: true });
      expect(c.loopSeconds).toBe(duration);
      expect(c.loopFrames).toBe(OLD(duration, fps));
      expect(c.totalFrames).toBe(OLD(duration, fps));
    }
  });
  it('a set loopLength gives its own frames; totalFrames stays the project length', () => {
    const c = clockOf({ duration: 12, loopLength: 4, fps: 25, loop: true });
    expect(c.loopSeconds).toBe(4);
    expect(c.loopFrames).toBe(100);
    expect(c.totalFrames).toBe(300);
    expect(wholeLoops(c)).toBe(3);
  });
  it('ignores an unusable loopLength', () => {
    expect(clockOf({ duration: 4, loopLength: 0, fps: 25, loop: true }).loopFrames).toBe(100);
    expect(clockOf({ duration: 4, loopLength: Number.NaN, fps: 25, loop: true }).loopFrames).toBe(100);
    expect(clockOf({ duration: 4, loopLength: -2, fps: 25, loop: true }).loopSeconds).toBe(4);
  });
  it('wholeLoops is null when the length is not a whole number of loops', () => {
    expect(wholeLoops(clockOf({ duration: 10, loopLength: 4, fps: 25, loop: true }))).toBeNull();
    expect(wholeLoops(clockOf({ duration: 4, fps: 25, loop: true }))).toBe(1);
  });
});

describe('phaseAt', () => {
  it('matches the old phase exactly when loopLength is absent', () => {
    for (const loop of [true, false]) {
      const c = clockOf({ duration: 3.3, fps: 24, loop });
      for (const f of [-30, -1, 0, 1, 17, 78, 79, 80, 200, 5000]) expect(phaseAt(f, c)).toBe(oldPhase(f, loop, OLD(3.3, 24)));
    }
  });
  it('is the position in the MASTER loop', () => {
    const c = clockOf({ duration: 12, loopLength: 4, fps: 25, loop: true });
    expect(phaseAt(0, c)).toBe(0);
    expect(phaseAt(50, c)).toBe(0.5);
    expect(phaseAt(100, c)).toBe(0);
    expect(phaseAt(250, c)).toBe(0.5);
  });
  it('loop off runs on past 1', () => {
    const c = clockOf({ duration: 4, loopLength: 2, fps: 10, loop: false });
    expect(phaseAt(30, c)).toBe(1.5);
  });
});

describe('frameDistance', () => {
  it('matches the old frameOffset exactly when loopLength is absent', () => {
    for (const loop of [true, false]) {
      const c = clockOf({ duration: 2.5, fps: 24, loop });
      const total = OLD(2.5, 24);
      for (const from of [0, 1, 30, 59]) for (const to of [0, 1, 29, 58, 59, 61, 120, 300]) expect(frameDistance(from, to, c)).toBe(oldOffset(from, to, loop, total));
    }
  });
  it('wraps over the loop, the short way round', () => {
    const c = clockOf({ duration: 12, loopLength: 4, fps: 25, loop: true });
    expect(frameDistance(99, 0, c)).toBe(1);
    expect(frameDistance(0, 99, c)).toBe(-1);
    expect(frameDistance(299, 0, c)).toBe(1); // the end of the project is one step before its start
  });
  it('is the plain difference with Loop off', () => {
    expect(frameDistance(10, 3, clockOf({ duration: 4, fps: 25, loop: false }))).toBe(-7);
  });
});

describe('loopClockOf', () => {
  it('is built from the clock', () => {
    expect(loopClockOf({ loop: true, duration: 4, fps: 25 })).toEqual({ loop: true, frames: 100, fps: 25 });
    expect(loopClockOf({ loop: true, duration: 12, loopLength: 4, fps: 25 })).toEqual({ loop: true, frames: 100, fps: 25 });
  });
});
