import { useEffect } from 'react';
import { MenuPopup } from '../components/Menu';
import { useSelector } from '../store/createStore';
import { hideMenu, menuStore } from './menuRegistry';
import { suppressBrowserMenu } from './menuModel';

/**
 * Mounted once. Shows whatever `showMenu` asked for, and installs the app-wide rule: the browser's own right-click menu never appears,
 * except in text fields (so copy / paste / spell check still work there). Where nothing has a menu of its own the click does nothing.
 */
export function MenuHost() {
  const m = useSelector(menuStore, (s) => s);
  useEffect(() => {
    const on = (e: MouseEvent) => void suppressBrowserMenu(e);
    // bubble phase on the window: every handler lower down has had its say first
    window.addEventListener('contextmenu', on);
    return () => window.removeEventListener('contextmenu', on);
  }, []);
  if (!m || (m.doc && m.doc !== document)) return null; // a menu opened in a pop-out window is shown there (PopoutMenuHost)
  return <MenuPopup key={m.seq} x={m.x} y={m.y} items={m.items} title={m.title} onClose={hideMenu} />;
}

/** Inside a pop-out window: shows the menus that were opened from that window's own document. */
export function PopoutMenuHost({ doc }: { doc: Document }) {
  const m = useSelector(menuStore, (s) => s);
  useEffect(() => {
    const win = doc.defaultView;
    if (!win) return;
    const on = (e: MouseEvent) => void suppressBrowserMenu(e);
    win.addEventListener('contextmenu', on);
    return () => win.removeEventListener('contextmenu', on);
  }, [doc]);
  if (!m || m.doc !== doc) return null;
  return <MenuPopup key={m.seq} x={m.x} y={m.y} items={m.items} title={m.title} onClose={hideMenu} />;
}
