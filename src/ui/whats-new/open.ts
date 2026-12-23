import pkg from '../../../package.json';
import { buildWhatsNewProject, isBeta, triesFor, whatsNewTitle } from '../../io/whats-new';
import { isBlankGraph } from '../../io/templates';
import type { useApp } from '../store/context';
import { loadResults, resultsStore, triedCount } from './results';
import { expandTries, setCurrentTry } from './panelStore';
import { showTry } from './TriesPanel';

/** The app version this build is. */
export const APP_VERSION: string = pkg.version;

/** Title of the drawer, menu entries and project: "Test this beta" / "What's new in 0.8". */
export const whatsNewLabel = (): string => whatsNewTitle(APP_VERSION);

/** What this build has to try: how many, and how many have a result already. Empty = no drawer, no menu entry. */
export function whatsNewSummary(): { total: number; tried: number } {
  const ids = triesFor(APP_VERSION).map((t) => t.id);
  return { total: ids.length, tried: triedCount(loadResults(APP_VERSION), ids) };
}

export const hasWhatsNew = (): boolean => triesFor(APP_VERSION).length > 0;
export const isBetaBuild = (): boolean => isBeta(APP_VERSION);

/** Open the test project in a new tab (a blank tab behind it is closed), holding only the first try not yet done (see showTry), with the Tries panel open on it. */
export async function openWhatsNew(app: ReturnType<typeof useApp>): Promise<void> {
  const { ed, io } = app;
  const existing = ed.state.graph.whatsNew;
  if (existing && existing.version === APP_VERSION) {
    expandTries();
    return;
  }
  const before = ed.state.activeProject;
  const blank = !!before && isBlankGraph(ed.state.graph, io.registry);
  resultsStore.set({ version: APP_VERSION, results: loadResults(APP_VERSION) });
  const first = triesFor(APP_VERSION).find((t) => !resultsStore.get().results[t.id]?.result) ?? triesFor(APP_VERSION)[0];
  await ed.newProjectTab(buildWhatsNewProject(APP_VERSION, io.registry, first?.id), 'graph');
  if (blank && before && ed.state.activeProject !== before) await ed.closeTab(before, true, false).catch(() => undefined);
  setCurrentTry(first?.id ?? null);
  expandTries();
  if (first) await showWhenReady(app, first);
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Same as "Show me" on the first try, but only once the graph view is mounted and measured (it fits itself to everything on load, so wait that out first). */
async function showWhenReady(app: ReturnType<typeof useApp>, t: { id: string }): Promise<void> {
  const { graphCtl } = app;
  for (let i = 0; i < 120 && !(graphCtl.root && graphCtl.root.clientWidth > 50 && graphCtl.root.clientHeight > 50); i++) await frame();
  for (let i = 0; i < 3; i++) await frame();
  const info = app.ed.state.graph.whatsNew?.tries.find((x) => x.id === t.id);
  if (info) showTry(app, info);
}
