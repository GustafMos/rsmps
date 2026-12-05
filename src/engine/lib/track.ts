import type { TrackValue } from '../types';

/**
 * Racing track geometry: pure functions, no GPU. A track is a closed centre line in world x / z (scene units, the floor is y = -1 where a
 * default 3D Object stands), resampled so its points are evenly spaced. Point 0 is the start line and the road runs toward point 1.
 * Heading convention of Drive: 0 faces +z, a positive heading turns toward +x.
 */
export type TrackShape = 'oval' | 'kidney' | 'eight' | 'twisty' | 'random';

/** Small deterministic random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = (Math.floor(seed) * 2654435761 + 12345) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The raw closed curve of a shape, t in [0, 1): where it starts is at the bottom of the picture, heading +x. */
function curve(shape: TrackShape, seed: number, size: number): (t: number) => [number, number] {
  const TAU = Math.PI * 2;
  switch (shape) {
    case 'oval':
      return (t) => {
        const a = TAU * t - Math.PI / 2;
        return [size * Math.cos(a), 0.68 * size * Math.sin(a)];
      };
    case 'kidney':
      return (t) => {
        const a = TAU * t - Math.PI / 2;
        return [size * Math.cos(a), 0.6 * size * Math.sin(a) + 0.24 * size * Math.cos(a) ** 2];
      };
    case 'eight':
      return (t) => {
        const a = TAU * t - Math.PI / 4;
        return [size * Math.cos(a), 0.55 * size * Math.sin(2 * a)];
      };
    default: {
      // a wobbly loop: radius = 1 + a few waves, seen from the middle (it never crosses itself)
      const r = rng(shape === 'twisty' ? seed + 1000 : seed);
      const ks = shape === 'twisty' ? [2, 3, 4, 5, 6, 7] : [2, 3, 4];
      const waves = ks.map((k) => ({ k, amp: ((shape === 'twisty' ? 0.3 : 0.34) / k) * (0.4 + 0.6 * r()), ph: r() * TAU }));
      // start at the bottom: the radius there is whatever it is, the direction is nearly +x
      return (t) => {
        const a = TAU * t - Math.PI / 2;
        let rad = 1;
        for (const w of waves) rad += w.amp * Math.cos(w.k * a + w.ph);
        return [size * rad * Math.cos(a), 0.72 * size * rad * Math.sin(a)];
      };
    }
  }
}

/** Build a closed track. `size` is about the half width of the whole loop. Evenly spaced points, point 0 at the start line. */
export function buildTrack(shape: TrackShape | string, seed: number, size: number, width: number): TrackValue {
  const sz = Math.max(2, size);
  const f = curve(shape as TrackShape, seed, sz);
  const DENSE = 2400;
  const dense: [number, number][] = [];
  for (let i = 0; i < DENSE; i++) dense.push(f(i / DENSE));
  const cum = [0];
  for (let i = 1; i <= DENSE; i++) {
    const a = dense[i - 1];
    const b = dense[i % DENSE];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[DENSE];
  const n = Math.max(48, Math.min(720, Math.round(length / Math.max(0.15, width * 0.3))));
  const points: [number, number][] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = (i / n) * length;
    while (j < DENSE - 1 && cum[j + 1] < target) j++;
    const span = cum[j + 1] - cum[j] || 1;
    const u = (target - cum[j]) / span;
    const a = dense[j];
    const b = dense[(j + 1) % DENSE];
    points.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  // centre the loop on the origin (its bounding box), so the default camera looks at the middle of it
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of points) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  return { kind: 'track', points: points.map(([x, z]) => [x - cx, z - cz]), width: Math.max(0.2, width), length };
}

/** Distance along the road between two neighbouring points. */
export const segLength = (t: TrackValue): number => t.length / t.points.length;

/** Where the start line is and which way the road runs from it (heading in degrees, Drive's convention). */
export function startPose(t: TrackValue): { x: number; z: number; heading: number } {
  const [x, z] = t.points[0];
  const [nx, nz] = t.points[1 % t.points.length];
  const [px, pz] = t.points[t.points.length - 1];
  // the direction across point 0 (smoother than the single segment after it)
  return { x, z, heading: (Math.atan2(nx - px, nz - pz) * 180) / Math.PI };
}

export interface TrackHit {
  /** Index of the segment (it runs from point `seg` to the next). */
  seg: number;
  /** Distance along the road from the start line, 0 .. length. */
  s: number;
  /** Distance from the centre line (always >= 0). */
  dist: number;
  /** Sideways offset from the centre line: positive to the right of the driving direction. */
  lateral: number;
  /** The closest point on the centre line. */
  x: number;
  z: number;
  /** Unit direction of the road there. */
  tx: number;
  tz: number;
}

function hitSeg(t: TrackValue, i: number, x: number, z: number): TrackHit {
  const n = t.points.length;
  const a = t.points[i];
  const b = t.points[(i + 1) % n];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1e-9;
  const u = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
  const px = a[0] + dx * u;
  const pz = a[1] + dz * u;
  const len = Math.sqrt(len2);
  const tx = dx / len;
  const tz = dz / len;
  const ox = x - px;
  const oz = z - pz;
  return { seg: i, s: (i + u) * (t.length / n), dist: Math.hypot(ox, oz), lateral: ox * tz - oz * tx, x: px, z: pz, tx, tz };
}

