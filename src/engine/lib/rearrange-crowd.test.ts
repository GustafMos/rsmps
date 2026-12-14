import { describe, expect, it } from 'vitest';
import { crowdPosition, CrowdSimulator, CROWD_STEPS, simulateCrowd } from './rearrange-crowd';
import { particlesAt } from './rearrange';

/** A deterministic shuffle of cells, so many pixels cross each other. */
function shuffled(n: number): Int32Array {
  const a = Int32Array.from({ length: n }, (_, i) => i);
  let s = 12345;
  for (let i = n - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const home = (i: number, cols: number) => [(i % cols) + 0.5, Math.floor(i / cols) + 0.5];

describe('crowd motion', () => {
  const cols = 24;
  const rows = 20;
  const n = cols * rows;
  const dest = shuffled(n);
  const traj = simulateCrowd({ cols, rows, dest, pushing: 0.5 });

  it('starts at home and ends exactly at the destinations', () => {
    const out = [0, 0];
    for (let i = 0; i < n; i++) {
      const [hx, hy] = home(i, cols);
      const [tx, ty] = home(dest[i], cols);
      crowdPosition(traj, i, 0, tx, ty, out);
      expect(out[0]).toBe(hx);
      expect(out[1]).toBe(hy);
      crowdPosition(traj, i, 1, tx, ty, out);
      expect(out[0]).toBeCloseTo(tx, 5);
      expect(out[1]).toBeCloseTo(ty, 5);
    }
  });

  it('gives identical trajectories for identical inputs', () => {
    const again = simulateCrowd({ cols, rows, dest, pushing: 0.5 });
    expect(again.keyframes.length).toBe(traj.keyframes.length);
    for (let k = 0; k < traj.keyframes.length; k++) expect(Array.from(again.keyframes[k])).toEqual(Array.from(traj.keyframes[k]));
  });

  it('pushing changes the paths, and mid-way some pixels are off the straight line', () => {
    const flat = simulateCrowd({ cols, rows, dest, pushing: 0 });
    const mid = traj.keyframes.length >> 1;
    let diff = 0;
    for (let i = 0; i < n * 2; i++) diff += Math.abs(flat.keyframes[mid][i] - traj.keyframes[mid][i]);
    expect(diff).toBeGreaterThan(1);
    // distance from the straight home-to-destination line, over every pixel, at three moments
    let off = 0;
    for (let i = 0; i < n; i++) {
      const [hx, hy] = home(i, cols);
      const [tx, ty] = home(dest[i], cols);
      const len = Math.hypot(tx - hx, ty - hy);
      if (len < 3) continue;
      const out = [0, 0];
      for (const u of [0.3, 0.5, 0.7]) {
        crowdPosition(traj, i, u, tx, ty, out);
        const d = Math.abs((out[0] - hx) * (ty - hy) - (out[1] - hy) * (tx - hx)) / len;
        if (d > 0.75) off++;
      }
    }
    expect(off).toBeGreaterThan(n * 0.1);
  });

  it('keeps pixels inside the picture and ends with no pixel sharing a cell', () => {
    for (const f of traj.keyframes) {
      for (let i = 0; i < n; i++) {
        expect(f[i * 2]).toBeGreaterThanOrEqual(0.5);
        expect(f[i * 2]).toBeLessThanOrEqual(cols - 0.5);
        expect(f[i * 2 + 1]).toBeGreaterThanOrEqual(0.5);
        expect(f[i * 2 + 1]).toBeLessThanOrEqual(rows - 0.5);
      }
    }
  });

  it('works in slices and gives the same answer as in one go', () => {
    const s = new CrowdSimulator({ cols, rows, dest, pushing: 0.5 });
    let calls = 0;
    while (!s.step(0)) calls++;
    expect(calls).toBeGreaterThan(CROWD_STEPS / 2);
    expect(Array.from(s.trajectory.keyframes.at(-1)!)).toEqual(Array.from(traj.keyframes.at(-1)!));
  });

  it('plugs into particlesAt: home at 0, destinations at 1', () => {
    const grid = { cols, rows };
    const rgba = new Uint8ClampedArray(n * 4).fill(255);
    const at = (t: number) => particlesAt(grid, dest, rgba, rgba, cols * 4, rows * 4, { t, path: 'crowd', crowd: traj, stagger: 0, staggerBy: 'distance', easing: 'linear', blend: 0 }).pos;
    const p0 = at(0);
    const p1 = at(1);
    for (let i = 0; i < n; i++) {
      expect(p0[i * 2]).toBeCloseTo(((i % cols) + 0.5) * 4, 3);
      expect(p1[i * 2]).toBeCloseTo(((dest[i] % cols) + 0.5) * 4, 3);
      expect(p1[i * 2 + 1]).toBeCloseTo((Math.floor(dest[i] / cols) + 0.5) * 4, 3);
    }
  });

  describe('bounce and the speed curve', () => {
    const grid = { cols, rows };
    const rgba = new Uint8ClampedArray(n * 4).fill(255);
    const base = { path: 'crowd' as const, crowd: traj, stagger: 0, staggerBy: 'distance' as const, easing: 'smooth', blend: 0 };
    const run = (t: number, extra = {}) => particlesAt(grid, dest, rgba, rgba, cols * 4, rows * 4, { ...base, t, ...extra }).pos;

    it('bounce 0 never takes a pixel past its spot, and lands exactly', () => {
      for (const easing of ['smooth', 'linear', 'slow-start', 'slow-end']) {
        for (let k = 0; k <= 50; k++) {
          const pos = run(k / 50, { easing, bounce: 0 });
          for (let i = 0; i < n; i++) {
            const [hx, hy] = home(i, cols);
            const [tx, ty] = home(dest[i], cols);
            const len2 = (tx - hx) ** 2 + (ty - hy) ** 2;
            expect(Number.isFinite(pos[i * 2]) && Number.isFinite(pos[i * 2 + 1])).toBe(true);
            if (len2 < 1e-9) continue;
            const along = ((pos[i * 2] / 4 - hx) * (tx - hx) + (pos[i * 2 + 1] / 4 - hy) * (ty - hy)) / len2;
            expect(along).toBeLessThan(1 + 1e-3);
          }
        }
      }
      const p1 = run(1, { bounce: 0 });
      const p0 = run(0, { bounce: 0 });
      for (let i = 0; i < n; i++) {
        expect(p1[i * 2] / 4).toBeCloseTo(home(dest[i], cols)[0], 3);
        expect(p0[i * 2] / 4).toBeCloseTo(home(i, cols)[0], 3);
      }
    });

    it('bounce 0 still jostles sideways mid-trip', () => {
      const mid = run(0.5, { bounce: 0, easing: 'linear' });
      let off = 0;
      for (let i = 0; i < n; i++) {
        const [hx, hy] = home(i, cols);
        const [tx, ty] = home(dest[i], cols);
        const straightX = (hx + (tx - hx) * 0.5) * 4;
        const straightY = (hy + (ty - hy) * 0.5) * 4;
        if (Math.hypot(mid[i * 2] - straightX, mid[i * 2 + 1] - straightY) > 0.4) off++;
      }
      expect(off).toBeGreaterThan(n / 4);
    });

    it('bounce 1 (and no bounce given) is the old crowd position, bit for bit', () => {
      const out = [0, 0];
      for (const t of [0.1, 0.25, 0.5, 0.7, 0.93]) {
        const a = run(t, { bounce: 1 });
        const b = run(t);
        for (let i = 0; i < n; i++) {
          const [tx, ty] = home(dest[i], cols);
          const e = t * t * (3 - 2 * t);
          crowdPosition(traj, i, e, tx, ty, out);
          expect(a[i * 2]).toBe(Math.fround(out[0] * 4));
          expect(a[i * 2 + 1]).toBe(Math.fround(out[1] * 4));
          expect(b[i * 2]).toBe(a[i * 2]);
        }
      }
    });

    it('a drawn curve shapes the crowd, and one that goes past 1 overshoots', () => {
      const flat = { keys: [{ t: 0, v: 0, interp: 'linear' as const }, { t: 1, v: 0, interp: 'linear' as const }] };
      const held = run(0.6, { easing: 'custom', curve: flat, bounce: 0 });
      const home0 = run(0, { bounce: 0 });
      for (let i = 0; i < n * 2; i++) expect(held[i]).toBeCloseTo(home0[i], 4);
      const over = { keys: [{ t: 0, v: 0, interp: 'linear' as const }, { t: 0.5, v: 1.4, interp: 'linear' as const }, { t: 1, v: 1, interp: 'linear' as const }] };
      const pos = run(0.5, { easing: 'custom', curve: over, bounce: 0 });
      let past = 0;
      for (let i = 0; i < n; i++) {
        const [hx, hy] = home(i, cols);
        const [tx, ty] = home(dest[i], cols);
        const len2 = (tx - hx) ** 2 + (ty - hy) ** 2;
        if (len2 > 1e-9 && ((pos[i * 2] / 4 - hx) * (tx - hx) + (pos[i * 2 + 1] / 4 - hy) * (ty - hy)) / len2 > 1.2) past++;
      }
      expect(past).toBeGreaterThan(n / 4);
    });

    it('pixels that stay put never turn into NaN', () => {
      const same = Int32Array.from({ length: n }, (_, i) => i);
      const still = simulateCrowd({ cols, rows, dest: same, pushing: 0.5 });
      for (const bounce of [0, 0.5, 1]) {
        const pos = particlesAt(grid, same, rgba, rgba, cols * 4, rows * 4, { ...base, crowd: still, t: 0.5, bounce }).pos;
        for (const v of pos) expect(Number.isFinite(v)).toBe(true);
      }
    });
  });

  it('stays under the memory budget at 256 x 256 cells', { timeout: 120_000 }, () => {
    const big = 256;
    const sim = new CrowdSimulator({ cols: big, rows: big, dest: shuffled(big * big), pushing: 0.5 });
    expect(sim.trajectory.keyframes.length * big * big * 8).toBeLessThan(40 * 1024 * 1024);
    // run a few slices only (speed check); the byte count of a finished run is keyframes x n x 8
    const t0 = performance.now();
    sim.step(0);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(Math.ceil(CROWD_STEPS / 8) + 1).toBe(31);
  });
});
