/** What the File menu needs to know about the live wallpaper: whether there is one here, and whether it runs. */
import { useEffect, useState } from 'react';
import { isDesktop } from '../../io/desktop';
import { onWallpaperChange, wallpaperState, type WallpaperState } from '../../io/wallpaper';

export function useWallpaper(): WallpaperState | null {
  const [state, setState] = useState<WallpaperState | null>(null);
  useEffect(() => {
    if (!isDesktop()) return;
    let gone = false;
    const later = new Set<ReturnType<typeof setTimeout>>();
    const look = () =>
      void wallpaperState().then((s) => {
        if (!gone) setState(s);
      });
    // the wallpaper is a process of its own: it takes a moment to start or to leave
    const soon = () => [0, 1000, 3000, 8000].forEach((ms) => later.add(setTimeout(look, ms)));
    look();
    const off = onWallpaperChange(soon);
    window.addEventListener('focus', look); // it may have been stopped from its tray icon meanwhile
    return () => {
      gone = true;
      off();
      window.removeEventListener('focus', look);
      later.forEach(clearTimeout);
    };
  }, []);
  return state;
}
