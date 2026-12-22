/**
 * "Cache this shot" in the editor: ONE undo step puts a Cache / Bake node after the shot's picture (real wires, engine/lib/cache-shot.ts),
 * then the unfinished simulation caches upstream run in order and the Cache node bakes last, under one progress bar (CacheShotBar).
 * Process jobs themselves are untouched: this only starts them the way their own buttons do (`runProcess`, `bakeNode`).
 */
import { defOf, nodeAtPath } from '../../engine/group';
import { cacheAfter, insertCacheAfter, shotEnd, shotJobs } from '../../engine/lib/cache-shot';
import type { NodeInstance } from '../../engine/types';
import { runShotSteps, shotFailureText, type ShotStep } from '../lib/cache-shot-run';
import { bakeNode } from './bake';
import type { AppCtx } from './context';
import { createStore } from './createStore';
import { cancelProcess, flatDoc, jobOf, processStore, runProcess } from './processes';

export interface ShotProgress {
  index: number;
  total: number;
  step: ShotStep;
  project: string;
}

/** What the progress bar shows; null when no shot is being cached. */
export const shotStore = createStore<ShotProgress | null>(null);
let cancelled = false;

/** Is "Cache this shot" offered for this node of the shown level? (Cheap: reads the shown level only.) */
export function canCacheShot(app: Pick<AppCtx, 'ed'>, node: NodeInstance): boolean {
  const { ed } = app;
  return !!ed.registry.get(node.type) && !!shotEnd(ed.level, ed.registry, node);
}

/** The word on the button: it is also how the user sees it was done before. */
export function cacheShotLabel(app: Pick<AppCtx, 'ed'>, node: NodeInstance): string {
  const end = shotEnd(app.ed.level, app.ed.registry, node);
  return end && cacheAfter(app.ed.level, end.node, end.port) ? 'Cache this shot again' : 'Cache this shot';
}

export function cancelCacheShot(app: AppCtx): void {
  cancelled = true;
  const cur = shotStore.get();
  if (cur) cancelProcess(app, cur.step.id);
}

/** Resolves true when everything finished. Every failure is a toast in plain words. */
export async function cacheThisShot(app: AppCtx, node: NodeInstance): Promise<boolean> {
  const { ed, io } = app;
  if (shotStore.get()) {
    ed.toast('A shot is already being cached. Cancel it first, or wait for it to finish.', 'info');
    return false;
  }
  const end = shotEnd(ed.level, ed.registry, node);
  if (!end) {
    ed.toast('There is no finished picture here to cache. Cache this shot works on Stack Layers, 3D Scene and Camera Tracker (once it has a shot).', 'info');
    return false;
  }
  let cacheId = '';
  try {
    const made = insertCacheAfter(ed.level, ed.registry, end.node, end.port);
    cacheId = made.cacheId;
    if (made.created) ed.editLevel(() => made.graph);
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : 'Could not cache this shot.', 'error');
    return false;
  }
  ed.select([cacheId]);
  const full = ed.fullId(cacheId);
  const graph = ed.state.graph;
  const flat = flatDoc(app, graph);
  const label = (id: string) => {
    const n = flat.nodes.find((x) => x.id === id) ?? nodeAtPath(graph, id);
    return n?.label || defOf(ed.registry, n)?.title || 'A node';
  };
  const jobs = shotJobs(flat, ed.registry, (id) => io.processes.status(graph, id), full);
  const steps: ShotStep[] = [
    ...jobs.map((id): ShotStep => ({ id, label: label(id), what: defOf(ed.registry, flat.nodes.find((x) => x.id === id))?.process?.title ?? 'job' })),
    { id: full, label: 'the Cache / Bake node', what: 'Bake' },
  ];
  const project = ed.state.activeProject ?? 'project';
  cancelled = false;
  const outcome = await runShotSteps(steps, {
    cancelled: () => cancelled,
    onStep: (index, total, step) => shotStore.set({ index, total, step, project }),
    run: (step) => (step.id === full ? bakeNode(app, step.id, undefined, true, true) : runProcess(app, step.id, { quiet: true, silent: true })),
  });
  shotStore.set(null);
  if (outcome.ok) {
    ed.toast('The shot is cached: it plays from memory now. Delete the Cache / Bake node to undo.', 'ok', [{ label: 'View', run: () => ed.setViewed(full) }]);
    return true;
  }
  const failed = jobOf(processStore.get().jobs, project, outcome.at.id);
  ed.toast(shotFailureText(outcome.at, outcome.cancelled, failed?.state === 'failed' ? failed.error : undefined), outcome.cancelled ? 'info' : 'error');
  return false;
}
