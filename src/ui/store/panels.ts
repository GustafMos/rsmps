/**
 * Where the three side panels (Media, Inspector, Outputs) live: which side, open or closed, and whether one is popped out into its own
 * window. Remembered per user in localStorage, never saved with a project. Pure functions first (tested without a DOM), the store and
 * the pop-out window bookkeeping below.
 *
 * Top to bottom in a column the order is always Media, Inspector, Outputs; `split` holds each panel's share of its column's height
 * (only the ratio between neighbours matters, so it works for any combination of panels in a column).
 */
import { createStore, useSelector } from './createStore';
import { openNormalWindow, openWindow, type OpenedWindow, type WindowRequest } from '../panels/popupWindow';

export type PanelId = 'media' | 'inspector' | 'outputs' | 'data' | 'layers';
export type PanelSide = 'left' | 'right';
export const PANEL_IDS: readonly PanelId[] = ['media', 'inspector', 'outputs', 'data', 'layers'];
export const PANEL_TITLES: Record<PanelId, string> = { media: 'Media', inspector: 'Inspector', outputs: 'Outputs', data: 'Data', layers: 'Layers' };
/** Everything that can be shown in a window of its own: the four side panels and the Viewer (which never sits in a column or the rail). */
export type PopId = PanelId | 'viewer';
export const POP_TITLES: Record<PopId, string> = { ...PANEL_TITLES, viewer: 'Viewer' };

export interface PanelState {
  side: PanelSide;
  open: boolean;
  /** Shown in its own window instead of in a column (only meaningful while open). */
  popped: boolean;
}
export interface PopBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PanelLayout {
  panels: Record<PanelId, PanelState>;
  /** Share of the column height each panel gets (relative weights). */
  split: Record<PanelId, number>;
  /** The Viewer is shown in its own window instead of in the middle of the main window. */
  viewerPopped: boolean;
  /** Where each pop-out window was last (size and position). */
  bounds: Partial<Record<PopId, PopBounds>>;
}

export const PANELS_KEY = 'rsmps.ui.panels';
const MEDIA_KEY = 'rsmps.ui.media';
const PREFS_KEY = 'rsmps.ui.prefs';
export const MIN_SHARE = 0.12;

