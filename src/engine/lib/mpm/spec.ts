/**
 * MPM solver: the settings of one simulation and the clock / grid maths. Pure numbers, no graphics card here.
 *
 * Particles carry a material record `mat` = (type, a, b, c), all in 0..1 as the user set them (Set Material writes it into the points
 * attribute `mat`, size 4). Type ids are fixed forever so later parts can add more:
 *   0 Liquid  a = Splashiness (FLIP blend), b = Thickness (viscosity)
 *   1 Sand    a = Stickiness (pile steepness, friction angle 20..45 deg), b = a bit of cohesion
 *   2 Snow    a = Hardness
 *   3 Jelly   a = Stiffness, b = Wobble (lower damping)
 *   4 Metal   a = Stiffness (how hard to bend), b = Give (how easily it bends for good: von Mises yield)
 *   5 Foam    a = Stiffness (soft to firm), b = Stickiness (viscosity, and how slowly it slumps)
 *
 * A second record `matTo` = (toId or -1, rule + 4 x recolour, threshold, spread) says what a particle turns into, once (see changeThreshold).
 *
 * Time: every frame is `substepsPerFrame` fixed steps of `dt = 1 / (fps * substeps)`, so frame k is always the state after the same
 * number of steps however it was reached (play, scrub, export).
 */
export const MAT_LIQUID = 0;
export const MAT_SAND = 1;
export const MAT_SNOW = 2;
export const MAT_JELLY = 3;
export const MAT_METAL = 4;
export const MAT_FOAM = 5;
export const MAT_COUNT = 6;

/** Relative densities (liquid = 1). */
export const MAT_DENSITY = [1, 1.6, 0.4, 1, 3, 0.2] as const;
/** The slider values (a, b) a particle gets when it CHANGES into a material: the Set Material defaults, but loose dry sand so a crumble spreads. */
export const MAT_DEFAULT_AB: readonly (readonly [number, number])[] = [
  [0.6, 0.1],
  [0.2, 0],
  [0.5, 0],
  [0.4, 0.6],
  [0.6, 0.5],
  [0.4, 0.5],
];
/** The colour Set Material gives each material (straight sRGB rgba); a particle that changes takes the new one when asked to. */
export const MAT_SET_COLOR: readonly (readonly [number, number, number, number])[] = [
  [0.35, 0.65, 0.95, 1],
  [0.82, 0.69, 0.45, 1],
  [0.96, 0.98, 1, 1],
  [0.95, 0.4, 0.62, 1],
  [0.72, 0.74, 0.78, 1],
  [1, 0.98, 0.93, 1],
];
/** What makes a particle change (matTo.y): after some time / above some speed / stretched / hit hard. */
export const CHANGE_AGE = 0;
export const CHANGE_SPEED = 1;
export const CHANGE_STRETCH = 2;
export const CHANGE_HIT = 3;

/**
 * The physical threshold stored in matTo.z for a rule and the 0..1 slider (seconds for the age rule, used as they are):
 *   speed   world units per second, 0.02..0.62 of the reference wave speed (0.4 .. 12.4 at 20)
 *   stretch largest stretch beyond rest length (0.1 = 10 percent longer .. 1.6 = 2.6 times)
 *   hit     total speed shed in knocks, world units per second (0.5 = a tap, 9.5 = a fall from 4 m)
 */
export function changeThreshold(rule: number, level: number): number {
  const l = Math.max(0, Math.min(1, level));
  if (rule === CHANGE_AGE) return Math.max(0, level);
  if (rule === CHANGE_SPEED) return (0.02 + 0.6 * l) * MPM_SPEED;
  if (rule === CHANGE_STRETCH) return 0.1 + 1.5 * l;
  return 0.5 + 9 * l;
}
/** Default point colours per material (straight sRGB rgba) when the particles bring none. */
export const MAT_COLOR: readonly (readonly [number, number, number, number])[] = [
  [0.18, 0.48, 1, 1],
  [0.86, 0.7, 0.42, 1],
  [0.95, 0.97, 1, 1],
  [1, 0.42, 0.55, 1],
  [0.72, 0.74, 0.78, 1],
  [1, 0.98, 0.93, 1],
];

