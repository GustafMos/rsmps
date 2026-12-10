/**
 * The pure part of the shared context menu: where it opens, how the keys move through it, and which places keep the browser's own menu.
 * No React or DOM state here, so the tests run it directly.
 */

import type { MenuItem } from '../components/Menu';

/** The node-specific one-step setups, folded into ONE row ("Set up in one step…"): a submenu on desktop, a second page on a phone. No setups, no row. */
export function setupRow(setups: MenuItem[], label = 'Set up in one step…'): MenuItem[] {
  const real = setups.filter((it, i, a) => !(it.sep && (i === 0 || i === a.length - 1 || a[i - 1]!.sep)));
  return real.length ? [{ sep: true }, { label, icon: 'plus', page: true, items: real }] : [];
}

export interface MenuRow {
  sep?: boolean;
  head?: string;
  disabled?: boolean;
}

/** Where a menu of this size opens so it stays fully on screen (8 px margin). A menu near the right or bottom edge flips to the other side of the click. */
export function placeMenu(at: { x: number; y: number }, size: { w: number; h: number }, view: { w: number; h: number }, margin = 8): { x: number; y: number } {
  let x = at.x;
  let y = at.y;
  if (x + size.w > view.w - margin) x = at.x - size.w;
  if (y + size.h > view.h - margin) y = at.y - size.h;
  return { x: Math.max(margin, Math.min(x, view.w - size.w - margin)), y: Math.max(margin, Math.min(y, view.h - size.h - margin)) };
}

/** A submenu opens beside its row: on the right, or on the left when there is no room. */
export function placeSubmenu(row: { left: number; right: number; top: number }, size: { w: number; h: number }, view: { w: number; h: number }, margin = 8): { x: number; y: number } {
  const x = row.right + size.w + margin <= view.w ? row.right - 2 : Math.max(margin, row.left - size.w + 2);
  return { x, y: Math.max(margin, Math.min(row.top - 4, view.h - size.h - margin)) };
}

/** Rows a key can land on: not separators, not headings. Disabled rows can be reached (so their reason can be read) but not run. */
export const isStop = (r: MenuRow): boolean => !r.sep && !r.head;

/** The next row for Up (-1) or Down (+1), wrapping round. -1 as `from` means nothing is highlighted yet. */
export function stepIndex(rows: readonly MenuRow[], from: number, dir: 1 | -1): number {
  const n = rows.length;
  if (!n) return -1;
  let i = from;
  for (let k = 0; k < n; k++) {
    i = i < 0 ? (dir === 1 ? 0 : n - 1) : (i + dir + n) % n;
    if (isStop(rows[i]!)) return i;
  }
  return -1;
}

export const firstIndex = (rows: readonly MenuRow[]): number => rows.findIndex(isStop);
export function lastIndex(rows: readonly MenuRow[]): number {
  for (let i = rows.length - 1; i >= 0; i--) if (isStop(rows[i]!)) return i;
  return -1;
}

export type MenuKeyAction =
  | { kind: 'move'; to: number }
  | { kind: 'run'; index: number }
  | { kind: 'open'; index: number }
  | { kind: 'close-sub' }
  | { kind: 'close' }
  | { kind: 'none' };

/** What a key does in a menu. `hasSub(i)` says whether row i opens a submenu; `inSub` is true inside a submenu (Left closes it). */
export function menuKey(key: string, rows: readonly MenuRow[], active: number, hasSub: (i: number) => boolean, inSub = false): MenuKeyAction {
  switch (key) {
    case 'ArrowDown':
      return { kind: 'move', to: stepIndex(rows, active, 1) };
    case 'ArrowUp':
      return { kind: 'move', to: stepIndex(rows, active, -1) };
    case 'Home':
      return { kind: 'move', to: firstIndex(rows) };
    case 'End':
      return { kind: 'move', to: lastIndex(rows) };
    case 'ArrowRight':
      return active >= 0 && hasSub(active) && !rows[active]!.disabled ? { kind: 'open', index: active } : { kind: 'none' };
    case 'ArrowLeft':
      return inSub ? { kind: 'close-sub' } : { kind: 'none' };
    case 'Enter':
    case ' ':
      if (active < 0 || !rows[active] || !isStop(rows[active]!) || rows[active]!.disabled) return { kind: 'none' };
      return hasSub(active) ? { kind: 'open', index: active } : { kind: 'run', index: active };
    case 'Escape':
    case 'Tab':
      return { kind: 'close' };
    default:
      return { kind: 'none' };
  }
}

/** True for places that keep the browser's own menu, so copy / paste / spell check work: text boxes and editable text. */
export function keepsBrowserMenu(el: Element | null): boolean {
  if (!el || typeof (el as HTMLElement).closest !== 'function') return false;
  const t = el.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (!t) return false;
  if (t.tagName === 'INPUT') {
    const type = ((t as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'reset', 'submit'].includes(type);
  }
  return true;
}

/** Window-level rule: stop the browser's menu everywhere except in text fields. Returns true when it stopped it. */
export function suppressBrowserMenu(e: Pick<Event, 'target' | 'preventDefault'>): boolean {
  if (keepsBrowserMenu(e.target as Element | null)) return false;
  e.preventDefault();
  return true;
}