export function defaultLayout(): PanelLayout {
  return {
    panels: {
      media: { side: 'left', open: true, popped: false },
      inspector: { side: 'right', open: true, popped: false },
      outputs: { side: 'right', open: true, popped: false },
      data: { side: 'right', open: false, popped: false }, // opened from View > Panels or a node's "Show its data"
      layers: { side: 'right', open: false, popped: false }, // opened from View > Panels or a Stack's "Open layers"
    },
    split: { media: 1, inspector: 0.7, outputs: 0.3, data: 1, layers: 1 },
    viewerPopped: false,
    bounds: {},
  };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Make any parsed JSON into a valid layout; whatever is odd falls back to the default. */
export function sanitizeLayout(raw: unknown): PanelLayout {
  const d = defaultLayout();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as { panels?: Record<string, Partial<PanelState>>; split?: Record<string, unknown>; bounds?: Record<string, Partial<PopBounds>>; viewerPopped?: unknown };
  d.viewerPopped = r.viewerPopped === true;
  for (const id of PANEL_IDS) {
    const p = r.panels?.[id];
    if (p && typeof p === 'object') {
      const open = typeof p.open === 'boolean' ? p.open : d.panels[id].open;
      d.panels[id] = {
        side: p.side === 'left' || p.side === 'right' ? p.side : d.panels[id].side,
        open,
        popped: open && p.popped === true,
      };
    }
    const s = r.split?.[id];
    if (num(s) && s > 0 && s < 100) d.split[id] = s;
  }
  for (const id of [...PANEL_IDS, 'viewer'] as PopId[]) {
    const b = r.bounds?.[id];
    if (b && num(b.x) && num(b.y) && num(b.w) && num(b.h) && b.w >= 200 && b.h >= 120 && b.w < 10000 && b.h < 10000) d.bounds[id] = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
  }
  return d;
}

/**
 * Read the saved layout. With nothing saved yet, start from the old choices so nobody's layout changes: the media panel folded to its
 * rail (`collapsed`, or the even older `leftOpen: false`) and the hidden inspector (`rightOpen: false`).
 */
export function loadPanels(read: (k: string) => string | null): PanelLayout {
  let raw: string | null = null;
  try {
    raw = read(PANELS_KEY);
  } catch {
    /* storage unavailable */
  }
  if (raw) {
    try {
      return sanitizeLayout(JSON.parse(raw));
    } catch {
      /* damaged: start over from the defaults below */
    }
  }
  const d = defaultLayout();
  try {
    const media = JSON.parse(read(MEDIA_KEY) ?? 'null') as { collapsed?: unknown } | null;
    const prefs = JSON.parse(read(PREFS_KEY) ?? 'null') as { leftOpen?: unknown; rightOpen?: unknown } | null;
    if (media?.collapsed === true || (!media && prefs?.leftOpen === false)) d.panels.media.open = false;
    if (prefs?.rightOpen === false) d.panels.inspector.open = false;
  } catch {
    /* damaged: defaults */
  }
  return d;
}

/** The panels shown in a column, top to bottom: docked there, open and not in their own window. */
export function columnPanels(l: PanelLayout, side: PanelSide): PanelId[] {
  return PANEL_IDS.filter((id) => l.panels[id].side === side && l.panels[id].open && !l.panels[id].popped);
}

/** The slim media rail shows while Media is closed on the left. */
export function showsRail(l: PanelLayout): boolean {
  const m = l.panels.media;
  return m.side === 'left' && !m.open;
}

/**
 * The panels that were closed (not popped out) on a side and have no other way back on screen: they get a visible "show again" button
 * there. Data and Layers are left out too (they are opened on purpose). Media folded on the left is left out, its rail already is that button.
 */
export function closedPanels(l: PanelLayout, side: PanelSide): PanelId[] {
  return PANEL_IDS.filter((id) => l.panels[id].side === side && !l.panels[id].open && id !== 'data' && id !== 'layers' && !(id === 'media' && side === 'left'));
}

/** Move the divider between two stacked panels: `frac` is the share (0..1) of their joint height the upper one gets. */
export function splitBetween(l: PanelLayout, upper: PanelId, lower: PanelId, frac: number): PanelLayout {
  const total = l.split[upper] + l.split[lower];
  const f = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, frac));
  return { ...l, split: { ...l.split, [upper]: total * f, [lower]: total * (1 - f) } };
}

/* ------------------------------------------------------------------ store */

function persist(l: PanelLayout): void {
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify(l));
  } catch {
    /* lasts for this session only */
  }
}

export const panelsStore = createStore<PanelLayout>(
  loadPanels((k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  }),
);

export function usePanels<T>(selector: (s: PanelLayout) => T, isEqual?: (a: T, b: T) => boolean): T {
  return useSelector(panelsStore, selector, isEqual);
}

function update(fn: (l: PanelLayout) => PanelLayout): void {
  const prev = panelsStore.get();
  const next = fn(prev);
  if (next === prev) return;
  panelsStore.set(next);
  persist(next);
}
const patchPanel = (l: PanelLayout, id: PanelId, p: Partial<PanelState>): PanelLayout => ({ ...l, panels: { ...l.panels, [id]: { ...l.panels[id], ...p } } });

/** Open a panel (docked) or close it. Closing a panel that is in its own window closes the window. */
export function setPanelOpen(id: PanelId, open: boolean): void {
  const cur = panelsStore.get().panels[id];
  if (cur.open === open && (open || !cur.popped)) return;
  if (!open) closePopup(id);
  update((l) => patchPanel(l, id, open ? { open: true } : { open: false, popped: false }));
}
export function togglePanel(id: PanelId): void {
  setPanelOpen(id, !panelsStore.get().panels[id].open);
}
/** Dock a panel on the other side. A panel in its own window comes back into the main window there. */
export function movePanel(id: PanelId, side: PanelSide): void {
  closePopup(id);
  update((l) => patchPanel(l, id, { side, open: true, popped: false }));
}
/** Put a popped-out panel back in its column. */
export function dockBack(id: PopId): void {
  closePopup(id);
  if (id === 'viewer') update((l) => (l.viewerPopped ? { ...l, viewerPopped: false } : l));
  else update((l) => (l.panels[id].popped ? patchPanel(l, id, { popped: false, open: true }) : l));
}
export function setSplit(upper: PanelId, lower: PanelId, frac: number): void {
  update((l) => splitBetween(l, upper, lower, frac));
}
export function resetSplit(upper: PanelId, lower: PanelId): void {
  const d = defaultLayout().split;
  update((l) => ({ ...l, split: { ...l.split, [upper]: d[upper], [lower]: d[lower] } }));
}
export function setBounds(id: PopId, b: PopBounds): void {
  const cur = panelsStore.get().bounds[id];
  if (cur && cur.x === b.x && cur.y === b.y && cur.w === b.w && cur.h === b.h) return;
  update((l) => ({ ...l, bounds: { ...l.bounds, [id]: b } }));
}
/** Defaults for everything: all panels docked back where they started and every pop-out window closed. */
export function resetPanelLayout(): void {
  for (const id of [...PANEL_IDS, 'viewer'] as PopId[]) closePopup(id);
  update(() => defaultLayout());
}

