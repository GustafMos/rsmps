import { createStore, useSelector } from '../store/createStore';
import type { AppCtx } from '../store/context';
import { setPanelOpen } from '../store/panels';
import { dispatchShell } from '../responsive/shellStore';
import type { ViewportClass } from '../responsive/breakpoints';
import { feeds, stackToShow } from './model';

interface LayersUi {
  /** The stack shown last. */
  stack: string | null;
  /** The row tapped last (a source used twice has two rows with the same node). */
  row: string | null;
  /** The phone's full-screen sheet. */
  sheet: boolean;
}
export const layersStore = createStore<LayersUi>({ stack: null, row: null, sheet: false });
export const useLayersUi = <T,>(sel: (s: LayersUi) => T): T => useSelector(layersStore, sel);
export const patchLayersUi = (p: Partial<LayersUi>): void => layersStore.set((s) => ({ ...s, ...p }));
export const closeLayersSheet = (): void => patchLayersUi({ sheet: false });

/** The viewer must show what the layers make: if it looks at something the stack does not reach, view the stack. */
export function ensureSeen(app: AppCtx, stack: string): void {
  const { ed } = app;
  const viewed = ed.state.viewedNodeId;
  if (!ed.state.path.length && viewed && feeds(ed.level, stack, viewed)) return;
  ed.setViewed(ed.fullId(stack));
}

/** Show the Layers panel (a sheet on a phone, in the right drawer on a tablet), on the list of `node` if one is given. */
export function openLayers(app: AppCtx, node: string | null, cls: ViewportClass): void {
  const { ed } = app;
  const stack = stackToShow(ed.level, ed.registry, node ? [node] : ed.state.selection, node ? null : layersStore.get().stack);
  patchLayersUi({ ...(stack ? { stack } : {}), ...(cls === 'phone' ? { sheet: true } : {}) });
  if (stack) ensureSeen(app, stack);
  if (cls === 'phone') return;
  setPanelOpen('layers', true);
  if (cls === 'tablet') dispatchShell({ type: 'panel', side: 'right', op: 'open' });
}
