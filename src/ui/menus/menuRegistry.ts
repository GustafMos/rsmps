/**
 * The one way to open a context menu: `showMenu({ x, y }, items)`. The <MenuHost/> mounted once in the app shows it (a popup on desktop,
 * a bottom sheet on a phone). Only one menu is open at a time; opening another replaces it. `menuProps(items)` gives an element its
 * `onContextMenu` (right-click, and the touch long-press that sends the same event).
 */
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { MenuItem } from '../components/Menu';
import { createStore } from '../store/createStore';
import { keepsBrowserMenu } from './menuModel';

export interface ShownMenu {
  x: number;
  y: number;
  items: MenuItem[];
  title?: string;
  /** Bumped on every call so the same place twice still re-opens. */
  seq: number;
  /** The document of a pop-out window the menu was opened from (the menu shows there); absent for the main window. */
  doc?: Document;
}

export const menuStore = createStore<ShownMenu | null>(null);
let seq = 0;

export function showMenu(at: { x: number; y: number }, items: MenuItem[], title?: string, doc?: Document): void {
  const real = items.filter((it, i, a) => !(it.sep && (i === 0 || i === a.length - 1 || a[i - 1]!.sep)));
  if (!real.length) return;
  menuStore.set({ x: at.x, y: at.y, items: real, title, seq: ++seq, doc: doc && doc !== document ? doc : undefined });
}

export function hideMenu(): void {
  menuStore.set(null);
}

/** For `onContextMenu={menuProps(() => items)}`: stops the browser's menu and opens ours. Text fields keep the browser's menu. */
export function menuProps(getItems: (e: ReactMouseEvent) => MenuItem[] | null, title?: string): { onContextMenu: (e: ReactMouseEvent) => void } {
  return {
    onContextMenu: (e) => {
      if (keepsBrowserMenu(e.target as Element)) return;
      e.preventDefault();
      e.stopPropagation();
      const items = getItems(e);
      if (items) showMenu({ x: e.clientX, y: e.clientY }, items, title, (e.target as Element).ownerDocument);
    },
  };
}
