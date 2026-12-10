import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayerStore } from './playerStore';
import type { Io, PlayerState } from '../../io/api';

function fake() {
  let state = {
    playing: true, errors: new Map(), timings: new Map<string, number>(), measuredFps: 60, proxy: 1, pixelSize: 1,
    imageSize: null, totalFrames: 1, fillCache: { on: false, state: 'off', cached: 0, total: 1, why: '' },
    audio: { needed: false, running: false, interrupted: false, micNodes: 0, micState: 'off' },
  } as unknown as PlayerState;
  const subs = new Set<(s: PlayerState) => void>();
  const io = { player: { getState: () => state, subscribe: (f: (s: PlayerState) => void) => { subs.add(f); return () => subs.delete(f); } } } as unknown as Io;
  const push = (patch: Partial<PlayerState>) => { state = { ...state, ...patch } as PlayerState; subs.forEach((f) => f(state)); };
  return { io, push };
}

describe('player store timings', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('publishes speed numbers at most 4 times a second while playing, and at once on stop', () => {
    const { io, push } = fake();
    const store = createPlayerStore(io);
    let n = 0;
    store.subscribe(() => n++);
    push({ timings: new Map([['a', 1]]) }); // first one goes out
    for (let i = 0; i < 60; i++) {
      vi.advanceTimersByTime(16);
      push({ timings: new Map([['a', 2 + i]]) });
    }
    expect(n).toBeLessThanOrEqual(5); // ~1 s of frames
    vi.advanceTimersByTime(300);
    expect(store.get().timings.get('a')).toBe(61);
    push({ playing: false, timings: new Map([['a', 99]]) });
    expect(store.get().timings.get('a')).toBe(99);
  });
});
