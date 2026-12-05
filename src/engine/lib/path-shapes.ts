/** Ready-made 3D paths for the 3D Path node (pure). Scene units: x right, y up, z into the screen. Everything is centred on the origin. */
import type { PathValue, Vec3 } from '../types';
import { PATH_SAMPLES, resampleEven } from './path';

export type PathShape = 'circle' | 'oval' | 'eight' | 'spiral' | 'wave' | 'line' | 'square';

export interface ShapeOptions {
  size: number;
  /** Spiral: how far it climbs. Wave: how tall the waves are. Line: how far it climbs. */
  height: number;
  /** Spiral turns / number of waves. */
  turns: number;
  /** Lean the whole shape about the left-right axis, degrees. */
  tilt: number;
  /** Raise the whole shape. */
  lift: number;
}

const N = 720;
const TAU = Math.PI * 2;

/** The dense control polyline of a preset (before tilt and lift), and whether it closes. */
export function shapePoints(shape: PathShape, o: ShapeOptions): { pts: Vec3[]; closed: boolean } {
  const r = Math.max(0.01, o.size) / 2;
  const range = (f: (a: number, u: number) => Vec3, closed: boolean) => ({
    pts: Array.from({ length: N }, (_, i) => f((i / (closed ? N : N - 1)) * TAU, i / (closed ? N : N - 1))),
    closed,
  });
  switch (shape) {
    case 'oval':
      // starts in front (nearest the default camera) and goes round to the right, like the circle
      return range((a) => [r * Math.cos(a - Math.PI / 2), 0, 0.6 * r * Math.sin(a - Math.PI / 2)], true);
    case 'eight':
      return range((a) => [r * Math.sin(a), 0, 0.5 * r * Math.sin(2 * a)], true);
    case 'spiral': {
      const turns = Math.max(0.25, o.turns);
      return range((_, u) => [r * Math.cos(-Math.PI / 2 + u * turns * TAU), o.height * u, r * Math.sin(-Math.PI / 2 + u * turns * TAU)], false);
    }
    case 'wave':
      return range((_, u) => [(u - 0.5) * o.size, o.height * Math.sin(u * Math.max(0.25, o.turns) * TAU), 0], false);
    case 'line':
      return range((_, u) => [(u - 0.5) * o.size, o.height * u, 0], false);
    case 'square': {
      // a square with rounded corners, starting in the middle of the front side and going right
      const k = 0.3 * r;
      const side = 2 * (r - k);
      const arc = Math.PI * 0.5 * k;
      const per = 4 * side + 4 * arc;
      return range((_, u) => {
        let d = ((u + 0.0) % 1) * per;
        // walk: front side from its middle to the right, then corners/sides anticlockwise seen from above (towards +z)
        const segs: ((s: number) => Vec3)[] = [];
        const lens: number[] = [];
        const corner = (cx: number, cz: number, a0: number) => (s: number): Vec3 => [cx + k * Math.cos(a0 + s * (Math.PI / 2)), 0, cz + k * Math.sin(a0 + s * (Math.PI / 2))];
        const sideF = (x0: number, z0: number, x1: number, z1: number) => (s: number): Vec3 => [x0 + (x1 - x0) * s, 0, z0 + (z1 - z0) * s];
        const h = r - k;
        // start: middle of the front side (z = -r), moving +x
        segs.push(sideF(0, -r, h, -r)); lens.push(h);
        segs.push(corner(h, -h, -Math.PI / 2)); lens.push(arc);
        segs.push(sideF(r, -h, r, h)); lens.push(side);
        segs.push(corner(h, h, 0)); lens.push(arc);
        segs.push(sideF(h, r, -h, r)); lens.push(side);
        segs.push(corner(-h, h, Math.PI / 2)); lens.push(arc);
        segs.push(sideF(-r, h, -r, -h)); lens.push(side);
        segs.push(corner(-h, -h, Math.PI)); lens.push(arc);
        segs.push(sideF(-h, -r, 0, -r)); lens.push(h);
        for (let i = 0; i < segs.length; i++) {
          if (d <= lens[i] || i === segs.length - 1) return segs[i](lens[i] > 0 ? Math.min(1, d / lens[i]) : 0);
          d -= lens[i];
        }
        return [0, 0, -r];
      }, true);
    }
    case 'circle':
    default:
      // starts in front (-z, nearest the default camera) and goes round to the right
      return range((a) => [r * Math.cos(a - Math.PI / 2), 0, r * Math.sin(a - Math.PI / 2)], true);
  }
}

/** Lean about the x axis by `tilt` degrees, then raise by `lift`. */
export function tiltAndLift(pts: Vec3[], tilt: number, lift: number): Vec3[] {
  const a = (tilt * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return pts.map(([x, y, z]) => [x, y * c - z * s + lift, y * s + z * c]);
}

/** An even-spaced PathValue from a dense polyline. */
export function pathOf(pts: Vec3[], closed: boolean, samples = PATH_SAMPLES): PathValue {
  const r = resampleEven(pts, closed, samples);
  return { kind: 'path', pts: r.pts, closed, length: r.length };
}

/** A path made by Draw Path (or any other), scaled by `size / 4` (4 = as drawn) and raised: the "Lift a drawn path" use of 3D Path. */
export function liftPath(src: PathValue, size: number, raise: number): PathValue {
  const k = Math.max(0.01, size) / 4;
  const pts = src.pts.map((p): Vec3 => [p[0] * k, p[1] * k + raise, p[2] * k]);
  return { kind: 'path', pts, closed: src.closed, length: src.length * k };
}