/** Reference wave speed in world units per second. Every material's stiffness is a speed relative to this (E = rho c^2). */
export const MPM_SPEED = 20;
/** Snow hardening multiplier ceiling (stiffness x this, wave speed x its square root). */
export const SNOW_H_MAX = 3;
export const MAX_SUBSTEPS = 64;
/** Dense grid limits (the dense fallback only). */
export const MAX_GRID_AXIS = 128;
export const MAX_GRID_CELLS = 2_200_000;
/** Sparse grid: the virtual box may be this many cells along an axis, and its block table (one u32 per 4 x 4 x 4 cells) this many entries. */
export const MAX_VIRTUAL_AXIS = 1024;
export const MAX_BLOCK_TABLE = 8_388_608;
/** The most blocks a sparse grid holds at once (one block = 64 cells = 4 KB of grid data; the indirect dispatch tops out at 65535). */
export const MAX_POOL_BLOCKS = 16_384;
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
    case MAT_METAL:
      return 0.5 + 0.5 * a;
    case MAT_FOAM:
      return 0.2 + 0.4 * a;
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
  /**
   * How far apart the particles are seeded (world units). 0 = unknown: they are assumed to sit at dx / 2 (2 per cell per axis, what the
   * demo does) and `detail` picks the grid. With a spacing the grid is `cellScale x spacing` (before the grid caps) and each particle
   * carries the volume it really covers, so the materials behave the same however the points were spaced.
   */
  spacing: number;
  /** With a spacing: cell size in particle spacings (2 = 8 particles a cell). Smaller = finer grid, fewer particles per cell. */
  cellScale: number;
  /**
   * Let still things rest: a block of material that has not moved for a quarter of a second goes to sleep (it costs nothing until
   * something hits it or a change of material is due). Sparse grid only. The library default is off (the old byte-for-byte maths);
   * Simulate Materials sets it from its "Let still things rest" setting (see docs/MATERIALS.md, "Resting particles").
   */
  rest: boolean;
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
  spacing: 0,
  cellScale: 2,
  rest: false,
});

/** Resting particles: a block goes to sleep after this many seconds of simulated time without a particle that moves. */
export const REST_SECONDS = 0.25;
/**
 * Resting particles: the speeds (world units per second) below which a particle is "still", for solids and for liquid (much lower: a
 * puddle must not look frozen mid flow), and Scaled by
 * sqrt(gravity x cell), so a scene made ten times bigger rests the same way. Gravity below 1 counts as 1.
 */
export function restSpeeds(spec: MpmSpec, dx: number): { solid: number; liquid: number } {
  const u = Math.sqrt(Math.max(1, Math.abs(spec.gravity)) * dx);
  return { solid: 0.03 * u, liquid: 0.015 * u };
}
/** Substeps of a calm block before it sleeps. */
export const restSubsteps = (dt: number): number => Math.max(2, Math.ceil(REST_SECONDS / dt));

/** Same settings = same simulation. */
export const mpmSignature = (s: MpmSpec): string =>
  JSON.stringify([s.gravity, s.floorOn, s.floorY, s.floorFriction, s.domain.mode === 'auto' ? ['auto', s.domain.pad] : ['fixed', ...s.domain.lo, ...s.domain.hi], s.detail, s.fps, s.seed, s.spacing, s.cellScale, ...(s.rest ? [1] : [])]);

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

/** Blocks of 4 x 4 x 4 cells along each axis of a grid of `dims` cells. */
export const blocksOf = (dims: readonly number[]): [number, number, number] => [Math.ceil(dims[0] / 4), Math.ceil(dims[1] / 4), Math.ceil(dims[2] / 4)];
export const blockCount = (dims: readonly number[]): number => {
  const b = blocksOf(dims);
  return b[0] * b[1] * b[2];
};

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

/**
 * The grid for a spec and the particles' bounds. The default is the sparse grid's virtual box: up to 1024 cells along an axis and
 * 8M blocks of 4 x 4 x 4 (only the blocks with material cost anything). `dense` is the old dense grid: axes capped at 128, total cells
 * at 2.2M. Either way the cell grows to fit.
 */