/* ------------------------------------------------------------ pop-out windows */

const popups = new Map<PopId, Window>();
const popupInfo = new Map<PopId, { onTop: boolean; note: string | null }>();
let unloading = false;
/** True once the main window started closing: a pop-out that goes away then keeps its place for the next start. */
export const isUnloading = (): boolean => unloading;
const DEFAULT_SIZE: Record<PopId, { w: number; h: number }> = { media: { w: 360, h: 720 }, inspector: { w: 380, h: 720 }, outputs: { w: 380, h: 420 }, data: { w: 520, h: 520 }, layers: { w: 360, h: 640 }, viewer: { w: 960, h: 600 } };

export const popupName = (id: PopId) => `rsmps-panel-${id}`;

/** The open window of a popped-out panel, if it still exists. */
export function getPopup(id: PopId): Window | null {
  const w = popups.get(id);
  if (w && w.closed) {
    popups.delete(id);
    popupInfo.delete(id);
  }
  return popups.get(id) ?? null;
}

/** Whether the panel's window is the on-top (Picture-in-Picture) kind, and what to tell the user about its place. */
export function getPopupInfo(id: PopId): { onTop: boolean; note: string | null } {
  return popupInfo.get(id) ?? { onTop: false, note: null };
}

function closePopup(id: PopId): void {
  const w = popups.get(id);
  popups.delete(id);
  popupInfo.delete(id);
  try {
    if (w && !w.closed) w.close();
  } catch {
    /* already gone */
  }
}

function requestFor(id: PopId): WindowRequest {
  const b = panelsStore.get().bounds[id];
  const size = DEFAULT_SIZE[id];
  const w = b?.w ?? size.w;
  const h = b?.h ?? size.h;
  return {
    name: popupName(id),
    width: w,
    height: h,
    left: b?.x ?? Math.max(0, window.screenX + Math.max(40, window.outerWidth - w - 60)),
    top: b?.y ?? Math.max(0, window.screenY + 90),
  };
}

function keep(id: PopId, o: OpenedWindow): Window {
  popups.set(id, o.win);
  popupInfo.set(id, { onTop: o.onTop, note: o.note });
  return o.win;
}

/** An ordinary pop-up for a panel, at once (no click needed in the desktop app; in a browser a blocked pop-up gives null). Used to reopen at app start. */
export function openPopupWindow(id: PopId): Window | null {
  const existing = getPopup(id);
  if (existing) return existing;
  const o = openNormalWindow(requestFor(id));
  return o ? keep(id, o) : null;
}

export const POPUP_BLOCKED = 'The panel window was blocked. Allow pop-ups for this site (the icon at the right of the address bar), then try again.';

/** Move a panel into its own window, on top of the main window where the browser can (see popupWindow.ts). Call it inside the click. `notify` hears about a blocked pop-up. */
export async function popOut(id: PopId, notify?: (message: string, kind: 'error') => void): Promise<boolean> {
  if (!getPopup(id)) {
    const o = await openWindow(requestFor(id));
    if (!o) {
      notify?.(POPUP_BLOCKED, 'error');
      return false;
    }
    keep(id, o);
  }
  update((l) => (id === 'viewer' ? { ...l, viewerPopped: true } : patchPanel(l, id, { open: true, popped: true })));
  return true;
}

/** Close every pop-out window (the main window is closing or reloading). Their panels stay marked as popped to be reopened. */
export function closeAllPopups(): void {
  unloading = true; // a window that closes now was not closed by the user: its panel must not be docked back
  for (const id of [...popups.keys()]) closePopup(id);
}
