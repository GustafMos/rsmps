import { useEffect } from 'react';
import { PANEL_IDS, closeAllPopups, usePanels } from '../store/panels';
import { PanelFrame } from './PanelFrame';
import { PopoutWindow } from './PopoutWindow';

/**
 * Renders every popped-out panel into its own window, and closes those windows when the main window closes or reloads (their panels
 * stay marked as popped, so the next start tries to open them again).
 */
export function PopoutHost() {
  const popped = usePanels((s) => PANEL_IDS.filter((id) => s.panels[id].open && s.panels[id].popped).join(','));
  useEffect(() => {
    window.addEventListener('pagehide', closeAllPopups);
    window.addEventListener('beforeunload', closeAllPopups);
    return () => {
      window.removeEventListener('pagehide', closeAllPopups);
      window.removeEventListener('beforeunload', closeAllPopups);
    };
  }, []);
  return (
    <>
      {popped
        .split(',')
        .filter(Boolean)
        .map((id) => (
          <PopoutWindow key={id} id={id as (typeof PANEL_IDS)[number]}>
            <PanelFrame id={id as (typeof PANEL_IDS)[number]} />
          </PopoutWindow>
        ))}
    </>
  );
}