export function resolveGrid(spec: MpmSpec, b: Bounds, opts: { dense?: boolean } = {}): MpmGrid {
  const dense = opts.dense === true;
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
  let dx = spec.spacing > 0 ? spec.spacing * Math.max(1, spec.cellScale) : longest / target;
  for (let k = 0; k < 3; k++) dx = Math.max(dx, size[k] / ((dense ? MAX_GRID_AXIS : MAX_VIRTUAL_AXIS) - 5));
  const dimsOf = (d: number) => size.map((s) => Math.ceil(s / d) + 5) as [number, number, number];
  let dims = dimsOf(dx);
  const tooBig = (d: [number, number, number]) => (dense ? d[0] * d[1] * d[2] > MAX_GRID_CELLS : blockCount(d) > MAX_BLOCK_TABLE);
  while (tooBig(dims)) {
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

/**
 * The volume one particle covers, in units of the (dx/2)^3 the shader assumes for every particle. 1 when the particles sit at dx / 2.
 * A grid forced coarser by the caps (more than 8 particles a cell) gives a value below 1: every mass and stress is scaled by it, so a
 * material feels the same on any grid.
 */
export function volumeScale(spec: MpmSpec, grid: MpmGrid): number {
  if (!(spec.spacing > 0)) return 1;
  const r = (2 * spec.spacing) / grid.dx;
  return Math.max(0.002, Math.min(64, r * r * r));
}

/**
 * How far apart particles are: the middle value of each sampled particle's distance to its nearest neighbour (found with a hash grid).
 * Works for a filled block, a shell, a line or a jittered lattice; a few stray points do not skew it. Falls back to the cube root of
 * bounds volume per particle for a single particle or points on top of each other.
 */
export function estimateSpacing(P: Float32Array, count: number, samples = 1500): number {
  if (count < 2) return 0.05;
  const b = particleBounds(P, count);
  const ext = [0, 1, 2].map((k) => b.max[k] - b.min[k]);
  const longest = Math.max(ext[0], ext[1], ext[2], 1e-6);
  // average spacing if the bounding box were full: a ceiling for flat or thin clouds
  const vol = Math.max(ext[0], longest * 0.01) * Math.max(ext[1], longest * 0.01) * Math.max(ext[2], longest * 0.01);
  const ceiling = Math.cbrt(vol / count);
  const h = Math.max(ceiling * 0.75, longest / 400, 1e-6);
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const cell = new Map<string, number[]>();
  const at = (i: number): [number, number, number] => [Math.floor((P[i * 3] - b.min[0]) / h), Math.floor((P[i * 3 + 1] - b.min[1]) / h), Math.floor((P[i * 3 + 2] - b.min[2]) / h)];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at(i);
    const k = key(x, y, z);
    const l = cell.get(k);
    if (l) l.push(i);
    else cell.set(k, [i]);
  }
  const step = Math.max(1, Math.floor(count / samples));
  const found: number[] = [];
  for (let i = 0; i < count; i += step) {
    const [cx, cy, cz] = at(i);
    let best = Infinity;
    for (let r = 1; r <= 4 && best === Infinity; r++)
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++)
          for (let z = cz - r; z <= cz + r; z++) {
            const l = cell.get(key(x, y, z));
            if (!l) continue;
            for (const j of l) {
              if (j === i) continue;
              const d = Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
              if (d > 1e-9 && d < best) best = d;
            }
          }
    if (best < Infinity) found.push(best);
  }
  if (found.length === 0) return Math.max(ceiling, 1e-4);
  found.sort((a, c) => a - c);
  const med = found[Math.floor(found.length / 2)];
  return Math.max(1e-5, Math.min(med, Math.max(ceiling, med * 0.01) * 3));
}

export interface MpmTiming {
  dt: number;
  substepsPerFrame: number;
  /** Wave speed scale actually used: below 1 when the 64-substep cap forced the materials softer than asked. */
  speedScale: number;
  softened: boolean;
}

/**
 * Which materials are present and their strongest `a`: (type -> max a, -1 = absent). With `matTo`, what a particle can turn into counts
 * too (at its default sliders), so the time step is small enough for it.
 */
export function materialsPresent(mat: Float32Array, count: number, matTo?: Float32Array): number[] {
  const out = new Array<number>(MAT_COUNT).fill(-1);
  for (let i = 0; i < count; i++) {
    const t = Math.max(0, Math.min(MAT_COUNT - 1, Math.round(mat[i * 4])));
    const a = Math.max(0, Math.min(1, mat[i * 4 + 1]));
    if (a > out[t]) out[t] = a;
    const to = matTo ? Math.round(matTo[i * 4]) : -1;
    if (to >= 0 && to < MAT_COUNT) out[to] = Math.max(out[to], MAT_DEFAULT_AB[to][0]);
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
