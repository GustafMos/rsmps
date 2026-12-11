import { describe, expect, it } from 'vitest';
import { builtinCells, cellsToLab, destinations, gridFor, particlesAt, playProgress, RearrangeSolver, solveAssignment } from './rearrange';

/** Cells from a function of (x, y) giving straight rgb bytes. */
function cells(cols: number, rows: number, fn: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cols * rows * 4);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const [r, g, b] = fn(x, y);
      out.set([r, g, b, 255], (y * cols + x) * 4);
    }
  }
  return out;
}
const labOf = (c: Uint8ClampedArray, n: number) => cellsToLab(c, n);
const isPermutation = (a: Int32Array) => {
  const seen = new Set(a);
  return seen.size === a.length && Math.min(...a) === 0 && Math.max(...a) === a.length - 1;
};

describe('rearrange pixels: the assignment', () => {
  const cols = 16;
  const rows = 12;
  const n = cols * rows;
  const rainbow = cells(cols, rows, (x, y) => [(x * 16) % 256, (y * 20) % 256, (x * y * 3) % 256]);

  it('keeps every pixel at home when both pictures are the same', () => {
    const lab = labOf(rainbow, n);
    const a = solveAssignment({ cols, rows, from: lab, into: lab, keepNear: 0.3 });
    for (let j = 0; j < n; j++) expect(a[j]).toBe(j);
    const s = new RearrangeSolver({ cols, rows, from: lab, into: lab, keepNear: 0.3 });
    expect(s.total()).toBeCloseTo(0, 6);
  });

  it('uses every source cell exactly once', () => {
    const into = cells(cols, rows, (x, y) => [x < 8 ? 250 : 5, y < 6 ? 200 : 20, 90]);
    const a = solveAssignment({ cols, rows, from: labOf(rainbow, n), into: labOf(into, n), keepNear: 0.2 });
    expect(a.length).toBe(n);
    expect(isPermutation(a)).toBe(true);
    expect(isPermutation(destinations(a))).toBe(true);
  });

  it('swapping lowers the cost compared with the sorted-by-colour guess', () => {
    const into = cells(cols, rows, (x, y) => [(255 - x * 16) % 256, (y * 30) % 256, (x + y) * 8]);
    const s = new RearrangeSolver({ cols, rows, from: labOf(rainbow, n), into: labOf(into, n), keepNear: 0.3 });
    const before = s.total();
    while (!s.step(1e9)) {
      /* run to the end */
    }
    expect(s.total()).toBeLessThan(before);
    expect(s.progress).toBe(1);
  });

  it('is the same answer every time', () => {
    const into = cells(cols, rows, (x, y) => [(y * 20) % 256, (x * 16) % 256, 40]);
    const input = { cols, rows, from: labOf(rainbow, n), into: labOf(into, n), keepNear: 0.4 };
    expect(Array.from(solveAssignment(input))).toEqual(Array.from(solveAssignment(input)));
  });

  it('keeps pixels near home with Keep pixels near home at 1, and lets them roam at 0', () => {
    const flipped = cells(cols, rows, (x, y) => [((cols - 1 - x) * 16) % 256, (y * 20) % 256, ((cols - 1 - x) * y * 3) % 256]);
    const mean = (keepNear: number) => {
      const a = solveAssignment({ cols, rows, from: labOf(rainbow, n), into: labOf(flipped, n), keepNear });
      let d = 0;
      for (let j = 0; j < n; j++) d += Math.hypot((a[j] % cols) - (j % cols), Math.floor(a[j] / cols) - Math.floor(j / cols));
      return d / n;
    };
    expect(mean(1)).toBe(0);
    expect(mean(0)).toBeGreaterThan(mean(0.1));
    expect(mean(0.1)).toBeGreaterThan(0);
  });

  it('works in slices and finishes', () => {
    const into = cells(cols, rows, (x, y) => [(y * 20) % 256, 40, (x * 16) % 256]);
    const s = new RearrangeSolver({ cols, rows, from: labOf(rainbow, n), into: labOf(into, n), keepNear: 0.3 });
    s.step(0);
    expect(s.round).toBe(1);
    expect(s.done).toBe(false);
    expect(isPermutation(s.assign)).toBe(true);
    let guard = 0;
    while (!s.step(0) && guard++ < 1000) {
      /* one round at a time */
    }
    expect(s.done).toBe(true);
  });

  it('handles 256 x 256 cells in a few seconds', { timeout: 60_000 }, () => {
    const size = 256;
    const a = cells(size, size, (x, y) => [x, y, (x + y) % 256]);
    const b = cells(size, size, (x, y) => [255 - x, (x * y) % 256, y]);
    const t0 = performance.now();
    const asg = solveAssignment({ cols: size, rows: size, from: labOf(a, size * size), into: labOf(b, size * size), keepNear: 0.3 });
    expect(performance.now() - t0).toBeLessThan(30_000);
    expect(isPermutation(asg)).toBe(true);
  });
});

