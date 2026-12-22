/**
 * The application menu's pure parts: checking the menu model the page posts (macOS mirrors the app's own File / Edit / View
 * into the system bar, see src/ui/topbar/desktopMenu.ts), turning it into an Electron template, and the window actions of
 * the in-app menus. No Electron import, so it can be tested.
 */

export const MAX_MENU_BODY = 100_000;
const MAX_MENUS = 6;
const MAX_ITEMS = 400;
const MAX_DEPTH = 2; // menu (0) > its items (1) > a submenu's items (2)
const MAX_LABEL = 120;
const MAX_ID = 600;

/** A cleaned copy of the posted model `{menus:[{label, items}]}`, or null when it is not one or is too big. */
export function validModel(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.menus) || raw.menus.length > MAX_MENUS) return null;
  let count = 0;
  const items = (list, depth) => {
    if (!Array.isArray(list) || depth > MAX_DEPTH) return null;
    const out = [];
    for (const it of list) {
      if (++count > MAX_ITEMS || !it || typeof it !== 'object') return null;
      if (it.type === 'sep') {
        out.push({ type: 'sep' });
        continue;
      }
      if ((it.type !== 'item' && it.type !== 'head') || typeof it.label !== 'string' || typeof it.id !== 'string' || it.id.length > MAX_ID) return null;
      const clean = { type: it.type, id: it.id, label: it.label.slice(0, MAX_LABEL), enabled: it.enabled !== false };
      if (typeof it.checked === 'boolean') clean.checked = it.checked;
      if (it.items !== undefined) {
        const sub = items(it.items, depth + 1);
        if (!sub) return null;
        clean.items = sub;
      }
      out.push(clean);
    }
    return out;
  };
  const menus = [];
  for (const m of raw.menus) {
    if (!m || typeof m.label !== 'string') return null;
    const list = items(m.items, 1);
    if (!list) return null;
    menus.push({ label: m.label.slice(0, MAX_LABEL), items: list });
  }
  return { menus };
}

/** Page items that move to the app menu (the macOS place for them). */
const SETTINGS_ID = 'File/Settings…';

/** The standard Edit commands: they keep their Cmd keys so that text fields work, and ask the page first (`edit` below). */
export const EDIT_COMMANDS = [
  { label: 'Undo', accelerator: 'CmdOrCtrl+Z', method: 'undo' },
  { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', method: 'redo' },
  null,
  { label: 'Cut', accelerator: 'CmdOrCtrl+X', method: 'cut' },
  { label: 'Copy', accelerator: 'CmdOrCtrl+C', method: 'copy' },
  { label: 'Paste', accelerator: 'CmdOrCtrl+V', method: 'paste' },
  { label: 'Select all', accelerator: 'CmdOrCtrl+A', method: 'selectAll' },
];

/** No doubled or edge separators. */
const tidy = (list) => list.filter((it, i, a) => !(it.type === 'separator' && (i === 0 || i === a.length - 1 || a[i - 1].type === 'separator')));

/** Mirrored items. No accelerators: the page's own key handler owns them (and the user can change them). */
function native(list, run) {
  return tidy(
    list.map((it) => {
      if (it.type === 'sep') return { type: 'separator' };
      if (it.type === 'head') return { label: it.label, enabled: false };
      if (it.items) return { label: it.label, enabled: it.enabled, submenu: native(it.items, run) };
      return { label: it.label, enabled: it.enabled, ...(it.checked === undefined ? {} : { type: 'checkbox', checked: it.checked }), click: () => run(it.id) };
    }),
  );
}

/**
 * The macOS menu bar. With no model yet (start-up, reload, crash) it is the plain system menu.
 * `run(id)` runs a page item; `edit(id, method)` asks the page, then the focused text field.
 */
export function macTemplate({ model, appName, about, phone, reloadSafe, help, run, edit }) {
  const of = (label) => model?.menus.find((m) => m.label === label)?.items ?? [];
  const file = of('File');
  const settings = file.find((it) => it.id === SETTINGS_ID);
  const editIds = new Set(EDIT_COMMANDS.flatMap((c) => (c ? [`Edit/${c.label}`] : [])));
  const restOfEdit = native(of('Edit').filter((it) => !editIds.has(it.id)), run);
  const view = native(of('View'), run);
  return [
    {
      label: appName,
      submenu: [
        { label: 'About RSMPS', click: about },
        { type: 'separator' },
        ...(settings ? [{ label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => run(settings.id) }, { type: 'separator' }] : []),
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'File', submenu: model ? tidy([...native(file.filter((it) => it !== settings), run), { type: 'separator' }, { role: 'close' }]) : [{ role: 'close' }] },
    {
      label: 'Edit',
      submenu: model
        ? tidy([...EDIT_COMMANDS.map((c) => (c ? { label: c.label, accelerator: c.accelerator, click: () => edit(`Edit/${c.label}`, c.method) } : { type: 'separator' })), { type: 'separator' }, ...restOfEdit])
        : [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
    },
    {
      label: 'View',
      submenu: tidy([
        ...view,
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        ...(model ? [] : [{ label: 'Reload in safe mode (rendering paused)', click: reloadSafe }]), // the mirrored File menu has it
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ]),
    },
    phone,
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
    { role: 'help', submenu: help },
  ];
}

// ---- window actions of the in-app menus (POST __rsmps/window) --------------------------------------------------------------

export const WINDOW_ACTIONS = ['zoomIn', 'zoomOut', 'zoomReset', 'fullscreen', 'reload', 'devtools', 'quit'];
export const ZOOM_MIN = -3;
export const ZOOM_MAX = 3;

/** The Chromium zoom level after a zoom action (same 0.5 steps as Electron's own menu roles), kept in a usable range. */
export function nextZoom(level, action) {
  if (action === 'zoomReset') return 0;
  const step = action === 'zoomIn' ? 0.5 : -0.5;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, (Number.isFinite(level) ? level : 0) + step));
}
