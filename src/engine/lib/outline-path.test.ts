// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { budget } from '../test-budget';
import { traceOutlinePath, type OutlineOptions, type OutlinePath } from './outline-path';

const OPTS: OutlineOptions = { edgeThreshold: 0.25, detail: 0.5, workSize: 256, maxPoints: 2000 };

/** A blank (transparent) picture; paint() fills shapes. */
function image(w: number, h: number, fill: [number, number, number, number] = [0, 0, 0, 0]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(fill, i * 4);
  return d;
}
function paint(d: Uint8ClampedArray, w: number, test: (x: number, y: number) => boolean, rgba: [number, number, number, number], h = d.length / 4 / w): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (test(x, y)) d.set(rgba, (y * w + x) * 4);
}
const rect = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const WHITE: [number, number, number, number] = [255, 255, 255, 255];

const pts = (p: OutlinePath): [number, number][] => Array.from({ length: p.points.length / 2 }, (_, i) => [p.points[2 * i], p.points[2 * i + 1]]);
const jumps = (p: OutlinePath): number => p.jump.reduce((a, b) => a + b, 0);
const near = (p: OutlinePath, x: number, y: number, tol = 0.06): boolean => pts(p).some(([px, py]) => Math.hypot(px - x, py - y) < tol);

describe('traceOutlinePath', () => {
  it('traces a square on a transparent background as one closed loop with its four corners', () => {
    const w = 200;
    const h = 100; // non-square: the longest side (x) spans -1..1, y spans -0.25..0.25
    const d = image(w, h);
    paint(d, w, rect(50, 25, 150, 75), WHITE, h);
    const r = traceOutlinePath(d, w, h, OPTS);
    expect(r.points.length).toBeGreaterThan(0);
    expect(jumps(r)).toBe(0);
    expect(pts(r).length).toBeLessThanOrEqual(8);
    // Square spans x -0.5..0.5, y +0.25..-0.25 in -1..1 units.
    expect(near(r, -0.5, 0.25)).toBe(true);
    expect(near(r, 0.5, 0.25)).toBe(true);
    expect(near(r, 0.5, -0.25)).toBe(true);
    expect(near(r, -0.5, -0.25)).toBe(true);
    const [first, last] = [pts(r)[0], pts(r)[pts(r).length - 1]];
    expect(Math.hypot(first[0] - last[0], first[1] - last[1])).toBeLessThan(1e-6); // closed
    expect(r.drawLength).toBeGreaterThan(2.9);
    expect(r.drawLength).toBeLessThan(3.2);
    expect(r.jumpLength).toBe(0);
    // Nothing leaves the picture's frame.
    for (const [x, y] of pts(r)) {
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.25 + 1e-6);
    }
  });

  it('draws a ring as two loops with exactly one jump between them', () => {
    const w = 128;
    const d = image(w, w);
    paint(d, w, (x, y) => Math.hypot(x - 64, y - 64) < 50 && Math.hypot(x - 64, y - 64) >= 25, WHITE);
    const r = traceOutlinePath(d, w, w, OPTS);
    expect(jumps(r)).toBe(1);
    expect(r.jumpLength).toBeGreaterThan(0);
    expect(r.jumpLength).toBeLessThan(0.6); // the gap between the loops is ~0.4
    // Both radii are present (outer ~0.78, inner ~0.39).
    const radii = pts(r).map(([x, y]) => Math.hypot(x, y));
    expect(Math.max(...radii)).toBeGreaterThan(0.7);
    expect(Math.min(...radii)).toBeLessThan(0.45);
  });

  it('orders two separate squares so the jump between them is the short gap', () => {
    const w = 200;
    const h = 100;
    const d = image(w, h);
    paint(d, w, rect(10, 30, 40, 60), WHITE, h);
    paint(d, w, rect(160, 30, 190, 60), WHITE, h);
    const r = traceOutlinePath(d, w, h, OPTS);
    expect(jumps(r)).toBe(1);
    // The gap between the squares is 1.2 units (1.5 from corner to corner); a bad order would add a long extra trip across.
    expect(r.jumpLength).toBeLessThan(1.6);
    expect(r.jumpLength).toBeGreaterThan(0.9);
    // The first stroke is the one nearest the top-left (the left square).
    expect(r.points[0]).toBeLessThan(0);
  });

  it('returns an empty path for an empty, transparent or uniform picture', () => {
    expect(traceOutlinePath(new Uint8ClampedArray(0), 0, 0, OPTS).points.length).toBe(0);
    const clear = traceOutlinePath(image(64, 64), 64, 64, OPTS);
    expect(clear.points.length).toBe(0);
    expect(clear.jump.length).toBe(0);
    const flat = traceOutlinePath(image(64, 64, [90, 120, 200, 255]), 64, 64, OPTS);
    expect(flat.points.length).toBe(0); // no frame border for a plain opaque picture
  });

  it('finds colour edges inside an opaque picture, and ignores weak ones below the threshold', () => {
    const w = 100;
    const d = image(w, w, [0, 0, 0, 255]);
    paint(d, w, rect(30, 30, 70, 70), WHITE);
    expect(traceOutlinePath(d, w, w, OPTS).points.length).toBeGreaterThan(0);
    const faint = image(w, w, [100, 100, 100, 255]);
    paint(faint, w, rect(30, 30, 70, 70), [110, 110, 110, 255]);
    expect(traceOutlinePath(faint, w, w, OPTS).points.length).toBe(0);
  });

  it('respects maxPoints', () => {
    const w = 256;
    const d = image(w, w);
    paint(d, w, (x, y) => Math.hypot(x - 128, y - 128) < 100, WHITE);
    const free = traceOutlinePath(d, w, w, { ...OPTS, detail: 1 });
    expect(free.points.length / 2).toBeGreaterThan(30);
    const capped = traceOutlinePath(d, w, w, { ...OPTS, detail: 1, maxPoints: 20 });
    expect(capped.points.length / 2).toBeLessThanOrEqual(20);
    expect(capped.points.length).toBeGreaterThan(0);
    expect(capped.jump.length).toBe(capped.points.length / 2);
  });

  it('adds an inner edge where the depth picture steps', () => {
    const w = 100;
    const d = image(w, w, [200, 50, 50, 255]);
    const depth = image(w, w, [0, 0, 0, 255]);
    paint(depth, w, (x) => x >= 50, WHITE);
    expect(traceOutlinePath(d, w, w, OPTS).points.length).toBe(0);
    const r = traceOutlinePath(d, w, w, OPTS, depth);
    expect(r.points.length).toBeGreaterThan(0);
    for (const [x] of pts(r)) expect(Math.abs(x)).toBeLessThan(0.1);
    const ys = pts(r).map(([, y]) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1.5); // a long vertical line down the middle
  });

  it('is deterministic', () => {
    const w = 120;
    const d = image(w, w);
    paint(d, w, rect(10, 10, 50, 50), WHITE);
    paint(d, w, (x, y) => Math.hypot(x - 85, y - 80) < 25, WHITE);
    const a = traceOutlinePath(d, w, w, OPTS);
    const b = traceOutlinePath(d, w, w, OPTS);
    expect(Array.from(a.points)).toEqual(Array.from(b.points));
    expect(Array.from(a.jump)).toEqual(Array.from(b.jump));
  });

  it('traces a busy 512x512 picture quickly', () => {
    const w = 512;
    const d = image(w, w, [255, 255, 255, 255]);
    paint(d, w, (x, y) => ((x >> 5) + (y >> 5)) % 2 === 0, [0, 0, 0, 255]);
    for (let c = 0; c < 6; c++) paint(d, w, (x, y) => Math.hypot(x - (80 + c * 70), y - (100 + c * 60)) < 30, [220, 40 + c * 30, 40, 255]);
    traceOutlinePath(d, w, w, OPTS); // warm up
    const t0 = performance.now();
    const r = traceOutlinePath(d, w, w, OPTS);
    const ms = performance.now() - t0;
    console.log(`outline-path 512x512 busy image: ${ms.toFixed(1)} ms, ${r.points.length / 2} points, ${jumps(r)} jumps`);
    expect(r.points.length).toBeGreaterThan(0);
    expect(r.points.length / 2).toBeLessThanOrEqual(2000);
    expect(ms).toBeLessThan(budget(150)); // 150 ms on a developer machine, scaled on CI
  });
});
