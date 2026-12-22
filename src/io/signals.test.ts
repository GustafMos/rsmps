import { describe, expect, it } from 'vitest';
import { SILENT_TRACKS, SignalRouter, needsInvalidate } from './signals';

describe('SignalRouter: Screen Wall touches', () => {
  it('answers wall.<room> from the touch source, and 0 (export 1) during an export so nothing live leaks into a render', () => {
    const r = new SignalRouter();
    r.wall = (room, name) => (room === 'abc' && name === 'count' ? 2 : 0);
    expect(r.signal('wall.abc', 'count', 0)).toBe(2);
    expect(r.signal('wall.other', 'count', 0)).toBe(0);
    expect(r.signal('wall.abc', 'export', 0)).toBe(0);
    r.beginExport(SILENT_TRACKS(24));
    expect(r.signal('wall.abc', 'count', 0)).toBe(0);
    expect(r.signal('wall.abc', 'export', 0)).toBe(1);
    r.endExport();
    expect(new SignalRouter().signal('wall.abc', 'count', 0)).toBe(0); // no touch source at all
  });
});

describe('SignalRouter', () => {
  it('answers from the live source until an export begins, then from tracks, then live again', () => {
    const r = new SignalRouter();
    r.live = (id, name) => (id === 'n' && name === 'level' ? 0.7 : 0);
    expect(r.signal('n', 'level', 1)).toBe(0.7);
    const asked: number[] = [];
    r.beginExport({ fps: 10, value: (_i, _n, f) => (asked.push(f), f / 100) });
    expect(r.exporting).toBe(true);
    expect(r.signal('n', 'level', 0.5)).toBe(0.05); // frame 5, never the live value
    expect(asked).toEqual([5]);
    let ended = 0;
    r.onExportEnd = () => ended++;
    r.endExport();
    r.endExport();
    expect(ended).toBe(1);
    expect(r.exporting).toBe(false);
    expect(r.signal('n', 'level', 0.5)).toBe(0.7);
  });
  it('silent tracks never leak live values', () => {
    const r = new SignalRouter();
    r.live = () => 9;
    r.beginExport(SILENT_TRACKS(24));
    expect(r.signal('n', 'x', 3)).toBe(0);
  });
});

describe('needsInvalidate', () => {
  it('flushes caches on every jump, only with live signals', () => {
    for (const ev of ['play', 'seek', 'step'] as const) {
      expect(needsInvalidate(true, ev)).toBe(true);
      expect(needsInvalidate(false, ev)).toBe(false);
    }
    expect(needsInvalidate(true, 'tick')).toBe(false);
    expect(needsInvalidate(true, 'wrap')).toBe(false); // the loop goes on: new moments, nothing to flush
  });
});

import { HISTORY_FRAMES, SignalHistory } from './signals';

describe('SignalHistory', () => {
  it('is write-once per frame', () => {
    const h = new SignalHistory();
    expect(h.record(5, 0.3)).toBe(true);
    expect(h.record(5, 0.9)).toBe(false);
    expect(h.get(5)).toBeCloseTo(0.3);
  });
  it('holds across dropped frames and falls back to the oldest value', () => {
    const h = new SignalHistory();
    h.record(10, 1);
    h.record(14, 2);
    expect(h.nearest(12)).toBe(1);
    expect(h.nearest(14)).toBe(2);
    expect(h.nearest(3)).toBe(1); // before everything: the oldest available
    expect(h.nearest(99)).toBe(2); // beyond: the newest
  });
  it('overwrites frames older than the ring size', () => {
    const h = new SignalHistory();
    h.record(1, 7);
    h.record(1 + HISTORY_FRAMES, 8);
    expect(h.get(1)).toBeUndefined();
    expect(h.get(1 + HISTORY_FRAMES)).toBe(8);
  });
});

