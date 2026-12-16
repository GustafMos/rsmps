/**
 * The seam between a cloth run and whatever advances the cloth: the Fast cloth (`Cloth`, XPBD, synchronous) and the Detailed
 * (neural) cloth (`NeuralClothCpu`, later `NeuralClothGpu`, which may be asynchronous). Section 4 of the design (docs: nedo-cloth).
 */
import type { Cloth } from './solver';
import type { ClothFrame } from './types';

export interface ClothStepper {
  readonly count: number;
  /** 3 numbers per particle, valid after `reset` / `step` resolve. */
  readonly pos: ArrayLike<number>;
  /** `velocities` (m/s, 3 per particle) are for a cloth that starts moving: the neural cloth taking over from the XPBD run-up. Default: at rest. */
  reset(positions: ArrayLike<number>, pins?: ArrayLike<number> | null, velocities?: ArrayLike<number> | null): void | Promise<void>;
  /** Advance one project frame. */
  step(frame: ClothFrame): void | Promise<void>;
  /**
   * Optional: do the slow first-time work (buffers, kernel compile) so `reset` is quick. The run races it against a preview budget and
   * carries on in the next call, so the first evaluation never blocks for long.
   */
  getReady?(): Promise<void>;
  /**
   * Optional: advance one project frame in pieces. Makes at least one piece, then stops once `over()` is true; resolves to whether the
   * frame is complete (the next call continues it, ignoring its `frame`). Without it a frame is one `step` and cannot be interrupted.
   */
  stepSome?(frame: ClothFrame, over: () => boolean): Promise<boolean>;
  /**
   * Optional: everything this stepper carries from one frame to the next, between frames (not part way through one). `restore` on a stepper
   * made the same way (and `reset`) puts it back, and the next frames are then bit for bit what an uninterrupted run gives. Used by the
   * "Cache simulation" job of Neural cloth to go on after an interruption.
   */
  snapshot?(): Uint8Array | Promise<Uint8Array>;
  restore?(data: Uint8Array): void | Promise<void>;
  dispose?(): void;
}

/** Compile-time proof that the Fast cloth already is a stepper (so the run can take either). */
export type FastClothIsAStepper = Cloth extends ClothStepper ? true : never;
