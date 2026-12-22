/**
 * The top bar's menus in the packaged desktop app. Pure, so it can be tested.
 *  - what the system menu bar had is added to the app's own File and View (Windows and Linux hide that bar);
 *  - the menus as a plain model for the macOS system menu bar (desktop/menu.mjs), and running one of its items by id.
 */
import { DesktopClient, isDesktop, type WindowAction } from '../../io/desktop';
import type { MenuItem } from '../components/Menu';
import { isTypingTarget } from '../lib/drag';

export const DOCS_URL = 'https://github.com/GustafMos/rsmps#readme';
export const SOURCE_URL = 'https://github.com/GustafMos/rsmps';

export interface DesktopMenuEnv {
  openPhoneLink: () => void;
  desktop?: boolean;
  /** `navigator.platform`: the shortcut labels differ between systems. */
  platform?: string;
  run?: (action: WindowAction) => void;
  open?: (url: string) => void;
}

/** The accelerators of the main process's menu roles (desktop/main.mjs), as labels. */
function keysFor(platform: string) {
  const mac = /^Mac/.test(platform);
  return {
    fullscreen: mac ? 'Ctrl+Cmd+F' : 'F11',
    devtools: mac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
    quit: /^Win/.test(platform) ? undefined : 'Ctrl+Q', // Windows has no quit key of its own (Alt+F4 closes the window)
  };
}

/** File and View as the top bar shows them. In the web version they come back as given. */
export function withDesktopItems(file: MenuItem[], panels: MenuItem[], env: DesktopMenuEnv): { file: MenuItem[]; view: MenuItem[] } {
  if (!(env.desktop ?? isDesktop())) return { file, view: panels };
  const run = env.run ?? ((action: WindowAction) => void new DesktopClient().windowAction(action).catch(() => undefined));
  const open = env.open ?? ((url: string) => void window.open(url, '_blank', 'noopener'));
  const keys = keysFor(env.platform ?? navigator.platform);
  const help: MenuItem[] = [
    { label: 'Documentation', onClick: () => open(DOCS_URL), systemMenu: false },
    { label: 'Source code', onClick: () => open(SOURCE_URL), systemMenu: false },
  ];
  const out: MenuItem[] = [];
  for (const it of file) {
    out.push(it.label === 'Help' && it.items ? { ...it, items: [...it.items, ...help] } : it);
    if (it.label === 'Settings…') out.push({ label: 'Phone link…', onClick: env.openPhoneLink });
  }
  out.push({ sep: true }, { label: 'Quit RSMPS', onClick: () => run('quit'), shortcut: keys.quit, systemMenu: false });
  const win = (label: string, action: WindowAction, shortcut: string): MenuItem => ({ label, shortcut, onClick: () => run(action), systemMenu: false });
  const view: MenuItem[] = [
    ...panels,
    ...(panels.length ? [{ sep: true }] : []),
    win('Zoom in', 'zoomIn', 'Ctrl++'),
    win('Zoom out', 'zoomOut', 'Ctrl+-'),
    win('Actual size', 'zoomReset', 'Ctrl+0'),
    win('Full screen', 'fullscreen', keys.fullscreen),
    { sep: true, systemMenu: false },
    win('Reload', 'reload', 'Ctrl+R'),
    win('Developer tools', 'devtools', keys.devtools),
  ];
  return { file: out, view };
}

export interface SystemMenuItem {
  type: 'item' | 'sep' | 'head';
  id?: string;
  label?: string;
  enabled?: boolean;
  checked?: boolean;
  items?: SystemMenuItem[];
}

export interface TopMenu {
  label: string;
  items: MenuItem[];
}

/** The model for the system menu bar, and the item behind each id. An id is the label path ("File/Save…"). */
export function systemMenuModel(menus: TopMenu[]): { model: { menus: { label: string; items: SystemMenuItem[] }[] }; index: Map<string, MenuItem> } {
  const index = new Map<string, MenuItem>();
  const used = new Set<string>();
  const unique = (base: string) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base} (${n})`;
    used.add(id);
    return id;
  };
  const walk = (items: MenuItem[], path: string): SystemMenuItem[] => {
    const out: SystemMenuItem[] = [];
    for (const it of items) {
      if (it.systemMenu === false) continue;
      if (it.sep) {
        if (out.length && out[out.length - 1]!.type !== 'sep') out.push({ type: 'sep' });
        continue;
      }
      const label = it.head ?? it.label ?? '';
      const id = unique(`${path}/${label}`);
      if (it.head !== undefined) out.push({ type: 'head', id, label, enabled: false });
      else {
        index.set(id, it);
        out.push({ type: 'item', id, label, enabled: !it.disabled, ...(it.checked === undefined ? {} : { checked: it.checked }), ...(it.items ? { items: walk(it.items, id) } : {}) });
      }
    }
    if (out[out.length - 1]?.type === 'sep') out.pop();
    return out;
  };
  return { model: { menus: menus.map((m) => ({ label: m.label, items: walk(m.items, m.label) })) }, index };
}

/** The standard Edit commands (desktop/menu.mjs gives them their Cmd keys and runs the system's command when this says no). */
const TEXT_COMMANDS = new Set(['Edit/Undo', 'Edit/Redo', 'Edit/Cut', 'Edit/Copy', 'Edit/Paste', 'Edit/Select all']);

/** True when an Edit command belongs to the text the user is working with, not to the nodes. */
function textHasIt(doc: Document): boolean {
  if (isTypingTarget(doc.activeElement) || doc.querySelector('.rs-dlg')) return true; // the page's own keys are off there too
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed) return false;
  const node = sel.anchorNode;
  const el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement);
  return !!el?.closest('[role="dialog"]');
}

/** A click in the system menu bar. True when handled here. */
export function runSystemMenuItem(index: Map<string, MenuItem>, id: string, doc: Document = document): boolean {
  if (TEXT_COMMANDS.has(id) && textHasIt(doc)) return false;
  const item = index.get(id);
  if (!item?.onClick || item.disabled) return false;
  item.onClick();
  return true;
}
