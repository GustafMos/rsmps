import { describe, expect, it } from 'vitest';
import { CACHE_LIMIT_SETTING, FILL_STILL, fillCacheText, fillRestMs, hasSpareBeforeNextFrame, nextMissing, planFill, spareWhilePlaying, STARVED_WAIT_MS, updateEstimate } from './fill-cache';

const setOf = (...f: number[]) => {
  const s = new Set(f);
  return (x: number) => s.has(x);
};

describe('nextMissing', () => {
  it('starts at the playhead and wraps round', () => {
    expect(nextMissing(3, 6, setOf(3, 4))).toBe(5);
    expect(nextMissing(4, 6, setOf(4, 5, 0))).toBe(1);
    expect(nextMissing(0, 4, setOf())).toBe(0);
  });
  it('is null when everything is there, and copes with odd input', () => {
    expect(nextMissing(2, 3, setOf(0, 1, 2))).toBeNull();
    expect(nextMissing(0, 0, setOf())).toBeNull();
    expect(nextMissing(-1, 4, setOf(3))).toBe(0);
    expect(nextMissing(9, 4, setOf())).toBe(1);
  });
});

describe('planFill', () => {
  const base = { total: 10, from: 0, bytes: 0, maxBytes: 1000 };
  it('picks the next missing frame', () => {
    expect(planFill({ ...base, from: 4, has: setOf(4, 5) })).toEqual({ kind: 'next', frame: 6, cached: 2 });
  });
  it('is done when all frames are cached', () => {
    expect(planFill({ ...base, has: () => true, bytes: 500 })).toEqual({ kind: 'done', cached: 10 });
  });
  it('stops, with the count that fit, when one more frame would not fit the memory limit', () => {
    // 5 frames of 100 bytes in a 560 byte cache: a sixth (110 with margin) does not fit
    expect(planFill({ ...base, has: (f) => f < 5, bytes: 500, maxBytes: 560 })).toEqual({ kind: 'full', cached: 5 });
    expect(planFill({ ...base, has: (f) => f < 5, bytes: 500, maxBytes: 700 }).kind).toBe('next');
  });
  it('starts when nothing is cached yet, and is full at once with no memory at all', () => {
    expect(planFill({ ...base, has: () => false }).kind).toBe('next');
    expect(planFill({ ...base, has: () => false, maxBytes: 0 })).toEqual({ kind: 'full', cached: 0 });
  });
});

describe('spare time', () => {
  it('needs the estimate plus a margin before the next frame', () => {
    expect(hasSpareBeforeNextFrame(40, 10)).toBe(true);
    expect(hasSpareBeforeNextFrame(14, 10)).toBe(false);
    expect(hasSpareBeforeNextFrame(5, 0)).toBe(true);
  });
  it('estimates smoothly but believes a slow frame at once', () => {
    expect(updateEstimate(40, 100)).toBe(100);
    expect(updateEstimate(100, 10)).toBeCloseTo(73);
    expect(updateEstimate(40, NaN)).toBe(40);
  });
});

describe('fillCacheText', () => {
  const info = { on: true, cached: 120, total: 300, why: '' };
  it('says where it is in plain words', () => {
    expect(fillCacheText({ ...info, state: 'filling' })).toBe('Caching 120 of 300 frames');
    expect(fillCacheText({ ...info, state: 'done', cached: 300 })).toBe('All 300 frames cached');
    expect(fillCacheText({ ...info, state: 'off' })).toBe('');
  });
  it('names the setting to raise when memory is full', () => {
    const t = fillCacheText({ ...info, state: 'full', cached: 210 });
    expect(t).toContain('210 of 300 frames fit');
    expect(t).toContain(CACHE_LIMIT_SETTING);
  });
  it('gives the reason when it cannot work', () => {
    expect(fillCacheText({ ...info, state: 'unavailable', why: 'Live source.' })).toBe('Live source.');
    expect(fillCacheText({ ...info, state: 'filling' }, true)).toBe('120/300');
  });
});

describe('spareWhilePlaying', () => {
  it('goes when there is room, whatever the wait', () => {
    expect(spareWhilePlaying(40, 10, 0)).toBe(true);
  });
  it('waits when there is no room and it has not waited long', () => {
    expect(spareWhilePlaying(5, 10, STARVED_WAIT_MS - 1)).toBe(false);
  });
  it('goes anyway when starved past the bound', () => {
    expect(spareWhilePlaying(0, 10, STARVED_WAIT_MS)).toBe(true);
  });
});

describe('Fill cache says why it is slow', () => {
  it('adds the reason to the progress line while filling', async () => {
    const { fillCacheText, FILL_WAITING_PLAYING } = await import('./fill-cache');
    const base = { on: true, state: 'filling' as const, cached: 3, total: 12 };
    expect(fillCacheText({ ...base, why: '' })).toBe('Caching 3 of 12 frames');
    expect(fillCacheText({ ...base, why: FILL_WAITING_PLAYING })).toContain('Pause');
    expect(fillCacheText({ ...base, why: FILL_WAITING_PLAYING }, true)).toBe('3/12 (slow)');
  });
});

describe('fillRestMs', () => {
  it('lets quick frames fill at full speed', () => {
    expect(fillRestMs(5, false)).toBe(0);
    expect(fillRestMs(29, true)).toBe(0);
    expect(fillRestMs(NaN, false)).toBe(0);
  });
  it('rests part of a heavy frame so the card has idle gaps, less while playing, and never for ages', () => {
    expect(fillRestMs(500, false)).toBe(200);
    expect(fillRestMs(500, true)).toBe(150);
    expect(fillRestMs(60_000, false)).toBe(1500);
  });
});

describe('fillCacheText for a still picture', () => {
  const still = { on: true, state: 'done' as const, cached: 1, total: 100, why: FILL_STILL, still: true };
  it('says nothing moves, in long and short form', () => {
    expect(fillCacheText(still)).toBe(FILL_STILL);
    expect(fillCacheText(still, true)).toBe('Still picture');
  });
  it('keeps the normal done text when the picture moves', () => {
    expect(fillCacheText({ ...still, still: false, cached: 100 })).toBe('All 100 frames cached');
    expect(fillCacheText({ ...still, still: undefined, cached: 100 }, true)).toBe('All cached');
  });
});
