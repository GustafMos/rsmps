/**
 * MPM solver: the settings of one simulation and the clock / grid maths. Pure numbers, no graphics card here.
 *
 * Particles carry a material record `mat` = (type, a, b, c), all in 0..1 as the user set them (Set Material writes it into the points
 * attribute `mat`, size 4). Type ids are fixed forever so later parts can add more:
 *   0 Liquid  a = Splashiness (FLIP blend), b = Thickness (viscosity)
 *   1 Sand    a = Stickiness (pile steepness, friction angle 20..45 deg), b = a bit of cohesion
 *   2 Snow    a = Hardness
 *   3 Jelly   a = Stiffness, b = Wobble (lower damping)
 *
 * Time: every frame is `substepsPerFrame` fixed steps of `dt = 1 / (fps * substeps)`, so frame k is always the state after the same
 * number of steps however it was reached (play, scrub, export).
 */
export const MAT_LIQUID = 0;
export const MAT_SAND = 1;
export const MAT_SNOW = 2;
export const MAT_JELLY = 3;
export const MAT_COUNT = 4;

/** Relative densities (liquid = 1). */
export const MAT_DENSITY = [1, 1.6, 0.4, 1] as const;
/** Default point colours per material (straight sRGB rgba) when the particles bring none. */
export const MAT_COLOR: readonly (readonly [number, number, number, number])[] = [
  [0.18, 0.48, 1, 1],
  [0.86, 0.7, 0.42, 1],
  [0.95, 0.97, 1, 1],
  [1, 0.42, 0.55, 1],
];

/** Reference wave speed in world units per second. Every material's stiffness is a speed relative to this (E = rho c^2). */
export const MPM_SPEED = 20;
/** Snow hardening multiplier ceiling (stiffness x this, wave speed x its square root). */
export const SNOW_H_MAX = 3;
export const MAX_SUBSTEPS = 64;
/** Dense grid limits. */
export const MAX_GRID_AXIS = 128;
export const MAX_GRID_CELLS = 2_200_000;
/** CFL number: a wave crosses at most this part of a cell per step. */
export const CFL = 0.3;

/** Wave speed of a material relative to `MPM_SPEED` (before hardening). Mirrored in the shader (wgsl.ts builds from these numbers). */
export function speedFactor(type: number, a: number): number {
  switch (type) {
    case MAT_SAND:
      return 0.85;
    case MAT_SNOW:
      return 0.3 + 0.5 * a;
    case MAT_JELLY:
      return 0.3 + 0.7 * a;
    default:
      return 0.8;
  }
}
/** Same with the most the material can stiffen to. */
export const peakSpeedFactor = (type: number, a: number): number => speedFactor(type, a) * (type === MAT_SNOW ? Math.sqrt(SNOW_H_MAX) : 1);

export type MpmDomain = { mode: 'auto'; pad: number } | { mode: 'fixed'; lo: [number, number, number]; hi: [number, number, number] };

export interface MpmSpec {
  /** Downward pull, world units per second squared (9.8 = Earth if one unit is a metre). */
  gravity: number;
  floorOn: boolean;
  floorY: number;
  /** Coulomb friction of the floor (0 = ice, 1+ = rough). */
  floorFriction: number;
  /** The sim box: 'auto' = the particles' bounds padded by `pad` x the longest side (the floor, when on, is the bottom); or fixed. */
  domain: MpmDomain;
  /** 0..1: more cells (finer, slower). Cells along the longest side go 24 .. 128. */
  detail: number;
  fps: number;
  seed: number;
}

export const defaultMpmSpec = (): MpmSpec => ({
  gravity: 9.8,
  floorOn: true,
  floorY: 0,
  floorFriction: 0.4,
  domain: { mode: 'auto', pad: 0.5 },
  detail: 0.5,
  fps: 30,
  seed: 1,
});

