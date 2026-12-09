/** State of the Tries panel: open or folded away, and which try is open in it. Outside the Editor store on purpose (like the Help panel). */
import { createStore } from '../store/createStore';

export interface TriesPanelState {
  /** The full panel (desktop side panel / phone sheet). When false, a small bar or button stays so it can be reopened. */
  expanded: boolean;
  /** Id of the try shown open in the list. */
  current: string | null;
  /** The project this state was set up for, so opening another project starts the panel fresh. */
  project: string | null;
}

export const triesPanel = createStore<TriesPanelState>({ expanded: true, current: null, project: null });

export const expandTries = (): void => triesPanel.set((s) => ({ ...s, expanded: true }));
export const foldTries = (): void => triesPanel.set((s) => ({ ...s, expanded: false }));
export const setCurrentTry = (id: string | null): void => triesPanel.set((s) => ({ ...s, current: id }));