describe('rearrange pixels: motion', () => {
  const grid = { cols: 4, rows: 4 };
  const a = cells(4, 4, (x) => [x * 60, 0, 0]);
  const b = cells(4, 4, (x, y) => [0, y * 60, 0]);
  const dest = new Int32Array(16).map((_, i) => 15 - i);
  const at = (t: number, extra = {}) => particlesAt(grid, dest, a, b, 400, 400, { t, path: 'straight', stagger: 0, staggerBy: 'distance', easing: 'linear', blend: 0, ...extra });

  it('starts at home and ends at the places in the new picture', () => {
    const start = at(0);
    const end = at(1);
    for (let i = 0; i < 16; i++) {
      expect(start.pos[i * 2]).toBeCloseTo(((i % 4) + 0.5) * 100, 3);
      expect(start.pos[i * 2 + 1]).toBeCloseTo((Math.floor(i / 4) + 0.5) * 100, 3);
      const j = dest[i];
      expect(end.pos[i * 2]).toBeCloseTo(((j % 4) + 0.5) * 100, 3);
      expect(end.pos[i * 2 + 1]).toBeCloseTo((Math.floor(j / 4) + 0.5) * 100, 3);
    }
  });

  it('keeps the first picture\'s colours unless asked to tint', () => {
    expect(at(1).col[0]).toBeCloseTo(a[0] / 255, 5);
    expect(at(1, { blend: 1 }).col[1]).toBeCloseTo(b[15 * 4 + 1] / 255, 5);
  });

  it('halfway is halfway on a straight path, off the line on an arc', () => {
    const mid = at(0.5);
    expect(mid.pos[0]).toBeCloseTo((50 + 350) / 2, 3);
    const arc = at(0.5, { path: 'arc' });
    expect(Math.hypot(arc.pos[0] - mid.pos[0], arc.pos[1] - mid.pos[1])).toBeGreaterThan(5);
  });

  it('with Spread out the start, some pixels have not left yet', () => {
    const early = at(0.2, { stagger: 0.8 });
    const moved = Array.from({ length: 16 }, (_, i) => Math.hypot(early.pos[i * 2] - (((i % 4) + 0.5) * 100), early.pos[i * 2 + 1] - ((Math.floor(i / 4) + 0.5) * 100)) > 0.01);
    expect(moved.some(Boolean)).toBe(true);
    expect(moved.every(Boolean)).toBe(false);
  });

  it('plays across the loop with a hold at each end', () => {
    expect(playProgress('once', 0, 0.4)).toBe(0);
    expect(playProgress('once', 0.1, 0.4)).toBe(0);
    expect(playProgress('once', 0.5, 0.4)).toBeCloseTo(0.5, 6);
    expect(playProgress('once', 0.9, 0.4)).toBe(1);
    expect(playProgress('pingpong', 0.5, 0)).toBe(1);
    expect(playProgress('slider', 0.9, 0.4)).toBeCloseTo(0.4, 6);
  });

  it('makes a grid shape that fits the frame, and two example pictures that differ', () => {
    const g = gridFor(96, 1920, 1080);
    expect(g.cols * g.rows / 96 ** 2).toBeGreaterThan(0.95);
    expect(g.cols * g.rows / 96 ** 2).toBeLessThan(1.05);
    expect(g.cols).toBeGreaterThan(g.rows);
    const f = builtinCells('from', { cols: 8, rows: 8 });
    const i = builtinCells('into', { cols: 8, rows: 8 });
    expect(f.length).toBe(256);
    expect(Array.from(f)).not.toEqual(Array.from(i));
  });
});
