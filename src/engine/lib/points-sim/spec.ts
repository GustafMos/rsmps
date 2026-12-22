/**
 * Simulate Points: the settings of one simulation and the clock maths. Pure numbers, no graphics card here.
 *
 * Time: the simulation runs in fixed steps of `1 / (fps * substeps)` seconds, so frame k is always the state after the same number
 * of steps whether it was reached by playing, scrubbing or exporting. Frame 0 is the state after `warmSteps` steps (a fountain that has
 * already been running); frame k = `warmSteps + k * substeps` steps.
 *
 * Loop (Loop on and Loop seam = Blend):
 *  - A fountain that keeps flowing is made exactly PERIODIC (`loopSteps`): births, their random numbers and the changing swirls are all
 *    counted by the step's position in the loop, so the state after one more loop is the state of frame 0 again and there is no seam at all.
 *  - Everything else (born all at the start, not flowing, or a shape to be pulled into) is dissolved at the output only: near the end of the
 *    loop every point shrinks away at its own moment and comes back as it is in frame 0 (lib/points-sim/blend.ts). The state is untouched.
 */
import { seamAt, seamFrames } from '../loop-seam';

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
  /**
   * Steps in one loop when the fountain is periodic (see above). Left out otherwise, so specs (and the signatures of stored caches) of
   * projects from before are unchanged.
   */
  loopSteps?: number;
}

export const MAX_POINTS_LIMIT = 4_000_000;

export const stepDt = (s: PointsSimSpec): number => 1 / (s.fps * Math.max(1, s.substeps));

/** Steps done before frame 0. */
export function warmSteps(s: PointsSimSpec): number {
  if (s.born !== 'rate' || !s.flowing) return 0;
  const longest = s.life * (1 + s.lifeSpread) * s.fps * s.substeps;
  // periodic: every point alive at frame 0 must have been born during the warm-up, or frame 0 would not equal the frame after a loop
  return s.loopSteps ? Math.ceil(longest) + 2 : Math.round(longest);
}

/** Steps done when frame `frame` is showing. */
export const stepsAtFrame = (s: PointsSimSpec, frame: number): number => warmSteps(s) + Math.max(0, Math.floor(frame)) * Math.max(1, s.substeps);

/** Born indices in [a, b) during step `i` (rate mode): a point k is born at k / rate seconds. */
export function birthWindow(s: PointsSimSpec, i: number): [number, number] {
  const dt = stepDt(s);
  const lim = 4_294_967_000;
  return [Math.min(lim, Math.ceil(s.rate * i * dt)), Math.min(lim, Math.ceil(s.rate * (i + 1) * dt))];
}

/** Periodic fountain: points born in one loop (at least 1; the effective rate is this divided by the loop's length). */
export const loopBirths = (s: PointsSimSpec): number => Math.max(1, Math.round((s.rate * (s.loopSteps! / Math.max(1, s.substeps))) / s.fps));

/**
 * Periodic fountain: everything step `i` (counted from the empty state) needs. `j` = its position in the loop (frame 0 is j = 0; the warm-up
 * is the end of the previous loops). `[a, b)` = the points born in it, numbered within the loop, so they get the same random numbers each
 * loop. Slots: a point can be alive for `gens` loops at once. When `gens` x the points of a loop fit, point k owns `gens` slots side by side
 * (`per` = gens, `phase` = the one of this loop): the drawing order is then the same on both sides of the seam, and with `gens` = 1 the state
 * one loop on is slot for slot the state of frame 0. Otherwise (`per` = 0) the usual ring is used, `base` = the slot offset of this loop
 * (the count keeps rising, so a newer point never takes a younger one's slot). `swirlX`, `swirlY` = where the changing swirls are: they go
 * once round a circle per loop, as fast as they drift without a loop (Swirl changes).
 */
export function loopStep(s: PointsSimSpec, i: number): { j: number; a: number; b: number; per: number; phase: number; base: number; swirlX: number; swirlY: number } {
  const L = s.loopSteps!;
  const K = loopBirths(s);
  const M = slotCount(s.maxPoints);
  const n = i - warmSteps(s);
  const j = ((n % L) + L) % L;
  const loop = Math.floor(n / L) + Math.ceil(warmSteps(s) / L);
  const gens = Math.max(1, Math.ceil((s.life * (1 + s.lifeSpread) * s.fps * Math.max(1, s.substeps) + 1) / L));
  const per = gens * K <= M ? gens : 0;
  const r = (s.swirlChange * L * stepDt(s)) / (2 * Math.PI);
  const turn = (2 * Math.PI * j) / L;
  return {
    j,
    a: Math.ceil((K * j) / L),
    b: Math.ceil((K * (j + 1)) / L),
    per,
    phase: per ? loop % per : 0,
    base: per ? 0 : (loop * K) % M,
    swirlX: Math.sqrt(1.36) * r * (1 - Math.cos(turn)),
    swirlY: -r * Math.sin(turn),
  };
}

/** Slots rounded up to whole rows of the output textures (the solver's `slotLayout(...).cap`). */
export const slotCount = (maxPoints: number): number => {
  const width = Math.max(1, Math.min(2048, Math.floor(maxPoints)));
  return width * Math.max(1, Math.ceil(maxPoints / width));
};

/**
 * Where in the dissolve over the loop seam loop frame `frame` is (0 = not in it). A burst whose last point has died by the last frame of
 * the loop is left alone: the loop ends empty on its own and the next burst simply begins.
 */
export function dissolveAt(s: PointsSimSpec, loopFrames: number, frame: number): number {
  if (loopFrames <= 0) return 0;
  const X = seamFrames(s.fps, loopFrames);
  if (s.born === 'start' && s.life * (1 + s.lifeSpread) <= (loopFrames - 1) / s.fps) return 0;
  return seamAt(loopFrames, frame, X);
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
