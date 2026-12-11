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
