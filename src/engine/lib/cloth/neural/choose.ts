/**
 * The one helper the three cloth nodes (Flag, Cloth, Cape) use to pick the solver. Given the settings they built for the Fast cloth, it
 * asks the weights service (weights-bridge.ts) and returns either the same settings switched to Detailed with a stepper factory, or the
 * Fast settings untouched plus the reason. The choice is part of the settings, so hence of the run signature: "weights arrived" is just
 * a new run. Nothing here downloads anything.
 */
import { QUALITY, type Quality } from '../presets';
import type { ClothStepper } from '../stepper';
import type { ClothSettings } from '../types';
import { NEURAL_MODEL_SUFFIX, neuralSubsteps } from './model';
import type { Gpu } from '../../../gpu/gpu';
import { NeuralClothGpu } from './gpu';
import { getNedoWeightsService, NEDO_MODEL } from './weights-bridge';

export type NeuralState =
  /** Fast cloth was asked for (the node does not call `neuralSetup`) or is shown: no note. */
  | 'fast'
  /** Detailed cloth runs. */
  | 'detailed'
  /** Weights are not on this device yet: the node offers the download. */
  | 'needs-download'
  /** No weights service here (the command line without a model file): the node says so. */
  | 'no-service'
  /** This device cannot run it (no graphics device to run the solver on). */
  | 'no-gpu';

export interface NeuralChoice {
  settings: ClothSettings;
  /** Present only when `state` is 'detailed'; pass it as `ClothRunSetup.stepper`. */
  stepper?: () => ClothStepper;
  state: NeuralState;
}

/** Network iterations per small step for a Quality (B2: 3 / 5 / 8; with the small steps of `neuralSubsteps` that is 9 / 25 / 80 network runs a frame at 30 fps). */
export const NEURAL_ITERATIONS: Record<Quality, number> = { phone: 3, normal: 5, high: 8 };

/** The Detailed settings for these Fast settings: solver, model and budget go into the signature. */
export function neuralSettings(settings: ClothSettings, quality: Quality): ClothSettings {
  return {
    ...settings,
    solver: 'neural',
    neural: { model: NEDO_MODEL.id + NEURAL_MODEL_SUFFIX, iterations: NEURAL_ITERATIONS[quality] ?? NEURAL_ITERATIONS.normal, substeps: neuralSubsteps(settings.fps, quality).substeps },
  };
}

/** What the node needs from its render context: only whether there is a graphics device. */
export interface NeuralCtx {
  readonly gpu?: unknown;
}

/**
 * Pick the solver. `ctx.gpu` missing means no graphics device: Fast cloth, 'no-gpu'. With a device the stepper is `NeuralClothGpu` (its
 * buffers and kernels are made on the first `reset`, so the factory is cheap); `NeuralClothCpu` stays the reference for tests and tools.
 */
export async function neuralSetup(ctx: NeuralCtx, settings: ClothSettings, quality: Quality = 'normal'): Promise<NeuralChoice> {
  const service = getNedoWeightsService();
  if (!service) return { settings, state: 'no-service' };
  if (!ctx.gpu) return { settings, state: 'no-gpu' };
  if (!(await service.ready())) return { settings, state: 'needs-download' };
  let weights: Float32Array;
  try {
    weights = await service.load();
  } catch {
    return { settings, state: 'needs-download' };
  }
  const chosen = neuralSettings(settings, QUALITY[quality] ? quality : 'normal');
  const iterations = chosen.neural!.iterations;
  return { settings: chosen, stepper: () => new NeuralClothGpu(ctx.gpu as Gpu, chosen, weights, { iterations }), state: 'detailed' };
}