describe('SignalRouter live history', () => {
  it('records the live value per frame once, so pulls of earlier frames see the past', () => {
    const r = new SignalRouter();
    r.fps = 10;
    let level = 0;
    r.live = () => level;
    const seen: number[] = [];
    for (let f = 0; f < 5; f++) {
      level = f / 10;
      r.recordFrame(f); // before the first request nothing is known: harmless
      seen.push(r.signal('n', 'v', f / 10));
    }
    seen.forEach((v, i) => expect(v).toBeCloseTo(i / 10));
    level = 0.9; // the signal moves on...
    expect(r.signal('n', 'v', 0.2)).toBeCloseTo(0.2); // ...but frame 2 stays what it was
    expect(r.signal('n', 'v', 0.4)).toBeCloseTo(0.4); // write-once: asking again does not re-sample
    expect(r.signal('n', 'v', 0.5)).toBeCloseTo(0.9); // a new frame samples now
  });
  it('recordFrame samples dropped frames and flushHistory starts a new pass', () => {
    const r = new SignalRouter();
    r.fps = 10;
    let level = 0.1;
    r.live = () => level;
    r.signal('n', 'v', 0);
    level = 0.5;
    r.recordFrame(3);
    expect(r.signal('n', 'v', 0.3)).toBeCloseTo(0.5);
    expect(r.signal('n', 'v', 0.1)).toBeCloseTo(0.1); // hold from frame 0
    r.flushHistory();
    level = 0.8;
    expect(r.signal('n', 'v', 0.3)).toBeCloseTo(0.8);
  });
  it('export lookups clamp out-of-range frames', () => {
    const r = new SignalRouter();
    r.beginExport({ fps: 10, value: (_n, _s, f) => Math.min(Math.max(f, 0), 5) });
    expect(r.signal('n', 'v', -3)).toBe(0);
    expect(r.signal('n', 'v', 100)).toBe(5);
  });
});

describe('SignalRouter over the loop end (moments)', () => {
  const BACK = Array.from({ length: 15 }, (_, i) => 2 * (i + 1));
  /** 3 loops; at each played frame the wrapped past frames are asked first, then the present. The live value is the running moment. */
  function play(loop: number, step: number, oldestFirst: boolean): void {
    const r = new SignalRouter();
    r.fps = 10;
    let level = 0;
    r.live = () => level;
    r.flushHistory(0, loop);
    const seen: number[] = []; // moments recorded
    for (let m = 0; m < 3 * loop; m += step) {
      const frame = m % loop;
      level = m;
      r.recordFrame(frame, loop);
      r.signalMoments();
      for (const k of oldestFirst ? [...BACK].reverse() : BACK) {
        const got = r.signal('n', 'v', (((frame - k) % loop) + loop) % loop / 10);
        const want = [...seen].reverse().find((x) => x <= m - k);
        if (want !== undefined) expect([m, k, got]).toEqual([m, k, want]);
      }
      expect([m, r.signal('n', 'v', frame / 10)]).toEqual([m, m]);
      seen.push(m);
    }
  }

  it('the present is live and the past is what was live then, over the wrap', () => {
    for (const oldestFirst of [true, false]) play(96, 1, oldestFirst);
  });
  it('with skipped frames, and a loop that is no multiple of the step', () => {
    for (const step of [3, 5]) for (const loop of [96, 77]) for (const oldestFirst of [true, false]) play(loop, step, oldestFirst);
  });
  it('a look ahead without a loop does not stick', () => {
    const r = new SignalRouter();
    r.fps = 10;
    let level = 1;
    r.live = () => level;
    r.flushHistory(0);
    expect(r.signal('n', 'v', 2)).toBe(1);
    level = 2;
    expect(r.signal('n', 'v', 2)).toBe(2);
    r.recordFrame(20);
    level = 3;
    expect(r.signal('n', 'v', 2)).toBe(2);
  });
  it('names moments: the past of one pass is not the frame of the next, one moment keeps its name', () => {
    const r = new SignalRouter();
    r.fps = 10;
    expect(r.signalMoments()).toBeNull(); // no play position yet
    r.flushHistory(0, 96);
    const past = r.signalMoments()!(9.4);
    r.recordFrame(94, 96);
    const reached = r.signalMoments()!(9.4);
    expect(reached).not.toBe(past);
    r.recordFrame(95, 96);
    expect(r.signalMoments()!(9.4)).toBe(reached);
    r.recordFrame(0, 96); // the wrap
    expect(r.signalMoments()!(9.4)).toBe(reached);
    r.beginExport(SILENT_TRACKS(10));
    expect(r.signalMoments()).toBeNull();
  });
  it('an evaluation keeps its play position while the clock goes on', () => {
    const r = new SignalRouter();
    r.fps = 10;
    let level = 1;
    r.live = () => level;
    r.flushHistory(5, 96);
    expect(r.signal('n', 'v', 0.5)).toBe(1);
    const names = r.signalMoments()!;
    const before = names(0.5);
    level = 2;
    r.recordFrame(6, 96);
    expect(names(0.5)).toBe(before);
    expect(r.signal('n', 'v', 0.6)).toBe(1); // ahead of the snapshot: the loop before, not frame 6 just recorded
  });
});
