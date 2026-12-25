/** The live page's size: sharp unless it is slow for a while, small steps, back up again, and never for nothing. */
import { describe, expect, it } from 'vitest';
import { Pace, Refresh, openingScale } from './pace';

const FLOOR = 1 / 1.75;
const BOTTOM = 0.8 / 1.75;

interface Machine {
  /** Picture time at full size spent on pixels, and time that is not (the processor). */
  pixels: number;
  cpu?: number;
  refresh?: number;
}

/** A screen rounds a picture up to whole refreshes. */
function interval(m: Machine, scale: number): number {
  const refresh = m.refresh ?? 1000 / 60;
  return Math.ceil(((m.cpu ?? 0) + m.pixels * scale * scale) / refresh - 1e-6 || 1) * refresh;
}

function run(pace: Pace, m: Machine, seconds: number, seen: number[] = []): Pace {
  for (let t = 0; t < seconds * 1000; ) {
    const ms = interval(m, pace.scale);
    t += ms;
    pace.sample(ms, m.refresh ?? 1000 / 60, true, FLOOR, BOTTOM);
    seen.push(pace.scale);
  }
  return pace;
}

describe('Pace', () => {
  it('keeps a fast machine sharp, at 60 and at 120 pictures a second', () => {
    expect(run(new Pace(), { pixels: 10 }, 30).scale).toBe(1);
    expect(run(new Pace(), { pixels: 7, refresh: 1000 / 120 }, 30).scale).toBe(1);
  });

  it('ignores one long hitch at the start', () => {
    const pace = new Pace();
    pace.sample(1000, 16.7, true, FLOOR, BOTTOM);
    expect(run(pace, { pixels: 10 }, 10).scale).toBe(1);
  });

  it('ignores three hitches, and passing work such as compiling', () => {
    const pace = new Pace();
    for (let i = 0; i < 3; i++) {
      pace.sample(900, 16.7, true, FLOOR, BOTTOM);
      for (let n = 0; n < 3; n++) pace.sample(120, 16.7, true, FLOOR, BOTTOM);
      run(pace, { pixels: 10 }, 3);
    }
    for (let n = 0; n < 100; n++) pace.sample(80, 16.7, false, FLOOR, BOTTOM);
    expect(pace.scale).toBe(1);
  });

  it('brings a steadily slow machine down in small steps and never under the bottom', () => {
    const seen: number[] = [];
    const s = run(new Pace(), { pixels: 45 }, 20, seen).scale;
    expect(s).toBeLessThan(1);
    expect(s).toBeGreaterThanOrEqual(FLOOR - 1e-9);
    expect(seen.find((x) => x < 1)).toBeCloseTo(0.75);
    expect(run(new Pace(), { pixels: 600 }, 60).scale).toBeCloseTo(BOTTOM);
  });

  it('comes back within a few seconds once there is room, without going to and fro', () => {
    const pace = run(new Pace(), { pixels: 45 }, 20);
    const seen: number[] = [];
    run(pace, { pixels: 8 }, 12, seen);
    expect(pace.scale).toBe(1);
    expect(seen.filter((v, i) => i > 0 && v < seen[i - 1])).toHaveLength(0);
    // a machine just too slow for the next size up tries it rarely
    const edge: number[] = [];
    run(new Pace(), { pixels: 30 }, 120, edge);
    expect(edge.filter((v, i) => i > 0 && v !== edge[i - 1]).length).toBeLessThan(14);
  });

  it('undoes steps that bring nothing: a page held back by the processor stays sharp', () => {
    const seen: number[] = [];
    const pace = run(new Pace(), { pixels: 4, cpu: 60 }, 15, seen);
    expect(pace.scale).toBe(1);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(FLOOR - 1e-9);
    const long: number[] = [];
    run(pace, { pixels: 4, cpu: 60 }, 300, long);
    expect(long.filter((v) => v === 1).length / long.length).toBeGreaterThan(0.9);
  });
});

describe('Refresh', () => {
  it('learns the screen and is not fooled by a slow page', () => {
    const fast = new Refresh();
    for (let i = 0; i < 100; i++) fast.add(i % 4 ? 16.7 : 8.3);
    expect(fast.add(8.3)).toBeCloseTo(8.3);
    const slow = new Refresh();
    for (let i = 0; i < 100; i++) slow.add(50);
    expect(slow.add(50)).toBeCloseTo(16.67, 1);
  });

  it('draws fewer particles once a smaller size brings nothing, down to the least', () => {
    const pace = run(new Pace(), { pixels: 1, cpu: 40 }, 60);
    expect(pace.scale).toBe(1);
    expect(pace.lightness).toBeCloseTo(0.3, 6);
    expect(run(new Pace(), { pixels: 10 }, 30).lightness).toBe(1);
  });
});

describe('the size a page opens with', () => {
  it('is the full one on a quick machine and the smallest good one on a slow one', () => {
    expect(openingScale([10, 12, 11], 16.7, 0.74)).toBe(1);
    expect(openingScale([60, 55, 300], 16.7, 0.74)).toBe(0.74);
    expect(openingScale([], 16.7, 0.74)).toBe(1);
  });
});
