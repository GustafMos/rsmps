/**
 * "Cache this shot", the running part, kept free of React and IO so the order and the stopping rules are tested with fakes: the
 * steps run one after the other (unfinished simulation caches first, the bake of the Cache node last); the first step that does not
 * finish stops everything and says which one it was.
 */
export interface ShotStep {
  /** full path id of the node whose job this step runs */
  id: string;
  /** what the user calls it, e.g. "Smoke & Fire 3D" */
  label: string;
  /** plain words for the progress line: "Cache simulation", "Bake" */
  what: string;
}

export interface ShotRunDeps {
  /** Run one step; resolves true when it finished and its result is stored. */
  run(step: ShotStep): Promise<boolean>;
  cancelled(): boolean;
  /** Called before each step starts (index counts from 0). */
  onStep(index: number, total: number, step: ShotStep): void;
}

export type ShotOutcome = { ok: true } | { ok: false; cancelled: true; at: ShotStep } | { ok: false; cancelled: false; at: ShotStep };

export async function runShotSteps(steps: readonly ShotStep[], deps: ShotRunDeps): Promise<ShotOutcome> {
  for (let i = 0; i < steps.length; i++) {
    if (deps.cancelled()) return { ok: false, cancelled: true, at: steps[i] };
    deps.onStep(i, steps.length, steps[i]);
    const done = await deps.run(steps[i]);
    if (!done) return { ok: false, cancelled: deps.cancelled(), at: steps[i] };
  }
  return { ok: true };
}

/** "Caching the shot · step 2 of 3 · 40%" */
export function shotProgressLine(index: number, total: number, fraction: number): string {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return total > 1 ? `Caching the shot · step ${index + 1} of ${total} · ${pct}%` : `Caching the shot · ${pct}%`;
}

/** Plain words for a step that did not finish. */
export function shotFailureText(step: ShotStep, cancelled: boolean, reason?: string): string {
  if (cancelled) return 'Caching canceled. Nothing was changed except the new Cache / Bake node: delete it to undo.';
  const why = reason ? ` ${reason.replace(/[.\s]+$/, '')}.` : '';
  return `Caching stopped: ${step.label} could not finish its ${step.what.toLowerCase()}.${why} Fix it, then press Cache this shot again.`;
}
