import { Icon } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { useViewportClass } from '../responsive/viewport';
import { PANEL_IDS, PANEL_TITLES, usePanels } from '../store/panels';
import { usePanelActions } from './usePanelActions';

/** Top bar button: show or hide each side panel, pop one out into its own window, or reset the whole arrangement. Desktop only. */
export function PanelsMenu() {
  const cls = useViewportClass();
  const panels = usePanels((s) => s.panels);
  const act = usePanelActions();
  if (cls !== 'desktop') return null;
  const items: MenuItem[] = [
    { head: 'Show panels' },
    ...PANEL_IDS.map((id): MenuItem => ({ label: PANEL_TITLES[id], checked: panels[id].open, onClick: () => act.toggle(id) })),
    { sep: true },
    ...PANEL_IDS.map((id): MenuItem => (panels[id].popped ? { label: `Put ${PANEL_TITLES[id]} back in the main window`, icon: 'restore', onClick: () => act.dockBack(id) } : { label: `Pop out ${PANEL_TITLES[id]} into its own window`, icon: 'popout', onClick: () => act.popOut(id) })),
    { sep: true },
    { label: 'Reset panel layout', icon: 'layout', onClick: () => act.reset() },
  ];
  return (
    <MenuButton className="rs-btn rs-btn--icon rs-btn--ghost" items={items} title="Panels: choose which panels are shown, pop one out into its own window, or reset the layout" ariaLabel="Panels">
      <Icon name="panels" />
    </MenuButton>
  );
}
