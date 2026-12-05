import type { TrackValue } from '../types';

/**
 * Pickups: things to collect along a Race Track. Everything here is pure (the Pickups node keeps the state between frames, see
 * `keepsState`), so the rules can be tested without drawing anything.
 */

export type PickupShape = 'gem' | 'star' | 'ring' | 'orb';

export interface PickupState {
  /** Per pickup: the second it was taken, or -1 while it is there. */
  takenAt: number[];
  /** All pickups taken this run (a pickup that came back and was taken again counts again). */
  collected: number;
  /** How many were taken on the latest step (0 on most frames). */
  just: number;
}

/** A small deterministic random in 0..1 (the same seed and index always give the same number). */
export function rand01(seed: number, i: number, k = 0): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(i + 1, 668265263) + Math.imul(k + 1, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The point at road distance `s` from the start line, and the unit direction pointing to the right of the driving direction. */
export function pointAtDistance(t: TrackValue, s: number): { x: number; z: number; rx: number; rz: number } {
  const n = t.points.length;
  const seg = t.length / n;
  const f = ((s % t.length) + t.length) % t.length / seg;
  const i = Math.min(n - 1, Math.floor(f));
  const u = f - i;
  const a = t.points[i];
  const b = t.points[(i + 1) % n];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return { x: a[0] + dx * u, z: a[1] + dz * u, rx: dz / l, rz: -dx / l };
}

/**
 * Where the pickups sit: spread evenly along the road (a little shifted by the seed), keeping clear of the start line so none sits
 * under (or right behind) the car at the beginning. `spread` 0 = on the centre line, 1 = anywhere across the road.
 */
export function pickupSpots(t: TrackValue, count: number, spread: number, seed: number): [number, number][] {
  const n = Math.max(0, Math.round(count));
  const out: [number, number][] = [];
  const room = Math.max(0, t.width / 2 - 0.8) * Math.min(1, Math.max(0, spread));
  for (let i = 0; i < n; i++) {
    const s = (0.06 + (0.88 * (i + 0.5 + (rand01(seed, i, 1) - 0.5) * 0.5)) / n) * t.length;
    const side = (rand01(seed, i, 2) * 2 - 1) * room;
    const p = pointAtDistance(t, s);
    out.push([p.x + p.rx * side, p.z + p.rz * side]);
  }
  return out;
}

/**
 * One step. The car is at (x, z) at `seconds`. A pickup within `radius` of the car is taken; a taken one comes back `comesBack`
 * seconds later (0 = never). No car (x or z is null) only lets pickups come back.
 */
export function stepPickups(prev: PickupState | null, count: number, car: [number, number] | null, spots: [number, number][], radius: number, seconds: number, comesBack: number): PickupState {
  const n = spots.length;
  const takenAt = prev && prev.takenAt.length === n ? prev.takenAt.slice() : new Array<number>(n).fill(-1);
  const collected0 = prev && prev.takenAt.length === n ? prev.collected : 0;
  let just = 0;
  for (let i = 0; i < n; i++) {
    if (takenAt[i] >= 0 && comesBack > 0 && seconds - takenAt[i] >= comesBack) takenAt[i] = -1;
    if (takenAt[i] < 0 && car && Math.hypot(spots[i][0] - car[0], spots[i][1] - car[1]) <= radius) {
      takenAt[i] = seconds;
      just++;
    }
  }
  return { takenAt, collected: collected0 + just, just };
}

/** HSV (all 0..1) to straight sRGB rgb 0..1. */
export function hsv(h: number, s: number, v: number): [number, number, number] {
  const k = (n: number) => (n + h * 6) % 6;
  const f = (n: number) => v - v * s * Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [f(5), f(3), f(1)];
}

/** A flat-shaded triangle soup of a shape of radius 1, as triangles of three points each (counter-clockwise from outside). */
export function shapeTriangles(shape: PickupShape | string): [number, number, number][][] {
  const tris: [number, number, number][][] = [];
  type V = [number, number, number];
  const bipyramid = (ring: V[], top: V, bottom: V) => {
    const m = ring.length;
    for (let i = 0; i < m; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % m];
      tris.push([a, b, top]);
      tris.push([b, a, bottom]);
    }
  };
  if (shape === 'star') {
    // a five-pointed star seen face on (in the x/y plane), with some thickness
    const ring: V[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 1 : 0.45;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      ring.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
    }
    // ring runs counter-clockwise seen from +z: front is +z
    bipyramid(ring, [0, 0, 0.3], [0, 0, -0.3]);
  } else if (shape === 'ring') {
    const U = 14;
    const Vn = 6;
    const R = 0.72;
    const r = 0.28;
    const P = (u: number, v: number): V => {
      const a = (u / U) * Math.PI * 2;
      const b = (v / Vn) * Math.PI * 2;
      return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)];
    };
    for (let u = 0; u < U; u++) {
      for (let v = 0; v < Vn; v++) {
        const a = P(u, v), b = P(u + 1, v), c = P(u + 1, v + 1), d = P(u, v + 1);
        tris.push([a, c, b], [a, d, c]);
      }
    }
  } else if (shape === 'orb') {
    const U = 10;
    const Vn = 6;
    const P = (u: number, v: number): V => {
      const a = (u / U) * Math.PI * 2;
      const b = (v / Vn) * Math.PI;
      return [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
    };
    for (let u = 0; u < U; u++) {
      for (let v = 0; v < Vn; v++) {
        const a = P(u, v), b = P(u + 1, v), c = P(u + 1, v + 1), d = P(u, v + 1);
        if (v > 0) tris.push([a, b, c]);
        if (v < Vn - 1) tris.push([a, c, d]);
      }
    }
  } else {
    // gem: a tall six-sided diamond with a flat-ish crown
    const ring: V[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ring.push([Math.cos(a) * 0.7, 0.15, Math.sin(a) * 0.7]);
    }
    bipyramid(ring.slice().reverse(), [0, 1, 0], [0, -1, 0]);
  }
  return tris;
}

export const PICKUP_SHAPES: { value: PickupShape; label: string }[] = [
  { value: 'gem', label: 'Gem' },
  { value: 'star', label: 'Star' },
  { value: 'ring', label: 'Ring' },
  { value: 'orb', label: 'Orb' },
];

/** The text of Score Text with {a}, {b} and {c} replaced by numbers: whole numbers without decimals, others with one decimal. */
export function formatScore(template: string, v: { a: number; b: number; c: number }): string {
  const fmt = (x: number) => (Number.isFinite(x) ? (Math.abs(x - Math.round(x)) < 0.005 ? String(Math.round(x)) : x.toFixed(1)) : '0');
  return template.replace(/\{([abc])\}/gi, (_m, k: string) => fmt(v[k.toLowerCase() as 'a' | 'b' | 'c']));
}
