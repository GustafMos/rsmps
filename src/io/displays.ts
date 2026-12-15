/**
 * The displays an Output window can open on (Send to > Display).
 *
 * Desktop app: the main process lists them (`app://rsmps/__rsmps/displays`) and opens the window borderless full screen on the chosen
 * one. Browser: when the Window Management API exists (`getScreenDetails`) and the user has allowed it, the real screens are listed and the
 * popup is placed on the chosen one (`left` / `top`); the permission is asked only on the user's click on the picker. Otherwise the list is
 * empty and the picker offers Auto / 1 / 2 / 3.
 */
import { desktopUrl, isDesktop } from './desktop';

export interface DisplayInfo {
  /** From 1, the order of the list. The picker value and the `display=N` of the popup. */
  index: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
  /** Browser only: where the screen starts, so the popup can open on it. */
  left?: number;
  top?: number;
}

type FetchLike = (url: string, init?: { method?: string }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** The list the desktop app sends, cleaned. */
export function parseDisplayList(raw: unknown): DisplayInfo[] {
  const list = (raw as { displays?: unknown } | null)?.displays;
  if (!Array.isArray(list)) return [];
  const out: DisplayInfo[] = [];
  for (const r of list.slice(0, 16)) {
    const d = r as Partial<DisplayInfo> | null;
    if (!d || typeof d !== 'object') continue;
    const w = Number(d.width);
    const h = Number(d.height);
    out.push({ index: out.length + 1, label: typeof d.label === 'string' && d.label ? d.label.slice(0, 80) : `Display ${out.length + 1}`, width: Number.isFinite(w) ? w : 0, height: Number.isFinite(h) ? h : 0, primary: d.primary === true });
  }
  return out;
}

export async function listDesktopDisplays(fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<DisplayInfo[]> {
  if (!isDesktop()) return [];
  try {
    const r = await fetchFn(desktopUrl('displays'));
    return r.ok ? parseDisplayList(await r.json()) : [];
  } catch {
    return [];
  }
}

/** Desktop app: every display shows its number for 3 seconds. */
export async function identifyDesktopDisplays(fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<void> {
  if (!isDesktop()) return;
  try {
    await fetchFn(desktopUrl('displays/identify'), { method: 'POST' });
  } catch {
    /* nothing to show */
  }
}

interface ScreenLike {
  left: number;
  top: number;
  width: number;
  height: number;
  label?: string;
  isPrimary?: boolean;
}
interface ScreenDetailsLike {
  screens: ScreenLike[];
}
type WindowWithScreens = { getScreenDetails?: () => Promise<ScreenDetailsLike> };

/** Does this browser have the Window Management API at all? */
export const canListScreens = (w: WindowWithScreens | undefined = typeof window === 'undefined' ? undefined : (window as unknown as WindowWithScreens)): boolean => !!w && typeof w.getScreenDetails === 'function';

export function screensToList(screens: readonly ScreenLike[]): DisplayInfo[] {
  return screens.slice(0, 16).map((s, i) => ({
    index: i + 1,
    label: `${s.label && s.label.trim() ? s.label.trim().slice(0, 60) : `Display ${i + 1}`} (${s.width}x${s.height})${s.isPrimary ? ', main' : ''}`,
    width: s.width,
    height: s.height,
    primary: s.isPrimary === true,
    left: s.left,
    top: s.top,
  }));
}

/** Has the user already allowed Window Management for this site? (No prompt.) */
export async function screensAllowed(nav: { permissions?: { query(d: { name: string }): Promise<{ state: string }> } } | undefined = typeof navigator === 'undefined' ? undefined : (navigator as never)): Promise<boolean> {
  try {
    return (await nav?.permissions?.query({ name: 'window-management' }))?.state === 'granted';
  } catch {
    return false;
  }
}

/**
 * The browser's real screens. `ask` false: only when the permission is already given (never prompts). `ask` true: this is the user's click on
 * the picker, so the browser may prompt. Returns [] when the API is missing, refused or not asked yet.
 */
export async function listBrowserScreens(ask: boolean, w: WindowWithScreens | undefined = typeof window === 'undefined' ? undefined : (window as unknown as WindowWithScreens)): Promise<DisplayInfo[]> {
  if (!w || typeof w.getScreenDetails !== 'function') return [];
  if (!ask && !(await screensAllowed())) return [];
  try {
    return screensToList((await w.getScreenDetails()).screens);
  } catch {
    return []; // refused
  }
}
