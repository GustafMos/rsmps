/**
 * Process mode in the UI: the mirror of the scheduler's jobs (UI state only: progress never touches the graph or any cache), the
 * actions behind Process / Cancel / Clear and "Process selected nodes", and the installer that wires hints (rendering paused, dragging),
 * results of projects that were not open when a job finished, and the "ready" toast.
 * The graph is only edited when a job FINISHES (one undo step, the result handle) or is cleared; never because something changed.
 * Every node id in this file is a FULL PATH id (`group/inner`, plain at the top level), the same id the scheduler, the engine and the viewer
 * use; a component that holds a node of the SHOWN level converts it with `ed.fullId(levelId)`. Results are written with
 * `withProcessResult`, which edits the nested node by path (one undo step), so a Tracker / Cache / Analyse node inside an open group works
 * exactly like one at the top level.
 */
import { effectiveWorkMode } from '../../engine/lib/project-abilities';
import { allNodePaths, defOf, hasGroups, nodeAtPath } from '../../engine/group';
import { backgroundCandidates, processNodePaths, processOrder, withProcessResult } from '../../engine/process';
import type { GraphDoc } from '../../engine/types';
import type { ProcessResult } from '../../engine/types';
import type { ProcessJob } from '../../io/api';
import { isActiveJob } from '../lib/process';
import { safetyStore } from '../safety';
import type { AppCtx } from './context';
import { createStore } from './createStore';

export const processStore = createStore<{ jobs: ProcessJob[] }>({ jobs: [] });

/** The newest job of a node in the active project (any state), or null. */
export function jobOf(jobs: readonly ProcessJob[], project: string | null, node: string): ProcessJob | null {
  let found: ProcessJob | null = null;
  for (const j of jobs) if (j.node === node && (project === null || j.project === project)) found = j;
  return found;
}

/** Results of jobs that finished while their project was not the open one: applied when it is opened again. */
const stash = new Map<string, ProcessResult>();

const projectOf = (app: Pick<AppCtx, 'ed'>): string => app.ed.state.activeProject ?? 'project';

function applyResult(app: AppCtx, project: string, nodeId: string, result: ProcessResult, quiet: boolean): void {
  const { ed, io } = app;
  const node = nodeAtPath(ed.state.graph, nodeId);
  const def = defOf(ed.registry, node);
  if (ed.state.activeProject !== project && ed.state.activeProject !== null) {
    stash.set(`${project}:${nodeId}`, result);
    ed.toast(`${def?.process?.title ?? 'A process'} finished in another project. Open it to use the result.`, 'info');
    return;
  }
  if (!node || !def?.process) {
    // The node was deleted while it ran: the stored data is an orphan.
    void io.processes.clear(nodeId, project);
    return;
  }
  ed.edit((g) => withProcessResult(g, ed.registry, nodeId, result));
  io.processes.dismiss(nodeId, project);
  if (typeof result.meta.item === 'number') ed.toast(`Processed batch item ${result.meta.item + 1} only: the other items still show the stand-in.`, 'info');
  if (!quiet) {
    ed.toast(`${node.label || def.title}: ${def.process.title.toLowerCase()} ready`, 'ok', [{ label: 'View', run: () => ed.setViewed(nodeId) }]);
  }
}

/**
 * Run (or re-run) the process of one node. Resolves true when the result was stored and written into the node.
 * `options` go to the job (Bake: { quality }). `quiet` = no "ready" toast (batches report once themselves).
 */
