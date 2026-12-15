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
  reset(positions: ArrayLike<number>, pins?: ArrayLike<number> | null): void | Promise<void>;
  /** Advance one project frame. */
  step(frame: ClothFrame): void | Promise<void>;
  dispose?(): void;
}

/** Compile-time proof that the Fast cloth already is a stepper (so the run can take either). */
export type FastClothIsAStepper = Cloth extends ClothStepper ? true : never;
