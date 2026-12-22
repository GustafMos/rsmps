import { useEffect, useRef, useState } from 'react';
import { DesktopClient, isDesktop } from '../../io/desktop';
import type { MenuItem } from '../components/Menu';
import { runSystemMenuItem, systemMenuModel, type TopMenu } from './desktopMenu';

/**
 * macOS desktop app: keep the system menu bar showing these menus. True once it does, so the top bar can hide its own buttons;
 * false in the web version, on Windows and Linux, and whenever handing them over fails.
 */
export function useSystemMenu(menus: TopMenu[]): boolean {
  const [native, setNative] = useState(false);
  const index = useRef(new Map<string, MenuItem>());
  const last = useRef('');
  const never = useRef(false);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!isDesktop()) return;
    const w = window as Window & { __rsmpsMenu?: (id: string) => boolean };
    // left in place when the top bar goes (a very narrow window), so the system menu's items keep working
    w.__rsmpsMenu = (id) => runSystemMenuItem(index.current, id);
  }, []);
  // after every render: the items (and what they close over) are new each time, the JSON only now and then
  useEffect(() => {
    if (!isDesktop() || never.current) return;
    const built = systemMenuModel(menus);
    index.current = built.index;
    const body = JSON.stringify(built.model);
    if (body === last.current) return;
    last.current = body;
    queue.current = queue.current.then(() =>
      new DesktopClient().setMenu(body).then(
        (ok) => {
          never.current = !ok; // no system bar to fill on this system
          setNative(ok);
        },
        () => {
          last.current = ''; // try again at the next change
          setNative(false);
        },
      ),
    );
  });
  return native;
}
