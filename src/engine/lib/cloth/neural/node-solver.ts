/**
 * What Flag, Cape and Cloth share about the Solver setting: the setting itself, the Cache simulation job's pieces and the plain-words line
 * on the node's face ("XPBD shown · press Cache simulation (about 2 min)"). The wiring rule holds: the solver is a setting of the node and
 * changes only that node's cloth. Nothing here downloads anything (the Download button in the inspector does) and NOTHING HERE STEPS Neural
 * cloth: the job (cloth-cache.ts) does, in the background; `render` only plays what it stored and shows XPBD until then.
 */
import type { ParamDef, ProcessCtx, ProcessView } from '../../../types';
import type { ClothStepper } from '../stepper';
import type { ClothFrame } from '../types';
import type { ClothSettings } from '../types';
import type { Quality } from '../presets';
import { clothSignature } from '../run';
import { cachedClothFrame, neuralStepper, neuralTimeWords, NEURAL_UNSTABLE_NOTE, runClothCache, type ClothJobCtx } from './cloth-cache';
import { neuralSettings } from './choose';
import { neuralClothEnabled, NEURAL_CLOTH_ENABLED } from './flag';
import { getNedoWeightsService } from './weights-bridge';

export const SOLVER_PARAM = {
  type: 'enum',
  default: 'xpbd',
  advanced: true,
  // Hidden while Neural cloth is switched off (flag.ts); the key stays so old projects load.
  visibleIf: () => neuralClothEnabled(),
  label: 'Solver',
  hint: 'XPBD is the normal cloth: fast, and it moves as soon as you press play. Neural makes finer, more natural folds but is much slower: press Cache simulation and it works the cloth out in the background, then plays it. Until then the XPBD cloth shows. It needs a small download (0.5 MB, once). Neural cloth can still pass through itself for now.',
  aka: ['fast', 'detailed', 'neural cloth', 'finer folds', 'wrinkles', 'self collision'],
  options: [
    { value: 'xpbd', label: 'XPBD' },
    { value: 'neural', label: 'Neural' },
  ],
} as const satisfies ParamDef;

/** Words for the node's keywords, so search for "neural cloth", "detailed cloth" or "finer folds" finds the node. */
export const SOLVER_KEYWORDS: string[] = NEURAL_CLOTH_ENABLED ? ['neural cloth', 'detailed cloth', 'finer folds', 'wrinkles', 'self collision'] : [];

/** The sentence added to step 4 of each node's guide. */
export const SOLVER_GUIDE = !NEURAL_CLOTH_ENABLED ? '' : 'For finer folds tick Advanced settings and set Solver to Neural: press Download once, then press Cache simulation and keep working while it counts the frames.';

export const SOLVER_LIVE_WARNING = 'Neural cloth is worked out ahead of time and will not keep up live. Pick XPBD.';

/** What a node says when the Neural solver was asked for but XPBD is what shows (design section 7). */
export const SOLVER_NOTES = {
  'needs-download': 'XPBD cloth · Neural needs a 0.5 MB download',
  'no-service': 'Neural cloth needs its model file. Showing XPBD cloth.',
  'no-gpu': 'This device cannot run Neural cloth. Showing XPBD cloth.',
  unstable: NEURAL_UNSTABLE_NOTE,
} as const;

/** Frames of run-up before frame 0 at most, for Neural cloth (every frame of it costs far more than XPBD's). */
export const NEURAL_WARMUP = 6;

/** The part of the render context this file uses. */
interface SolverCtx {
  readonly gpu?: unknown;
  readonly quality: 'preview' | 'final';
  readonly process?: ProcessView;
  provisional(note: string): void;
  note(text: string): void;
}

export const wantsNeural = (solver: unknown): boolean => neuralClothEnabled() && solver === 'neural';

/** `ProcessDef.applies` of the three nodes: the job is needed only while Solver is Neural. */
export const neuralApplies = (params: Record<string, unknown>): boolean => wantsNeural(params.solver);

/** The signature of the stored frames: today's cloth signature, of the Neural settings. `key` is what the node adds for its own setup. */
export const neuralClothSignature = (settings: ClothSettings, quality: Quality, key: string, wires = ''): string => clothSignature(neuralSettings(settings, quality), key, wires);

/**
 * The Neural cloth of this frame, from what the job stored, or null (the node then draws its XPBD cloth, and this has said why in its note).
 * Reads only: it never steps anything and never waits for the job. Solver = XPBD: null, no note.
 */
