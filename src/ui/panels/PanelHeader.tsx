import { useContext, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { menuProps } from '../menus/menuRegistry';
import { OwnerDocContext } from '../lib/ownerDoc';
import { useViewportClass } from '../responsive/viewport';
import { useApp } from '../store/context';
import { PANEL_TITLES, usePanels, type PanelId } from '../store/panels';
import { popOutHint } from './popupWindow';
import { usePanelActions } from './usePanelActions';

/**
 * The one header every side panel has: its name, whatever it wants to show on the right (`extra`: a count, an import button), and
 * the buttons that move it about. On a tablet or phone the panel sits in a drawer or tab, so only the name and `extra` show. Inside
 * its own window the window's bar carries the name and the "Put back" button, so only `extra` is left (and only when `extraInWindow`).
 */
export function PanelHeader({ id, extra, extraInWindow = false }: { id: PanelId; extra?: ReactNode; extraInWindow?: boolean }) {
  const cls = useViewportClass();
  const inWindow = useContext(OwnerDocContext) !== null;
  const side = usePanels((s) => s.panels[id].side);
  const act = usePanelActions();
  const { ed } = useApp();
  const title = PANEL_TITLES[id];

  if (inWindow) return extra && extraInWindow ? <header className="rs-panel__head rs-pnl__head rs-pnl__head--plain"><span className="rs-panel__spacer" />{extra}</header> : null;
  if (cls !== 'desktop') {
    return (
      <header className="rs-panel__head rs-pnl__head">
        <span className="rs-caps">{title}</span>
        <span className="rs-panel__spacer" />
        {extra}
      </header>
    );
  }
  const close = () => {
    act.close(id);
    ed.toast(`${title} closed. Bring it back with the button at the edge, or View > Panels.`);
  };
  const other = side === 'left' ? 'right' : 'left';
  const items: MenuItem[] = [
    { label: `Move to the ${other} side`, icon: side === 'left' ? 'chevRight' : 'chevLeft', onClick: () => act.move(id, other) },
    { label: 'Pop out into its own window', icon: 'popout', onClick: () => act.popOut(id) },
    { sep: true },
    { label: 'Close', icon: 'close', onClick: () => close() },
    { sep: true },
    { label: 'Reset panel layout', icon: 'layout', onClick: () => act.reset() },
  ];
  return (
    <header className="rs-panel__head rs-pnl__head" {...menuProps(() => items, title)}>
      <span className="rs-caps">{title}</span>
      <span className="rs-panel__spacer" />
      {extra}
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => act.popOut(id)} aria-label={`Pop out ${title} into its own window`} title={`${popOutHint()}. Move ${title} out of the app, for example to another screen.`}>
        <Icon name="popout" size={14} />
      </button>
      <MenuButton className="rs-btn rs-btn--icon rs-btn--ghost" items={items} title={`More: move ${title} to the ${other} side, pop it out, reset the layout`} ariaLabel={`More for ${title}`}>
        <Icon name="more" size={14} />
      </MenuButton>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={close} aria-label={`Close ${title}`} title={`Close ${title} (a button at the edge of the window brings it back)`}>
        <Icon name="close" size={14} />
      </button>
    </header>
  );
}
