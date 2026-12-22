import { useEffect } from 'react';
import { Viewer } from '../viewer/Viewer';
import { PANEL_IDS, closeAllPopups, usePanels } from '../store/panels';
import { PanelFrame } from './PanelFrame';
import { PopoutWindow } from './PopoutWindow';

/**
 * Renders every popped-out panel into its own window, and closes those windows when the main window closes or reloads (their panels
 * stay marked as popped, so the next start tries to open them again).
 */
export function PopoutHost() {
  const popped = usePanels((s) => PANEL_IDS.filter((id) => s.panels[id].open && s.panels[id].popped).join(','));
  const viewerPopped = usePanels((s) => s.viewerPopped);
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
      {viewerPopped && (
        <PopoutWindow id="viewer">
          <div className="rs-panel rs-panel--viewer rs-panel--popped" style={{ flex: 1, minHeight: 0 }}>
            <div className="rs-panel__body"><Viewer /></div>
          </div>
        </PopoutWindow>
      )}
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
