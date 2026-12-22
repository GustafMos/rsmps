/**
 * Falloff: how strongly a point follows a dragged point, by its distance (Proportional Edit, like the O key in a 3D editor).
 * Pure: no DOM, no GPU. Shared by Mesh Warp and any other editor that pulls neighbours along (3D editor, masks, paths, curves).
 */
export type FalloffShape = 'smooth' | 'sphere' | 'root' | 'sharp' | 'linear' | 'constant' | 'random';

export const FALLOFF_SHAPES: { value: FalloffShape; label: string }[] = [
  { value: 'smooth', label: 'Smooth' },
  { value: 'sphere', label: 'Sphere' },
  { value: 'root', label: 'Root' },
  { value: 'sharp', label: 'Sharp' },
  { value: 'linear', label: 'Linear' },
  { value: 'constant', label: 'Constant' },
  { value: 'random', label: 'Random' },
];

export const isFalloffShape = (v: unknown): v is FalloffShape => FALLOFF_SHAPES.some((s) => s.value === v);

/** A stable pseudo-random number 0..1 for a whole-number seed (same seed, same number). */
export function seeded(seed: number): number {
  let h = (Math.floor(seed) | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The weight 0..1 of a point `dist` away from the dragged one: 1 at distance 0, 0 at `radius` and beyond (Constant and Random are
 * 1 / a random value right up to the radius). `seed` picks the random value for Random (use the point's index).
 */
export function falloffWeight(shape: FalloffShape, dist: number, radius: number, seed = 0): number {
  if (!(radius > 0) || !(dist < radius)) return 0;
  const t = 1 - Math.max(0, dist) / radius; // 1 at the centre, 0 at the edge
  switch (shape) {
    case 'sphere': return Math.sqrt(Math.max(0, 2 * t - t * t));
    case 'root': return Math.sqrt(t);
    case 'sharp': return t * t;
    case 'linear': return t;
    case 'constant': return 1;
    case 'random': return seeded(seed);
    default: return t * t * (3 - 2 * t); // smooth
  }
}

/**
 * Weights for a list of 2D or 3D points around the one at `centreIndex` (that one is always 1). `metric` scales each axis before the
 * distance is taken, for example the picture's width and height in pixels so the circle is round on a wide picture.
 */
export function falloffWeights(shape: FalloffShape, points: readonly (readonly number[])[], centreIndex: number, radius: number, metric?: readonly number[]): number[] {
  const o = points[centreIndex];
  if (!o) return points.map(() => 0);
  return points.map((p, i) => {
    if (i === centreIndex) return 1;
    let s = 0;
    for (let k = 0; k < Math.max(p.length, o.length); k++) {
      const d = ((p[k] ?? 0) - (o[k] ?? 0)) * (metric?.[k] ?? 1);
      s += d * d;
    }
    return falloffWeight(shape, Math.sqrt(s), radius, i);
  });
}

/** One mouse-wheel notch (deltaY 100) changes the radius by about this much. */
const NOTCH = 0.1;
const within = (v: number, l: { min: number; max: number }) => Math.min(l.max, Math.max(l.min, v));

/** The radius after a wheel turn: multiplicative like the O-key tool (scrolling down, deltaY > 0, shrinks; about 10% a notch). */
export function changeRadius(radius: number, wheelDeltaY: number, limits: { min: number; max: number }): number {
  return within(radius * Math.exp((-wheelDeltaY / 100) * NOTCH), limits);
}

/** The radius after a two-finger pinch: `ratio` = finger gap now / finger gap when the pinch began (above 1 grows). */
export function pinchRadius(radiusAtStart: number, ratio: number, limits: { min: number; max: number }): number {
  return within(radiusAtStart * (ratio > 0 && Number.isFinite(ratio) ? ratio : 1), limits);
}