/**
 * The closest point of the road to (x, z). With `hint` (the segment found last frame) only the segments around it are looked at, so a
 * figure eight does not jump to the other branch where it crosses itself; if nothing there is near, it looks everywhere.
 */
export function nearestOnTrack(t: TrackValue, x: number, z: number, hint?: number): TrackHit {
  const n = t.points.length;
  let best: TrackHit | null = null;
  const scan = (from: number, count: number) => {
    for (let k = 0; k < count; k++) {
      const h = hitSeg(t, (((from + k) % n) + n) % n, x, z);
      if (!best || h.dist < best.dist) best = h;
    }
  };
  if (hint !== undefined && Number.isFinite(hint)) {
    const w = Math.max(8, Math.ceil(n / 8));
    scan(Math.round(hint) - w, w * 2 + 1);
    if (best && (best as TrackHit).dist <= t.width * 2) return best;
    best = null;
  }
  scan(0, n);
  return best as unknown as TrackHit;
}

/** Progress 0..1 around the track for a distance along it. */
export const progressOf = (t: TrackValue, s: number): number => (((s % t.length) + t.length) % t.length) / t.length;

/** The difference of two distances along the loop, wrapped to (-length/2, length/2]: how far forward (positive) the car went. */
export function wrapDelta(t: TrackValue, d: number): number {
  const L = t.length;
  let r = d % L;
  if (r > L / 2) r -= L;
  else if (r <= -L / 2) r += L;
  return r;
}

/** How far from the centre line the soft wall stands. */
export const wallDistance = (t: TrackValue): number => t.width / 2 + Math.max(1.5, t.width * 0.6);

export interface TrackMesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** rgba8 per vertex (sRGB). */
  colors: Uint8Array;
  vertexCount: number;
}

export interface TrackColors {
  road: readonly number[];
  curbA: readonly number[];
  curbB: readonly number[];
  line: readonly number[];
}

const byte = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);

/**
 * The road as a flat ribbon at height `y`: the road, a curb on each side alternating two colors, a dashed centre line, and (optionally)
 * a checkered start line across the road at point 0. Each little quad has its own four vertices, so every one has its own flat color.
 */
export function trackMesh(t: TrackValue, c: TrackColors, startLine: boolean, y: number): TrackMesh {
  const n = t.points.length;
  const seg = t.length / n;
  const half = t.width / 2;
  const curbW = Math.max(0.15, t.width * 0.14);
  const curbEvery = Math.max(1, Math.round((t.width * 0.28) / seg));
  const dashEvery = Math.max(1, Math.round((t.width * 0.55) / seg));
  const lineW = Math.max(0.04, t.width * 0.03);
  const checker = 8;
  const cells: { i: number; a: number; b: number; col: readonly number[] }[] = [];
  const nrm = (i: number): [number, number] => {
    const p = t.points[(i + n - 1) % n];
    const q = t.points[(i + 1) % n];
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [dz / l, -dx / l]; // right of travel
  };
  const rows = startLine ? 2 : 0;
  for (let i = 0; i < n; i++) {
    const curb = Math.floor(i / curbEvery) % 2 === 0 ? c.curbA : c.curbB;
    cells.push({ i, a: -half - curbW, b: -half, col: curb });
    cells.push({ i, a: half, b: half + curbW, col: curb });
    if (i < rows && startLine) {
      for (let k = 0; k < checker; k++) {
        const on = (k + i) % 2 === 0;
        cells.push({ i, a: -half + (t.width * k) / checker, b: -half + (t.width * (k + 1)) / checker, col: on ? c.line : c.road.map((v, j) => (j < 3 ? v * 0.25 : v)) });
      }
    } else if (Math.floor(i / dashEvery) % 2 === 0) {
      cells.push({ i, a: -half, b: -lineW, col: c.road });
      cells.push({ i, a: -lineW, b: lineW, col: c.line });
      cells.push({ i, a: lineW, b: half, col: c.road });
    } else {
      cells.push({ i, a: -half, b: half, col: c.road });
    }
  }
  const positions = new Float32Array(cells.length * 12);
  const colors = new Uint8Array(cells.length * 16);
  const indices = new Uint32Array(cells.length * 6);
  const normals: [number, number][] = [];
  for (let i = 0; i < n; i++) normals.push(nrm(i));
  cells.forEach((cell, ci) => {
    const j = (cell.i + 1) % n;
    const corners: [number, number][] = [
      [t.points[cell.i][0] + normals[cell.i][0] * cell.a, t.points[cell.i][1] + normals[cell.i][1] * cell.a],
      [t.points[cell.i][0] + normals[cell.i][0] * cell.b, t.points[cell.i][1] + normals[cell.i][1] * cell.b],
      [t.points[j][0] + normals[j][0] * cell.b, t.points[j][1] + normals[j][1] * cell.b],
      [t.points[j][0] + normals[j][0] * cell.a, t.points[j][1] + normals[j][1] * cell.a],
    ];
    corners.forEach(([x, z], k) => {
      const v = ci * 4 + k;
      positions.set([x, y, z], v * 3);
      colors.set([byte(cell.col[0]), byte(cell.col[1]), byte(cell.col[2]), byte(cell.col[3] ?? 1)], v * 4);
    });
    const v = ci * 4;
    // counter-clockwise seen from above (+y): the road faces up
    indices.set([v, v + 2, v + 1, v, v + 3, v + 2], ci * 6);
  });
  return { positions, indices, colors, vertexCount: cells.length * 4 };
}
