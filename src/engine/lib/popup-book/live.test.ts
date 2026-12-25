/** What the live pop-up book remembers: parts on springs, taps, the pull tab, spun wheels, the flutter of a jump. */
import { describe, expect, it } from 'vitest';
import { bookStep, partStep, touched, type BookHand, type BookState, type Touch } from './live';

const hand = (over: Partial<BookHand> = {}): BookHand => ({ clock: 0, p: 1, last: 0, x: 0, y: 0, press: 0, taps: 0, tapX: 0, tapY: 0, pull: false, aspect: 1, ...over });
const quad = [0.4, 0.4, 0.6, 0.4, 0.6, 0.6, 0.4, 0.6];
const touch = (kind: Touch['kind'], i = 1, k = 0): Touch => ({ kind, i, k, quad });

function book(touches: Touch[]) {
  let state: BookState = bookStep(null, hand()).state;
  state.touches = touches;
  let clock = 0;
  return (seconds: number, over: Partial<BookHand> = {}) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      clock += 1 / 60;
      state = bookStep(state, hand({ clock, ...over })).state;
    }
    return state;
  };
}

describe('the live pop-up book', () => {
  it('a part rises on its spring past the pages angle and settles there', () => {
    const s = bookStep(null, hand()).state;
    let most = 0;
    for (let n = 0; n < 180; n++) most = Math.max(most, partStep(s, 1, 0, 2, 1 / 60).s);
    expect(most).toBeGreaterThan(2);
    expect(partStep(s, 1, 0, 2, 1 / 60).s).toBeCloseTo(2, 2);
  });

  it('a tapped part hops and comes down again', () => {
    const run = book([touch('part')]);
    const state = run(0.1, { taps: 1 });
    expect(state.parts.get('1:0')!.hv).not.toBe(0);
    let most = 0;
    for (let n = 0; n < 30; n++) most = Math.max(most, partStep(state, 1, 0, 2, 1 / 60).hop);
    expect(most).toBeGreaterThan(0.01);
    for (let n = 0; n < 200; n++) partStep(state, 1, 0, 2, 1 / 60);
    expect(partStep(state, 1, 0, 2, 1 / 60).hop).toBeCloseTo(0, 2);
  });

  it('a tapped or dragged pull tab runs out and springs back', () => {
    const run = book([touch('tab')]);
    expect(run(0.5, { taps: 1 }).tabs.get(1)!.v).toBeGreaterThan(0.8);
    expect(run(2.4, { taps: 1 }).tabs.get(1)!.v).toBeCloseTo(0, 1);
    run(0.1, { taps: 1, press: 1 });
    expect(run(1, { taps: 1, press: 1, y: -0.2 }).tabs.get(1)!.v).toBeGreaterThan(0.8);
    expect(run(2.4, { taps: 1 }).tabs.get(1)!.v).toBeCloseTo(0, 1);
  });

  it('a tab left alone nudges now and then', () => {
    const run = book([touch('tab')]);
    let most = 0;
    for (let n = 0; n < 60 * 4; n++) most = Math.max(most, run(1 / 60).tabs.get(1)!.v);
    expect(most).toBeGreaterThan(0.2);
  });

  it('a wheel dragged sideways spins and runs down', () => {
    const run = book([touch('wheel')]);
    run(0.05, { press: 1 });
    const spun = run(0.05, { press: 1, x: 0.3 }).parts.get('1:0')!;
    expect(spun.turn).not.toBe(0);
    expect(spun.spin).not.toBe(0);
  });

  it('a jump flutters blank leaves, a turn does not', () => {
    const run = book([]);
    expect(run(0.1, { p: 1.2 }).riffle).toBe(1.5);
    const jumped = run(1 / 60, { p: 3 });
    expect(jumped.riffle).toBe(0);
    expect(jumped.dir).toBe(1);
    expect(run(1, { p: 3 }).riffle).toBe(1.5);
  });

  it('a tab has a finger of room round it, a part only its corners', () => {
    expect(touched([touch('tab')], 0.5, 0.5, 1)?.kind).toBe('tab');
    expect(touched([{ ...touch('tab'), quad: [0.49, 0.49, 0.51, 0.49, 0.51, 0.51, 0.49, 0.51] }], 0.53, 0.5, 1)?.kind).toBe('tab');
    expect(touched([touch('part')], 0.63, 0.5, 1)).toBeNull();
  });
});