export async function neuralClothFrame(ctx: SolverCtx, asked: unknown, sig: string, count: number, quality: Quality, frame: number, totalFrames: number): Promise<Float32Array | null> {
  if (!wantsNeural(asked)) return null;
  const hit = await cachedClothFrame(ctx.process, sig, count, frame);
  if (hit) {
    ctx.note(`Neural · cached, ${hit.frames} frames`);
    return hit.positions;
  }
  const ps = ctx.process;
  if (ps?.state === 'running' || ps?.state === 'queued') {
    ctx.note(`XPBD shown · Neural cloth is being worked out${ps.state === 'queued' ? ', waiting for its turn' : ''}`);
    return null;
  }
  if (!getNedoWeightsService()) ctx.note(SOLVER_NOTES['no-service']);
  else if (!ctx.gpu) ctx.note(SOLVER_NOTES['no-gpu']);
  else if (!(await getNedoWeightsService()!.ready())) (ctx.quality === 'preview' ? ctx.provisional : ctx.note)(SOLVER_NOTES['needs-download']);
  else if (ps?.result) ctx.note('XPBD shown · settings changed, press Cache simulation again');
  else ctx.note(`XPBD shown · press Cache simulation (${neuralTimeWords(Math.max(1, totalFrames), quality)})`);
  return null;
}

/* ---- the Cache simulation job, shared by the three nodes ---- */

/** The fields of `process` that are the same for Flag, Cape and Cloth. A node adds `signature`, `estimate` and `run`. */
export const NEURAL_PROCESS = {
  title: 'Cache simulation',
  description: 'Work the Neural cloth out for every frame of the project, in the background, and store it. The node then plays the stored cloth. Until it is done the XPBD cloth shows.',
  standIn: 'preview',
  required: 'always',
  gpu: true,
  applies: neuralApplies,
} as const;

/** What a node tells the job: its Fast settings (the job makes the Neural ones), and how the cloth starts and what feeds it each frame. */
export interface NeuralJobBuild {
  fast: ClothSettings;
  quality: Quality;
  /** The same `setupKey` the node's render gives `clothSignature`. */
  key: string;
  /** The same `wires` string the node's render gives `clothSignature`. */
  wires?: string;
  start: ArrayLike<number> | ((first: ClothFrame) => ArrayLike<number>);
  warmup: number;
  inputsAt(j: number): Promise<ClothFrame> | ClothFrame;
  /** Called when the job ends, however it ends (give back pulled pictures). */
  release?(): void;
}

export type NeuralJob = ClothJobCtx & Pick<ProcessCtx, 'fps' | 'pull'>;

/** Tests give the CPU reference here instead of the card. */
let testStepper: ((settings: ClothSettings) => ClothStepper) | null = null;
export const setNeuralJobStepperForTests = (f: ((settings: ClothSettings) => ClothStepper) | null): void => { testStepper = f; };

/** The `run` of the three nodes. */
export async function runNeuralJob(job: NeuralJob, solver: unknown, build: () => Promise<NeuralJobBuild>): Promise<{ meta: Record<string, unknown> }> {
  if (!wantsNeural(solver)) throw new Error('Set Solver to Neural first.');
  const b = await build();
  try {
    let settings: ClothSettings, stepper: () => ClothStepper;
    if (testStepper) {
      settings = neuralSettings(b.fast, b.quality);
      stepper = () => testStepper!(settings);
    } else {
      const made = await neuralStepper(job.gpu, b.fast, b.quality);
      if ('state' in made) throw new Error(made.state === 'needs-download' ? 'Neural cloth needs its 0.5 MB download first. Press Download Neural solver.' : SOLVER_NOTES[made.state]);
      settings = made.settings;
      stepper = made.stepper;
    }
    return await runClothCache(job, { settings, start: b.start, warmup: b.warmup, inputsAt: b.inputsAt, stepper }, clothSignature(settings, b.key, b.wires));
  } finally {
    b.release?.();
  }
}

/** `ProcessDef.estimate` of the three nodes. */
export const neuralEstimate = (count: number, frames: number, quality: Quality): { frames: number; bytes: number; note: string } => ({ frames, bytes: frames * count * 12, note: `Neural cloth takes ${neuralTimeWords(frames, quality)}` });
