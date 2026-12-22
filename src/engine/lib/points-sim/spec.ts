/**
 * Simulate Points: the settings of one simulation and the clock maths. Pure numbers, no graphics card here.
 *
 * Time: the simulation runs in fixed steps of `1 / (fps * substeps)` seconds, so frame k is always the state after the same number
 * of steps whether it was reached by playing, scrubbing or exporting. Frame 0 is the state after `warmSteps` steps (a fountain that has
 * already been running); frame k = `warmSteps + k * substeps` steps.
 */

export interface PointsSimSpec {
  /** 'rate' = born steadily, 'start' = all born at the start. */
  born: 'rate' | 'start';
  /** Points born per second (born = 'rate'). */
  rate: number;
  /** Points born at the start (born = 'start'). */
  amount: number;
  /** Slots: the most points that can be alive at once. */
  maxPoints: number;
  life: number;
  lifeSpread: number;
  speed: number;
  randomSpeed: number;
  /** Take colour and size from the emitter points when they have them. */
  inherit: boolean;
  color: [number, number, number, number];
  size: number;
  fadeOut: boolean;
  gravity: number;
  drag: number;
  wind: [number, number, number];
  swirl: number;
  swirlSize: number;
  swirlChange: number;
  vortex: number;
  vortexAt: [number, number];
  attract: number;
  attractAt: [number, number, number];
  floorOn: boolean;
  floorY: number;
  bounce: number;
  friction: number;
  /** Where the built-in fountain stands (used when nothing is wired): centre x z and radius. */
  fountain: [number, number, number];
  substeps: number;
  seed: number;
  /** A picture is wired into Bump into picture: its shape is a wall in the z = 0 plane. */
  collide: boolean;
  /** 0 = points slide off, 1 = they stick. */
  grip: number;
  /** How far from the edge points rest (scene units). */
  thickness: number;
  /** Points that leave the picture's frame (sides, bottom) disappear. */
  leave: boolean;
  /** Already running when the project starts. */
  flowing: boolean;
  /** A picture is wired into Slow down on picture: points are held back where it is bright. */
  slow: boolean;
  /** 0..1: how hard a bright part holds points. */
  slowHold: number;
  /** A shape is wired into Pull into shape. (How strongly is NOT here: it can be animated, see PointsSimRun.setPull.) */
  shape: boolean;
  /** 0..1: how stiff and quick the pull into the shape is. */
  shapeSnap: number;
  fps: number;
}

export const MAX_POINTS_LIMIT = 4_000_000;

export const stepDt = (s: PointsSimSpec): number => 1 / (s.fps * Math.max(1, s.substeps));

/** Steps done before frame 0. */
export function warmSteps(s: PointsSimSpec): number {
  if (s.born !== 'rate' || !s.flowing) return 0;
  return Math.round(s.life * (1 + s.lifeSpread) * s.fps * s.substeps);
}

/** Steps done when frame `frame` is showing. */
export const stepsAtFrame = (s: PointsSimSpec, frame: number): number => warmSteps(s) + Math.max(0, Math.floor(frame)) * Math.max(1, s.substeps);

/** Born indices in [a, b) during step `i` (rate mode): a point k is born at k / rate seconds. */
export function birthWindow(s: PointsSimSpec, i: number): [number, number] {
  const dt = stepDt(s);
  const lim = 4_294_967_000;
  return [Math.min(lim, Math.ceil(s.rate * i * dt)), Math.min(lim, Math.ceil(s.rate * (i + 1) * dt))];
}

/** The frame the clock asks for: with Loop on the simulation starts again every loop. */
export function simFrame(time: { frame: number; duration: number; loopSeconds?: number; fps: number; loop: boolean }): number {
  const total = Math.max(1, Math.round((time.loopSeconds ?? time.duration) * time.fps));
  return time.loop ? ((time.frame % total) + total) % total : Math.max(0, time.frame);
}

/** Roughly how many points are alive in steady flow (for the node's summary line). */
export function expectedAlive(s: PointsSimSpec): number {
  if (s.born === 'start') return Math.min(s.maxPoints, Math.round(s.amount));
  return Math.min(s.maxPoints, Math.round(s.rate * s.life));
}

export const specSignature = (s: PointsSimSpec): string => JSON.stringify(s);

export interface EmitterData {
  count: number;
  /** xyz + size per point (size 0 when missing). */
  pos: Float32Array;
  /** Normal xyz (+0). */
  nrm: Float32Array;
  /** Straight rgba. */
  col: Float32Array;
  hasN: boolean;
  hasCd: boolean;
  hasSize: boolean;
}

/** Most emitter points kept (more are thinned evenly). */
export const MAX_EMITTER = 1 << 20;

/** The shape points are pulled into: rgba32float texels (xyz + 1), `width` per row, padded to whole rows. */
export interface ShapeData {
  count: number;
  width: number;
  rows: number;
  texels: Float32Array;
}

/** Shape texels from emitter-style data (positions xyz + size), at most one texture of 2048 wide. */
export function shapeFrom(e: EmitterData | null): ShapeData | null {
  if (!e || e.count <= 0) return null;
  const width = Math.min(2048, e.count);
  const rows = Math.ceil(e.count / width);
  const texels = new Float32Array(width * rows * 4);
  for (let i = 0; i < e.count; i++) {
    texels[i * 4] = e.pos[i * 4];
    texels[i * 4 + 1] = e.pos[i * 4 + 1];
    texels[i * 4 + 2] = e.pos[i * 4 + 2];
    texels[i * 4 + 3] = 1;
  }
  return { count: e.count, width, rows, texels };
}

/** What a followed shape starts as, before its first points arrive: no pull. */
export const NO_SHAPE: ShapeData = { count: 0, width: 1, rows: 1, texels: new Float32Array(4) };

/** Spring stiffness (per second) for a Snap setting: 1 = quick, firm settle; 0 = lazy. Critically damped, so no wobble. */
export const shapeOmega = (snap: number): number => 6 + 18 * Math.max(0, Math.min(1, snap));
