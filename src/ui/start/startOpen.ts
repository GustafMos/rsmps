import { useEffect } from 'react';
import { isBlankGraph } from '../../io/templates';
import { createStore, useSelector } from '../store/createStore';
import { useApp, useEd } from '../store/context';
import { featureStore } from '../store/features';

const PREF_KEY = 'rsmps.ui.startScreen';
const readPref = (): boolean => {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
};
/** The same choice for the Settings page: whether the start page shows while a project is blank. */
export const readStartScreenPref = readPref;
export function saveStartScreenPref(on: boolean): void {
  startStore.set((s) => ({ ...s, pref: on }));
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, 'off');
  } catch {
    /* lasts for this session */
  }
}

/** pref: "Show this on start". open: the tab whose start page is showing; it stays open while you set the project basics (those steps can be undone, which a fresh project is not) until the project gets nodes or a start choice is made. */
const startStore = createStore<{ pref: boolean; open: string | null }>({ pref: readPref(), open: null });

/**
 * True while the start page replaces the whole work area: edit mode, a project that is blank and untouched (or still showing its start
 * page after its basics were edited), not dismissed, and the preference on.
 */
export function useStartOpen(): boolean {
  const { io } = useApp();
  const fresh = useEd((s) => s.mode === 'edit' && !s.switching && !!s.activeProject && !s.canUndo && !s.canRedo && isBlankGraph(s.graph, io.registry));
  const kept = useEd((s) => s.mode === 'edit' && !s.switching && !!s.activeProject && isBlankGraph(s.graph, io.registry));
  const active = useEd((s) => s.activeProject);
  const dismissed = useSelector(featureStore, (s) => s.startDismissed);
  const { pref, open } = useSelector(startStore, (s) => s);
  const on = pref && !dismissed;
  const shown = on && (fresh || (kept && open === active));
  useEffect(() => {
    if (shown && open !== active) startStore.set((s) => ({ ...s, open: active }));
    else if (!shown && open) startStore.set((s) => ({ ...s, open: null }));
  }, [shown, open, active]);
  return shown;
}