export async function runProcess(app: AppCtx, nodeId: string, opts: { options?: Record<string, unknown>; quiet?: boolean; /** no failure / cancel toast: the caller says it in its own words */ silent?: boolean } = {}): Promise<boolean> {
  const { ed, io } = app;
  const graph = ed.state.graph;
  const node = nodeAtPath(graph, nodeId);
  const def = defOf(ed.registry, node);
  if (!node || !def?.process) return false;
  const project = projectOf(app);
  const running = jobOf(processStore.get().jobs, project, nodeId);
  if (isActiveJob(running) && running!.background) {
    // Pressing the button while it caches by itself: the pressed run takes over (it holds playback and goes first).
    await cancelAndWait(app, nodeId);
  } else if (isActiveJob(running)) return false;
  try {
    const result = await io.processes.run(graph, nodeId, { projectId: project, item: ed.state.item, options: opts.options });
    applyResult(app, project, nodeId, result, !!opts.quiet);
    return true;
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      io.processes.dismiss(nodeId, project);
      if (!opts.silent) ed.toast(`${def.process.title} canceled.`, 'info');
    } else if (!opts.silent) ed.toast(`${def.process.title} failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return false;
  }
}

/** How long a Live project's node must stay unchanged before it starts caching in the background (so dragging a slider does not restart it). */
export const BACKGROUND_DEBOUNCE_MS = 1500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Cancel a node's job and wait until the scheduler has let go of it (a running job stops at its next `yield()`). */
async function cancelAndWait(app: AppCtx, nodeId: string): Promise<void> {
  const project = projectOf(app);
  app.io.processes.cancel(nodeId, project);
  for (let i = 0; i < 100 && isActiveJob(app.io.processes.job(nodeId, project)); i++) await sleep(20);
}

export function cancelProcess(app: AppCtx, nodeId: string): void {
  app.io.processes.cancel(nodeId, projectOf(app));
}

/** Delete the stored data and forget the result: the node goes back to its stand-in. */
export async function clearProcess(app: AppCtx, nodeId: string): Promise<void> {
  const { ed, io } = app;
  try {
    await io.processes.clear(nodeId, projectOf(app));
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : String(err), 'error');
  }
  io.processes.dismiss(nodeId, projectOf(app));
  ed.edit((g) => withProcessResult(g, ed.registry, nodeId, null));
}

/** The document as the engine sees it (inner nodes by path); the document itself when it has no groups or the engine cannot flatten. */
export function flatDoc(app: AppCtx, graph: GraphDoc): GraphDoc {
  const engine = app.io.engine as { flatView?: (g: GraphDoc) => { graph: GraphDoc } } | undefined;
  return engine?.flatView && hasGroups(graph) ? engine.flatView(graph).graph : graph;
}

/**
 * "Process selected nodes": every selected node of the SHOWN level (also inside an open group) that has a process and is not done, deepest
 * first (a downstream process depends on an upstream one; the order is taken on the flattened document, so a wire from outside the group counts).
 */
export async function processSelection(app: AppCtx): Promise<void> {
  const { ed, io } = app;
  const graph = ed.state.graph;
  const mine = processNodePaths(graph, ed.registry, ed.state.selection.map((id) => ed.fullId(id)));
  if (!mine.length) {
    ed.toast('Select nodes that have a process (Cache / Bake, Track...) to process them.', 'info');
    return;
  }
  const todo = mine.filter((id) => {
    const st = io.processes.status(graph, id);
    return !st || st.state !== 'done';
  });
  if (!todo.length) {
    ed.toast('Everything selected is already processed.', 'info');
    return;
  }
  // Upstream first: an upstream result changes the signature of what is after it. Nodes the flat document does not hold (groups) go last.
  const ordered = processOrder(flatDoc(app, graph), ed.registry, todo).filter((id) => todo.includes(id));
  const order = [...ordered, ...todo.filter((id) => !ordered.includes(id))];
  let done = 0;
  for (const id of order) {
    if (!(await runProcess(app, id, { quiet: true }))) break;
    done++;
  }
  if (done) ed.toast(`${done} process${done === 1 ? '' : 'es'} finished`, 'ok');
}

/** Hook the scheduler to the UI. Call once after the editor exists (next to installSafety). Returns a disposer. */
export function installProcesses(app: AppCtx): () => void {
  const { ed, io } = app;
  const off: (() => void)[] = [];

  // 1. Mirror of the job list. Progress events are coalesced (a job reports every frame); every state change goes through at once.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    timer = undefined;
    processStore.set({ jobs: io.processes.jobs() });
  };
  off.push(
    io.processes.subscribe((e) => {
      if (e.type === 'progress') {
        timer ??= setTimeout(publish, 120);
        return;
      }
      if (timer) clearTimeout(timer);
      publish();
    }),
  );
  off.push(() => timer && clearTimeout(timer));
  publish();

  // 2. Hold jobs back while rendering is paused (safe mode) and while the user drags something.
  const syncPaused = () => io.processes.setHint('paused', safetyStore.get().paused);
  syncPaused();
  off.push(safetyStore.subscribe(syncPaused));
  let release: ReturnType<typeof setTimeout> | undefined;
  const down = () => {
    if (release) clearTimeout(release);
    release = undefined;
    io.processes.setHint('interacting', true);
  };
  const up = () => {
    release ??= setTimeout(() => {
      release = undefined;
      io.processes.setHint('interacting', false);
    }, 250);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    off.push(() => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      if (release) clearTimeout(release);
    });
  }

  // 3. Results of jobs that finished while another project was open.
  let project = ed.state.activeProject;
  off.push(
    ed.store.subscribe(() => {
      if (ed.state.activeProject === project) return;
      project = ed.state.activeProject;
      if (!project) return;
      const mine = [...stash.keys()].filter((k) => k.startsWith(`${project}:`));
      if (!mine.length) return;
      setTimeout(() => {
        for (const k of mine) {
          const result = stash.get(k);
          stash.delete(k);
          const nodeId = k.slice(`${project}:`.length);
          if (result && ed.state.activeProject === project && nodeAtPath(ed.state.graph, nodeId)) {
            ed.edit((g) => withProcessResult(g, ed.registry, nodeId, result));
            io.processes.dismiss(nodeId, project ?? undefined);
          }
        }
      }, 200);
    }),
  );

  // 5. Live projects: nodes with `process.backgroundInLive` (Smoke & Fire 3D, Explosion 3D) cache themselves in the background, in the spare
  //    time between frames, a moment after the last edit. Never in Render / Both projects, never for a node that feeds nothing shown,
  //    never again for a node whose job failed or that the user canceled (until it changes). The node shows a "caching" card meanwhile.
  const bgSig = new Map<string, string>(); // node -> signature its background job was started for
  const declined = new Map<string, string>(); // node -> signature the user canceled (or that failed): do not start again for it
  const why = new Map<string, 'restart' | 'drop'>(); // why WE canceled a node's background job (no entry: the user did)
  let bgTimer: ReturnType<typeof setTimeout> | undefined;
  let bgGen = 0;
  const scheduleBackground = (ms = BACKGROUND_DEBOUNCE_MS) => {
    if (bgTimer) clearTimeout(bgTimer);
    bgTimer = setTimeout(() => void backgroundPass(), ms);
  };
  const startBackground = async (id: string, signature: string): Promise<void> => {
    const project = projectOf(app);
    bgSig.set(id, signature);
    try {
      const result = await io.processes.run(ed.state.graph, id, { projectId: project, item: ed.state.item, background: true });
      applyResult(app, project, id, result, true);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        io.processes.dismiss(id, project);
        const reason = why.get(id);
        why.delete(id);
        if (reason === 'restart') scheduleBackground(60);
        else if (!reason) declined.set(id, signature);
      } else {
        declined.set(id, signature);
        ed.toast(`Caching in the background failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
      }
    } finally {
      bgSig.delete(id);
    }
  };
  const backgroundPass = async (): Promise<void> => {
    bgTimer = undefined;
    const gen = ++bgGen;
    const graph = ed.state.graph;
    const project = projectOf(app);
    const mine = io.processes.jobs().filter((j) => j.background && j.project === project && isActiveJob(j));
    if (effectiveWorkMode(graph, ed.registry) !== 'live') {
      // Not a Live project (any more): what was started for it stops. Nothing starts by itself.
      for (const j of mine) {
        why.set(j.node, 'drop');
        io.processes.cancel(j.node, project);
      }
      return;
    }
    const flat = flatDoc(app, graph);
    const status = (id: string) => io.processes.status(graph, id);
    // A running job whose node has changed since it started makes an out-of-date result: stop it, a new one starts right after.
    for (const j of mine) {
      const st = status(j.node);
      const wanted = backgroundCandidates(flat, ed.registry, status, ed.state.viewedNodeId, true).includes(j.node);
      if (!st || !wanted || (bgSig.has(j.node) && st.current !== bgSig.get(j.node))) {
        why.set(j.node, wanted ? 'restart' : 'drop');
        io.processes.cancel(j.node, project);
      }
    }
    for (const id of backgroundCandidates(flat, ed.registry, status, ed.state.viewedNodeId)) {
      if (gen !== bgGen) return;
      const st = status(id);
      const job = jobOf(processStore.get().jobs, project, id);
      if (!st || isActiveJob(job) || job?.state === 'failed') continue;
      if (declined.get(id) === st.current) continue;
      void startBackground(id, st.current);
    }
  };
  let bgGraph = ed.state.graph;
  let bgView = ed.state.viewedNodeId;
  off.push(
    ed.store.subscribe(() => {
      if (ed.state.graph === bgGraph && ed.state.viewedNodeId === bgView) return;
      bgGraph = ed.state.graph;
      bgView = ed.state.viewedNodeId;
      scheduleBackground();
    }),
  );
  scheduleBackground();
  off.push(() => bgTimer && clearTimeout(bgTimer));

  // 4. Nodes that opted in with `process.auto`: start when stale or never run, a moment after the last edit (never when the last run failed:
  //    the failed record stays until the user acts, so an auto process cannot loop).
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let seenGraph = ed.state.graph;
  const autoRun = () => {
    autoTimer = undefined;
    const graph = ed.state.graph;
    for (const id of allNodePaths(graph)) {
      const n = nodeAtPath(graph, id);
      if (!n || n.bypass || !defOf(ed.registry, n)?.process?.auto) continue;
      const job = jobOf(processStore.get().jobs, projectOf(app), id);
      if (isActiveJob(job) || job?.state === 'failed') continue;
      const st = io.processes.status(graph, id);
      if (st && (st.state === 'none' || st.state === 'stale' || st.state === 'missing')) void runProcess(app, id, { quiet: true });
    }
  };
  off.push(
    ed.store.subscribe(() => {
      if (ed.state.graph === seenGraph) return;
      seenGraph = ed.state.graph;
      if (autoTimer) clearTimeout(autoTimer);
      autoTimer = setTimeout(autoRun, 800);
    }),
  );
  off.push(() => autoTimer && clearTimeout(autoTimer));

  return () => off.forEach((f) => f());
}