/** Same settings = same simulation. */
export const mpmSignature = (s: MpmSpec): string =>
  JSON.stringify([s.gravity, s.floorOn, s.floorY, s.floorFriction, s.domain.mode === 'auto' ? ['auto', s.domain.pad] : ['fixed', ...s.domain.lo, ...s.domain.hi], s.detail, s.fps, s.seed]);

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export function particleBounds(P: Float32Array, count: number): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 3; k++) {
      const v = P[i * 3 + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  if (count === 0) return { min: [0, 0, 0], max: [1, 1, 1] };
  return { min, max };
}

export interface MpmGrid {
  /** Grid origin (node 0), already 2 cells outside the sim box. */
  origin: [number, number, number];
  dims: [number, number, number];
  dx: number;
  /** The sim box particles stay in. */
  boxLo: [number, number, number];
  boxHi: [number, number, number];
  cells: number;
}

/** The dense grid for a spec and the particles' bounds. Axes capped at 128, total cells at 2.2M (the cell grows to fit). */
export function resolveGrid(spec: MpmSpec, b: Bounds): MpmGrid {
  const lo: [number, number, number] = [0, 0, 0];
  const hi: [number, number, number] = [0, 0, 0];
  if (spec.domain.mode === 'fixed') {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(spec.domain.lo[k], spec.domain.hi[k]);
      hi[k] = Math.max(spec.domain.lo[k], spec.domain.hi[k]);
    }
  } else {
    const ext = Math.max(1e-3, b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    const pad = Math.max(0, spec.domain.pad) * ext;
    for (let k = 0; k < 3; k++) {
      lo[k] = b.min[k] - pad;
      hi[k] = b.max[k] + pad;
    }
    if (spec.floorOn) lo[1] = Math.min(spec.floorY, b.min[1]);
  }
  const size = [0, 1, 2].map((k) => Math.max(1e-3, hi[k] - lo[k]));
  const longest = Math.max(...size);
  const target = Math.round(24 + Math.max(0, Math.min(1, spec.detail)) * 104);
  // the box has `n` cells along an axis, the grid n + 5 (two cells of wall each side)
  let dx = longest / target;
  for (let k = 0; k < 3; k++) dx = Math.max(dx, size[k] / (MAX_GRID_AXIS - 5));
  const dimsOf = (d: number) => size.map((s) => Math.ceil(s / d) + 5) as [number, number, number];
  let dims = dimsOf(dx);
  while (dims[0] * dims[1] * dims[2] > MAX_GRID_CELLS) {
    dx *= 1.03;
    dims = dimsOf(dx);
  }
  return {
    origin: [lo[0] - 2 * dx, lo[1] - 2 * dx, lo[2] - 2 * dx],
    dims,
    dx,
    boxLo: lo,
    boxHi: [lo[0] + (dims[0] - 5) * dx, lo[1] + (dims[1] - 5) * dx, lo[2] + (dims[2] - 5) * dx],
    cells: dims[0] * dims[1] * dims[2],
  };
}

export interface MpmTiming {
  dt: number;
  substepsPerFrame: number;
  /** Wave speed scale actually used: below 1 when the 64-substep cap forced the materials softer than asked. */
  speedScale: number;
  softened: boolean;
}

/** Which materials are present and their strongest `a`: (type -> max a, -1 = absent). */
export function materialsPresent(mat: Float32Array, count: number): number[] {
  const out = [-1, -1, -1, -1];
  for (let i = 0; i < count; i++) {
    const t = Math.max(0, Math.min(MAT_COUNT - 1, Math.round(mat[i * 4])));
    const a = Math.max(0, Math.min(1, mat[i * 4 + 1]));
    if (a > out[t]) out[t] = a;
  }
  return out;
}

/** Time step from the cell size and the stiffest material present (CFL + elastic wave speed), and substeps per frame (capped at 64). */
export function mpmTiming(spec: MpmSpec, grid: MpmGrid, present: number[]): MpmTiming {
  const frameDt = 1 / Math.max(1, spec.fps);
  let cmax = 0;
  for (let t = 0; t < MAT_COUNT; t++) if (present[t] >= 0) cmax = Math.max(cmax, peakSpeedFactor(t, present[t]));
  if (cmax === 0) cmax = 0.8;
  cmax *= MPM_SPEED;
  const height = Math.max(1e-3, grid.boxHi[1] - grid.boxLo[1]);
  const vEst = Math.min(Math.sqrt(2 * Math.abs(spec.gravity) * height), 0.5 * cmax);
  const dtWanted = (CFL * grid.dx) / (cmax + vEst);
  let n = Math.ceil(frameDt / dtWanted);
  let speedScale = 1;
  if (n > MAX_SUBSTEPS) {
    n = MAX_SUBSTEPS;
    const dt = frameDt / n;
    speedScale = Math.max(0.2, Math.min(1, ((CFL * grid.dx) / dt - vEst) / cmax));
  }
  n = Math.max(1, n);
  return { dt: frameDt / n, substepsPerFrame: n, speedScale, softened: speedScale < 1 };
}

/** Steps done when frame `frame` is showing. */
export const stepsAtFrame = (substeps: number, frame: number): number => Math.max(0, Math.floor(frame)) * substeps;
