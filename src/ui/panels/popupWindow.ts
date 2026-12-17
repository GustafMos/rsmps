import { isDesktop } from '../../io/desktop';

/**
 * Windows for popped-out panels, one place for all of them (the four panels and the Speed panel).
 *  - Desktop app: an ordinary pop-up; the app makes it a child of the main window, so it stays above it.
 *  - Chrome and Edge: the Document Picture-in-Picture window, which stays on top. The browser allows ONE such window at a time.
 *  - Anything else, or the one on-top window already used: an ordinary pop-up that can go behind the main window.
 */

/** The bit of the Document Picture-in-Picture API used here (not in lib.dom for every TypeScript version). */
interface DocumentPip {
  window: Window | null;
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}
const pipApi = (): DocumentPip | null => {
  if (typeof window === 'undefined') return null;
  const p = (window as unknown as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture;
  return p && typeof p.requestWindow === 'function' ? p : null;
};

export const NOTE_ONE_ON_TOP = 'The browser allows one window that stays on top. This one can go behind the main window.';
export const NOTE_NO_ON_TOP = 'This browser cannot keep the window on top of the main window. Chrome, Edge or the desktop app can.';

export interface WindowPlanInput {
  desktop: boolean;
  pipSupported: boolean;
  /** The browser's one on-top window is already used. */
  slotInUse: boolean;
}
export interface WindowPlan {
  kind: 'pip' | 'popup';
  /** What to tell the user in the window when it is an ordinary pop-up in a browser. */
  note: string | null;
}

/** Which kind of window to open. Pure. */
export function planWindow({ desktop, pipSupported, slotInUse }: WindowPlanInput): WindowPlan {
  if (desktop) return { kind: 'popup', note: null };
  if (!pipSupported) return { kind: 'popup', note: NOTE_NO_ON_TOP };
  if (slotInUse) return { kind: 'popup', note: NOTE_ONE_ON_TOP };
  return { kind: 'pip', note: null };
}

const currentInput = (): WindowPlanInput => {
  const p = pipApi();
  return { desktop: isDesktop(), pipSupported: !!p, slotInUse: !!p?.window && !p.window.closed };
};

/** The pop-out button's tooltip: what will happen. */
export function popOutHint(): string {
  const i = currentInput();
  if (i.desktop) return 'Open in its own window that stays on top of the app';
  if (!i.pipSupported) return `Open in its own window. ${NOTE_NO_ON_TOP}`;
  if (i.slotInUse) return `Open in its own window. ${NOTE_ONE_ON_TOP}`;
  return 'Open in its own window that stays on top';
}

export interface OpenedWindow {
  win: Window;
  /** True for the Picture-in-Picture window: it stays on top, but cannot be placed or its place remembered. */
  onTop: boolean;
  note: string | null;
}
export interface WindowRequest {
  /** Window name (the desktop app only allows its own names). */
  name: string;
  width: number;
  height: number;
  left: number;
  top: number;
}

/** An ordinary pop-up (synchronous; must run inside a click to be allowed in a browser). Null when blocked. */
export function openNormalWindow(r: WindowRequest, note: string | null = planWindow(currentInput()).note): OpenedWindow | null {
  let win: Window | null = null;
  try {
    win = window.open('', r.name, `popup=yes,width=${r.width},height=${r.height},left=${r.left},top=${r.top}`);
  } catch {
    win = null;
  }
  return win ? { win, onTop: false, note } : null;
}

/** A window for this name, on top when the browser can. Call it inside the click. Null when nothing could be opened. */
export async function openWindow(r: WindowRequest): Promise<OpenedWindow | null> {
  const plan = planWindow(currentInput());
  if (plan.kind === 'pip') {
    try {
      const win = await pipApi()!.requestWindow({ width: r.width, height: r.height });
      return { win, onTop: true, note: null };
    } catch {
      /* refused: an ordinary pop-up instead */
    }
  }
  return openNormalWindow(r, plan.note);
}
