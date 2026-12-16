/**
 * Shared shapes of the cloth solver (pure TypeScript, no GPU). Used by the Flag node and, later, the Cape and Cloth drape nodes.
 * Units are metres, seconds and kilograms; y is up (the 3D nodes' convention).
 */
export type V3 = readonly [number, number, number];

/** A sphere the cloth cannot enter. */
export interface SphereCollider {
  kind: 'sphere';
  center: V3;
  radius: number;
}
/** A capsule (a segment `a` to `b` swollen by `radius`): arms, legs, a pole, a torso. */
export interface CapsuleCollider {
  kind: 'capsule';
  a: V3;
  b: V3;
  radius: number;
}
/** An oriented box. `rot` is a unit quaternion [x, y, z, w] turning the box's own axes into the world. */
export interface BoxCollider {
  kind: 'box';
  center: V3;
  half: V3;
  rot?: readonly [number, number, number, number];
}
/** A flat floor (or wall): cloth stays on the side the normal points to. `offset` = normal . point on the plane. */
export interface PlaneCollider {
  kind: 'plane';
  normal: V3;
  offset: number;
}
export type ClothCollider = SphereCollider | CapsuleCollider | BoxCollider | PlaneCollider;

/** Moving air. `velocity` is the steady wind (m/s, the direction it blows to); gusts and turbulence are 0..1 shares of its speed. */
export interface ClothWind {
  velocity: V3;
  /** How much the wind speed swells and drops over time (0 = steady). */
  gust: number;
  /** How much the wind differs from place to place and moment to moment (0 = smooth), the thing that makes a flag ripple. */
  turbulence: number;
}

export interface ClothSettings {
  /** Particles across (u) and down (v); each at least 2. */
  nx: number;
  ny: number;
  /** Size of the cloth when flat, in metres. Rest lengths come from this, not from the start pose. */
  width: number;
  height: number;
  /** Project frames per second, and how many small steps one frame is cut into. */
  fps: number;
  substeps: number;
  /** Weight of the cloth, kg per square metre (silk ~0.08, cotton ~0.2, canvas ~0.4). */
  density: number;
  /**
   * Stiffness 0..1 of the three kinds of link, per small step (1 = does not stretch at all, small = soft).
   * stretch: along rows and columns; shear: across the diagonals; bend: how much it resists folding (links skipping one particle).
   * Each is an XPBD distance constraint whose compliance is set relative to the pair's inverse mass (a = (1 - s) / s * (w1 + w2)),
   * so the look is the same at any resolution.
   */
  stretch: number;
  shear: number;
  bend: number;
  /** Share of the speed lost per second (0 = none). */
  damping: number;
  /** Air: pressure on the cloth face, and a little lift (0 = the wind does nothing). */
  airDrag: number;
  airLift: number;
  gravity: V3;
  /** Distance the cloth keeps from every collider (its thickness), metres. */
  thickness: number;
  /** 0 = slippery, 1 = grips. */
  friction: number;
  /** Seed of the gusts and turbulence (no Math.random anywhere). */
  seed: number;
  /** Particles that follow a target each frame (the order of `ClothFrame.pins`). */
  pins: readonly number[];
  /**
   * Which solver advances the cloth: 'xpbd' (Fast, the default; absent means the same) or 'neural' (Detailed, lib/cloth/neural). Part of the
   * run signature, so changing it starts a new run from frame 0. Absent on Fast cloth so its signature stays what it always was.
   */
  solver?: 'xpbd' | 'neural';
  /** Detailed solver only: the checkpoint id (`NEDO_MODEL.id`), network iterations per small step, small steps per frame. */
  neural?: { model: string; iterations: number; substeps: number };
}

/** What changes from frame to frame. Everything is interpolated across the small steps of the frame (from the previous frame's values). */
export interface ClothFrame {
  /** x, y, z of every pinned particle (same order as `ClothSettings.pins`). null/absent = they stay where they were. */
  pins?: ArrayLike<number> | null;
  wind?: ClothWind | null;
  /** The list must keep the same kinds in the same order from frame to frame to be interpolated; otherwise the new list is used as it is. */
  colliders?: readonly ClothCollider[] | null;
}

export const MAX_COLLIDERS = 24;
