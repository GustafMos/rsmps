/**
 * Water for the Physics node: how much of a body is under the surface, and the pushes that follow (pure maths, no engine).
 * Every body floats by default (about 62 % of it under water when it settles); a body marked `sinks` is heavier than water.
 * The numbers are chosen to LOOK right (a ball dropped in sinks a little, pops up, bobs twice and floats, rocking with the waves),
 * not to be an exact fluid simulation: the push depends on the submerged share of the body's SIZE, never on its mass.
 */
import { waterHeight, waterNormal, type WaveParams } from '../water';
import { matrixFromQuat, type Quat, type Vec3 } from './rotation';
import type { BodySpec } from './types';

/** The water as the sim needs it (it is part of the run's signature). */
export interface WaterSpec {
  level: number;
  waves: WaveParams;
  depth: number;
  /** false: a square pool of half-width `half` around `center` (x, z). */
  endless: boolean;
  half: number;
  center: [number, number];
  /** Project frames in one loop, and the frame the sim starts at: the waves move with the project clock. */
  loopFrames: number;
  startFrame: number;
}

/** Upward acceleration at full submersion, as a multiple of gravity (1 / 1.6 = 62 % under water at rest). */
const LIFT_FLOAT = 1.6;
const LIFT_SINK = 0.55;
/** Slowing of linear / angular speed per second at full submersion. */
const DRAG_LIN = 2.6;
const DRAG_ANG = 3;
/** How firmly the body turns to follow the wave slope (radians per second squared per unit of tilt). */
const ROCK = 14;

export const waterPhase = (w: WaterSpec, frame: number): number => (w.startFrame + frame) / Math.max(1, w.loopFrames);

/** How far the body reaches up and down from its centre (world y), given its rotation matrix (row-major). */
export function halfExtentY(shape: BodySpec['shape'], size: BodySpec['size'], m: number[]): number {
  const [a, h, c] = size;
  switch (shape) {
    case 'box':
      return (Math.abs(m[3]) * a + Math.abs(m[4]) * h + Math.abs(m[5]) * c) / 2;
    case 'capsule':
      return (h / 2) * Math.abs(m[4]) + a;
    case 'cylinder':
      return (h / 2) * Math.abs(m[4]) + a * Math.sqrt(Math.max(0, 1 - m[4] * m[4]));
    default:
      return a;
  }
}

export interface Dip {
  /** 0..1 share of the body under water. */
  frac: number;
  /** Surface height at the body (scene y). */
  surface: number;
  /** Surface normal. */
  normal: Vec3;
  /** Half the body's height along y. */
  ext: number;
}

/** Is (x, z) over the water (always, in an endless sea; inside the square of a pool)? */
export const overWater = (w: WaterSpec, x: number, z: number): boolean => w.endless || (Math.abs(x - w.center[0]) <= w.half && Math.abs(z - w.center[1]) <= w.half);

/** The submerged share of a body at `pos` with rotation `q`, at loop phase `phase`. */
export function dip(spec: BodySpec, pos: Vec3, q: Quat, w: WaterSpec, phase: number): Dip {
  const m = matrixFromQuat(q);
  const ext = Math.max(1e-4, halfExtentY(spec.shape, spec.size, m));
  const wet = overWater(w, pos[0], pos[2]);
  const surface = w.level + waterHeight(pos[0], pos[2], phase, w.waves);
  const normal = waterNormal(pos[0], pos[2], phase, w.waves);
  if (!wet) return { frac: 0, surface, normal, ext };
  const t = Math.min(1, Math.max(0, (surface - (pos[1] - ext)) / (2 * ext)));
  // a ball's submerged volume follows the spherical cap (a smoothstep of the depth); other shapes are close to linear
  return { frac: spec.shape === 'sphere' ? t * t * (3 - 2 * t) : t, surface, normal, ext };
}

/** The result of one step of water on one body: new velocities (linear, angular in rad/s). */
export function waterPush(spec: BodySpec, d: Dip, q: Quat, v: Vec3, av: Vec3, grav: Vec3, dt: number): { v: Vec3; av: Vec3 } {
  if (d.frac <= 0) return { v, av };
  const lift = spec.sinks ? LIFT_SINK : LIFT_FLOAT;
  const out: Vec3 = [v[0] - grav[0] * lift * d.frac * dt, v[1] - grav[1] * lift * d.frac * dt, v[2] - grav[2] * lift * d.frac * dt];
  const keep = Math.exp(-DRAG_LIN * Math.min(1, d.frac * 1.4) * dt);
  out[0] *= keep;
  out[1] *= keep;
  out[2] *= keep;
  // turn the body's closest axis toward the wave normal (a box settles on a face, rocking with the slope)
  const m = matrixFromQuat(q);
  const n = d.normal;
  let up: Vec3 = [m[1], m[4], m[7]];
  let bestDot = -2;
  for (const col of [0, 1, 2]) {
    for (const sg of [1, -1]) {
      const cand: Vec3 = [sg * m[col], sg * m[3 + col], sg * m[6 + col]];
      const dd = cand[0] * n[0] + cand[1] * n[1] + cand[2] * n[2];
      if (dd > bestDot) {
        bestDot = dd;
        up = cand;
      }
    }
  }
  // rotation axis = up x normal; its length = sin(tilt)
  const ax: Vec3 = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  const k = ROCK * d.frac * dt * (spec.sinks ? 0.3 : 1);
  const damp = Math.exp(-DRAG_ANG * Math.min(1, d.frac * 1.4) * dt);
  const nav: Vec3 = [(av[0] + ax[0] * k) * damp, (av[1] + ax[1] * k) * damp, (av[2] + ax[2] * k) * damp];
  return { v: out, av: nav };
}
