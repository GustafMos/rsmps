/**
 * Copies of a model along a path (pure): where each copy stands and which way it faces, as 4x4 matrices (column-major, scene space).
 * Used by Copies Along Path. A copy's front is +z, like every 3D node here, and turns to point along the path.
 */
import { pathPointAt, pathTangentAt } from './path';
import type { PathValue, Vec3 } from '../types';

export interface CopyOptions {
  count: number;
  /** Turn each copy to face along the path. */
  align: boolean;
  /** Size of the first copy (a factor on top of the fitted size). */
  scale: number;
  /** Size of the last copy as a factor of the first (1 = all the same). */
  scaleEnd: number;
  /** Slide along the path, in whole paths (0..1 = once round; wraps). */
  slide: number;
}

export const MAX_COPIES = 300;

const fract = (x: number) => x - Math.floor(x);
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

/** The place (0..1 along the path) of every copy. Closed paths space them round the loop, open ones across the line; `slide` wraps round. */
export function copyStops(path: PathValue, count: number, slide: number): number[] {
  const n = Math.max(1, Math.min(MAX_COPIES, Math.round(count)));
  return Array.from({ length: n }, (_, i) => fract((path.closed ? i / n : (i + 0.5) / n) + slide));
}

/** One matrix per copy: turn to face along the path, scale, move to the point. Position in the copy's own space must be centred (see fitModel). */
export function copyMatrices(path: PathValue, o: CopyOptions): { matrices: number[][]; stops: number[] } {
  const stops = copyStops(path, o.count, o.slide);
  const matrices = stops.map((t) => {
    const pos = pathPointAt(path, t);
    let r: Vec3 = [1, 0, 0];
    let u: Vec3 = [0, 1, 0];
    let f: Vec3 = [0, 0, 1];
    if (o.align) {
      const tan = pathTangentAt(path, t);
      if (Math.hypot(tan[0], tan[1], tan[2]) > 0) {
        f = tan;
        const up: Vec3 = Math.abs(tan[1]) > 0.999 ? [0, 0, 1] : [0, 1, 0];
        r = unit(cross(up, f));
        u = cross(f, r);
      }
    }
    // the size ramps with the place on the path, so a copy that slides along changes size smoothly
    const s = o.scale * (1 + (o.scaleEnd - 1) * t);
    return [r[0] * s, r[1] * s, r[2] * s, 0, u[0] * s, u[1] * s, u[2] * s, 0, f[0] * s, f[1] * s, f[2] * s, 0, pos[0], pos[1], pos[2], 1];
  });
  return { matrices, stops };
}

/** a * b for column-major 4x4 matrices. */
export function mul4(a: readonly number[], b: readonly number[]): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
