/**
 * The window code shared by the windows the app opens on another display: the Output windows (store/output.ts) and the wired Screen Wall
 * windows (store/wallDisplays.ts). One place for: the pop-up features that pick a display (and borderless full screen in the desktop app),
 * opening the pop-up, and full screen by F or double-click.
 */
import { isDesktop } from '../../io/desktop';
import type { DisplayInfo } from '../../io/displays';

/** Where the display list came from: the desktop app, the browser's own screens, or nowhere (then the picker offers Auto / 1 / 2 / 3). */
export type DisplaysFrom = 'app' | 'browser' | 'none';

/** The `window.open` features for a window on `display` ('auto' or the number in the list): in the desktop app borderless full screen there (`fs=1`). */
export function popupFeatures(display: string, displays: readonly DisplayInfo[], from: DisplaysFrom, desktop: boolean = isDesktop()): string {
  let f = `popup=yes,width=1280,height=720,left=80,top=80,display=${display}`;
  if (from === 'browser' && displays.length) {
    const pick = display === 'auto' ? (displays.find((d) => !d.primary) ?? displays[0]) : displays[Number(display) - 1];
    if (pick && pick.left !== undefined && pick.top !== undefined) {
      f = `popup=yes,width=${Math.max(320, Math.min(1280, pick.width - 80))},height=${Math.max(200, Math.min(720, pick.height - 80))},left=${pick.left + 40},top=${pick.top + 40},display=${display}`;
    }
  }
  if (desktop) f += ',fs=1';
  return f;
}

/** Open the blank pop-up `name`. Null (and a message unless `quiet`) when the browser blocked it. */
export function openPopup(name: string, features: string, notify: (msg: string, kind: 'ok' | 'info' | 'error') => void, quiet: boolean, what = 'output'): Window | null {
  let w: Window | null = null;
  try {
    w = window.open('', name, features);
  } catch {
    w = null;
  }
  if (!w && !quiet) notify(`The ${what} window was blocked. Allow pop-ups for this site (the icon at the right of the address bar), then try again.`, 'error');
  return w;
}

/** Full screen on / off for a pop-up (F or double-click call this). */
export function toggleFullscreen(win: Window, notify: (msg: string, kind: 'ok' | 'info' | 'error') => void, what = 'output'): void {
  const el = win.document.documentElement;
  if (win.document.fullscreenElement) void win.document.exitFullscreen().catch(() => undefined);
  else void el.requestFullscreen().catch(() => notify(`Full screen was refused. Click inside the ${what} window and press F again.`, 'info'));
}
