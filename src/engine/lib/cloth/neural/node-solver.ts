/**
 * What Flag, Cape and Cloth share about the Solver setting: the setting itself, the choice of solver for a render, and the plain-words
 * line on the node's face ("Neural · simulating 42 of 300"). The wiring rule holds: the solver is a setting of the node and changes only
 * that node's cloth. Nothing here downloads anything (the Download button in the inspector does).
 */
import type { ParamDef } from '../../../types';
import type { ClothFrame, ClothSettings } from '../types';
import type { Quality } from '../presets';
import type { ClothRun, ClothRunSetup } from '../run';
import { neuralSetup, type NeuralChoice } from './choose';
import { neuralClothEnabled, NEURAL_CLOTH_ENABLED } from './flag';

export const SOLVER_PARAM = {
  type: 'enum',
  default: 'xpbd',
  advanced: true,
  // Hidden while Neural cloth is switched off (flag.ts); the key stays so old projects load.
  visibleIf: () => neuralClothEnabled(),
  label: 'Solver',
  hint: 'XPBD is the normal cloth: fast, and it moves as soon as you press play. Neural makes finer, more natural folds but is much slower: it works the cloth out first, then plays. It needs a small download (0.5 MB, once). Neural cloth can still pass through itself for now.',
  aka: ['fast', 'detailed', 'neural cloth', 'finer folds', 'wrinkles', 'self collision'],
  options: [
    { value: 'xpbd', label: 'XPBD' },
    { value: 'neural', label: 'Neural' },
  ],
} as const satisfies ParamDef;

/** Words for the node's keywords, so search for "neural cloth", "detailed cloth" or "finer folds" finds the node. */
export const SOLVER_KEYWORDS: string[] = NEURAL_CLOTH_ENABLED ? ['neural cloth', 'detailed cloth', 'finer folds', 'wrinkles', 'self collision'] : [];

/** The sentence added to step 4 of each node's guide. */
export const SOLVER_GUIDE = !NEURAL_CLOTH_ENABLED ? '' : 'For finer folds tick Advanced settings and set Solver to Neural: press Download once, then wait while it works the cloth out.';

export const SOLVER_LIVE_WARNING = 'Neural cloth is worked out ahead of time and will not keep up live. Pick XPBD.';

/** What a node says when the Neural solver was asked for but XPBD is what shows (design section 7). */
export const SOLVER_NOTES = {
  'needs-download': 'XPBD cloth · Neural needs a 0.5 MB download',
  'no-service': 'Neural cloth needs its model file. Showing XPBD cloth.',
  'no-gpu': 'This device cannot run Neural cloth. Showing XPBD cloth.',
  unstable: 'Neural cloth became unstable here. Try a heavier Fabric or less Wind.',
} as const;

/** Frames of run-up before frame 0 at most, for Neural cloth (every frame costs far more than XPBD's). */
export const NEURAL_WARMUP = 6;

/** Preview renders stop stepping Neural cloth after this long and show the newest frame reached (final renders do all the work). */
export const NEURAL_PREVIEW_BUDGET_MS = 150;

/** The part of the render context this file uses. */
interface SolverCtx {
  readonly gpu?: unknown;
  readonly quality: 'preview' | 'final';
  provisional(note: string): void;
  note(text: string): void;
}

export const wantsNeural = (solver: unknown): boolean => neuralClothEnabled() && solver === 'neural';

/** The settings and stepper for this render: Neural when asked for and possible, else the XPBD settings untouched. */
export async function chooseSolver(ctx: SolverCtx, solver: unknown, settings: ClothSettings, quality: Quality): Promise<NeuralChoice> {
  if (!wantsNeural(solver)) return { settings, state: 'fast' };
  return neuralSetup(ctx, settings, quality);
}

/** `stepper` for `ClothRunSetup` (only present when Neural runs). */
export const stepperOf = (choice: NeuralChoice): Pick<ClothRunSetup, 'stepper'> => (choice.stepper ? { stepper: choice.stepper } : {});

const secondsWords = (ms: number): string => `${(ms / 1000).toFixed(ms < 100 ? 3 : ms < 1000 ? 2 : 1)} s`;

/**
 * `run.ensure` plus the note on the node's face. XPBD (no `solver` asked): exactly `run.ensure(frame, inputsAt)`, no note. Neural asked:
 * preview renders stop after a budget and report "Neural · simulating 42 of 300" (the player asks again); the finished run says
 * "Neural · done, 0.4 s per frame" (measured). A fallback to XPBD says why. `settle` is how many frames were stepped before frame 0
 * (the Cape's warm-up) and are not counted.
 */
export async function ensureWithNotes(ctx: SolverCtx, run: ClothRun, choice: NeuralChoice, asked: unknown, frame: number, inputsAt: (k: number) => Promise<ClothFrame> | ClothFrame): Promise<number> {
  if (!wantsNeural(asked)) return run.ensure(frame, inputsAt);
  if (choice.state !== 'detailed') {
    const text = choice.state === 'fast' ? null : SOLVER_NOTES[choice.state];
    const at = await run.ensure(frame, inputsAt);
    // weights not downloaded yet: ask again after a short rest, so the cloth starts over with Neural by itself when the download is done
    if (text) (choice.state === 'needs-download' && ctx.quality === 'preview' ? ctx.provisional : ctx.note)(text);
    return at;
  }
  // seconds per frame is measured on the frames after frame 0 only (frame 0 also pays for the run-up and the first compile)
  let tFirst = -1, kFirst = 0;
  const timed = (k: number) => {
    if (k >= 1 && tFirst < 0) { tFirst = performance.now(); kFirst = k; }
    return inputsAt(k);
  };
  const at = await run.ensure(frame, timed, ctx.quality === 'preview' ? { budgetMs: NEURAL_PREVIEW_BUDGET_MS } : {});
  const m = run.memo as { neuralMs?: number; neuralFrames?: number };
  if (tFirst >= 0 && run.frontier >= kFirst) {
    m.neuralMs = (m.neuralMs ?? 0) + (performance.now() - tFirst);
    m.neuralFrames = (m.neuralFrames ?? 0) + (run.frontier - kFirst + 1);
  }
  if (run.unstable) ctx.note(SOLVER_NOTES.unstable);
  else if (!run.reaches(frame)) ctx.provisional(`Neural · simulating ${Math.max(0, at)} of ${run.target(frame)}`);
  else ctx.note(m.neuralFrames ? `Neural · done, ${secondsWords(m.neuralMs! / m.neuralFrames)} per frame` : 'Neural · done');
  return at;
}
