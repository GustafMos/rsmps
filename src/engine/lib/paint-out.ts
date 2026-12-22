/**
 * The pure parts of Paint Out: which other frames to look at, and how a pixel of one moment maps to another through a tracked plane.
 */
import { applyH, type M3 } from './warp';
import type { PlaneValue } from '../types';

/** Signed frame offsets within `reach` frames on both sides, at most `count` of them, denser near now, nearest first (past before future). */
export function borrowOffsets(reach: number, count: number): number[] {
  const side = (n: number): number[] => {
    const out: number[] = [];
    let last = 0;
    for (let k = 1; k <= n; k++) {
      last = Math.max(last + 1, Math.round(reach * (k / n) ** 1.5));
      if (last > reach) break;
      out.push(last);
    }
    return out;
  };
  const past = side(Math.ceil(count / 2)).map((d) => -d);
  const future = side(Math.floor(count / 2));
  return [...past, ...future].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
}

/** The frames those offsets mean at `frame`: round the loop, else held inside 0..total-1; never this frame, each only once. */
export function borrowFrames(frame: number, offsets: readonly number[], total: number, loop: boolean): number[] {
  const wrap = (f: number) => (loop ? ((f % total) + total) % total : Math.min(total - 1, Math.max(0, f)));
  const seen = new Set([wrap(frame)]);
  const out: number[] = [];
  for (const d of offsets) {
    const f = wrap(frame + d);
    if (!seen.has(f)) out.push(f);
    seen.add(f);
  }
  return out;
}

/** Sends a point of the frame of `now` to the same point of the surface in the frame of `there`, scaled so the divide is positive on it. */
export function planeStep(now: PlaneValue, inverseNow: M3, there: PlaneValue): M3 | null {
  const a = there.h;
  const b = inverseNow;
  const m = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
    const r = Math.floor(i / 3);
    const c = i % 3;
    return a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  }) as M3;
  const cx = now.corners.reduce((s, q) => s + q[0], 0) / 4;
  const cy = now.corners.reduce((s, q) => s + q[1], 0) / 4;
  const w = m[6] * cx + m[7] * cy + m[8];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-9) return null;
  const out = (w < 0 ? m.map((v) => -v) : m) as M3;
  return applyH(out, [cx, cy]).every(Number.isFinite) ? out : null;
}
