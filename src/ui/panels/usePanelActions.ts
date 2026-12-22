import { useMemo } from 'react';
import { useApp } from '../store/context';
import { dockBack, movePanel, popOut, resetPanelLayout, setPanelOpen, togglePanel, type PanelId, type PanelSide, type PopId } from '../store/panels';

export type PanelActions = ReturnType<typeof usePanelActions>;

/** The panel actions with a blocked pop-up reported as a toast. */
export function usePanelActions() {
  const { ed } = useApp();
  return useMemo(
    () => ({
      toggle: (id: PanelId) => togglePanel(id),
      open: (id: PanelId) => setPanelOpen(id, true),
      close: (id: PanelId) => setPanelOpen(id, false),
      move: (id: PanelId, side: PanelSide) => movePanel(id, side),
      popOut: (id: PopId) => popOut(id, (m, k) => ed.toast(m, k)),
      dockBack: (id: PopId) => dockBack(id),
      reset: () => resetPanelLayout(),
    }),
    [ed],
  );
}
