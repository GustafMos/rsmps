/** Shared shapes of the physics node: what the user describes, and the small interface any engine behind it implements. */
import type { Vec3 } from './rotation';
import type { WaterSpec } from './buoyancy';
import type { BlastValue } from '../../types';

export type BodyShape = 'sphere' | 'box' | 'capsule' | 'cylinder';
export type BodyKind = 'dynamic' | 'fixed' | 'kinematic';

/**
 * One body as the user describes it. Sizes are in scene units and match what the 3D nodes draw:
 *   sphere: radius        = [r]          (SDF Shape: Radius)
 *   box: full sizes       = [w, h, d]    (SDF Shape: Width, Height, Depth)
 *   capsule, cylinder     = [r, h]       (SDF Shape: Radius and Height; the capsule's height is the straight part, the round caps come on top)
 */
export interface BodySpec {
  shape: BodyShape;
  size: [number, number, number];
  pos: Vec3;
  /** Degrees, the 3D nodes' convention (Rz * Ry * Rx). */
  rot: Vec3;
  vel: Vec3;
  /** Degrees per second about the scene's x, y, z. */
  spin: Vec3;
  mass: number;
  bounce: number;
  friction: number;
  kind: BodyKind;
  /** In water: heavier than the water, so it sinks (default: it floats). */
  sinks?: boolean;
}

export interface WorldSpec {
  /** Scene units per second squared. */
  gravity: Vec3;
  floor: boolean;
  floorHeight: number;
  floorBounce: number;
  floorFriction: number;
  walls: boolean;
  /** Full width (x) and depth (z) of the walled box, centred on the origin. */
  roomWidth: number;
  roomDepth: number;
  /** Slows moving and spinning bodies (air, rolling resistance). 0 = none. */
  damping: number;
  /** Simulated time per project time. */
  timeScale: number;
  substeps: number;
  fps: number;
  /** The Water wired into the node, if any (part of the run's signature). */
  water?: WaterSpec;
  /** The explosion wired into the node, if any (part of the run's signature; not a per-frame wire). */
  blast?: BlastValue;
  /** First simulated frame, in project frames: the run's frame k is project frame startFrame + k. Set only together with `blast`. */
  startFrame?: number;
}

/** Per-frame values that can change while the sim runs. They are recorded as the sim advances. */
export interface FrameInputs {
  /** Gravity direction override (any length; null = the world's own). */
  gravityDir: Vec3 | null;
  push: Vec3 | null;
  /** Impulse is applied on the frame this rises above 0. */
  pushNow: number;
  /** Per body (index 0..): where a kinematic body is moved to / how it is turned (degrees). null = not wired. */
  move: (Vec3 | null)[];
  turn: (Vec3 | null)[];
}

/** What a stepped world reports for one body. */
export interface BodyState {
  pos: Vec3;
  quat: [number, number, number, number];
  asleep: boolean;
  /** Share of the body under water (0 without water) and the speed it first touched the surface with (null = not yet). */
  wet?: number;
  entry?: { speed: number; at: [number, number] } | null;
}

/** One body's push: velocity change applied at once (`all` = every falling body, else the 0-based index). */
export interface PushCmd {
  dv: Vec3;
  body: number | 'all';
}

/** The engine behind the node. Rapier today; anything with these methods can replace it. */
export interface PhysWorld {
  /** Advance by one project frame (several fixed substeps). */
  /** `kicks` (per body, 0-based): a velocity change given to that body at once (an explosion); null = none. */
  step(inputs: FrameInputs, push: PushCmd | null, kicks?: (Vec3 | null)[]): void;
  read(): BodyState[];
  /** The hardest sudden speed change of any body during the last step, with gravity taken out: how hard something hit. */
  lastImpact(): number;
  free(): void;
}

export interface PhysBackend {
  name: string;
  create(bodies: BodySpec[], world: WorldSpec): PhysWorld;
}

export const MAX_BODIES = 16;
