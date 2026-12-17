/**
 * Displays for the Output windows (Send to > Display). Pure helpers, so they can be tested without Electron:
 * which popup names are output windows, how the features string of `window.open` picks a display and full screen,
 * the list the display picker shows, and the options of the "Identify" number windows.
 */

/** The frame names of an output window: the old single one and one per Output (`rsmps-output-1` .. `-8`), and one per wired Screen Wall screen (`rsmps-wall-1` .. `-8`). */
export const OUTPUT_FRAME = /^rsmps-(?:output(?:-[1-8])?|wall-[1-8])$/;
export const isOutputFrame = (name) => OUTPUT_FRAME.test(String(name ?? ''));

/**
 * The frame names of popped-out windows that follow the main window: the four side panels, the Viewer and the Speed panel.
 * (Their window is a child of the main window, so it stays above it.)
 */
export const PANEL_FRAME = /^(?:rsmps-panel-(?:media|inspector|outputs|data|viewer)|rsmps-speed)$/;
export const isPanelFrame = (name) => PANEL_FRAME.test(String(name ?? ''));

/** `display=auto|N` and `fs=1` out of a `window.open` features string. N counts from 1 in the order of the display list. */
export function parseFeatures(features) {
  const f = String(features ?? '');
  const d = /(?:^|,)\s*display=(auto|\d{1,2})(?=,|$)/.exec(f)?.[1] ?? 'auto';
  return { display: d === 'auto' ? 'auto' : Number(d), fs: /(?:^|,)\s*fs=1(?=,|$)/.test(f) };
}

/** What the display picker lists: [{ index (from 1), label, width, height, primary }]. */
export function listDisplays(displays, primaryId) {
  return displays.map((d, i) => {
    const b = d.bounds ?? { width: 0, height: 0 };
    const name = typeof d.label === 'string' && d.label.trim() ? d.label.trim().slice(0, 60) : '';
    const size = `${b.width}x${b.height}`;
    const primary = d.id === primaryId;
    return { index: i + 1, label: `${name || `Display ${i + 1}`} (${size})${primary ? ', main' : ''}`, width: b.width, height: b.height, primary };
  });
}

/** The display a features string asks for: `auto` = the first one that is not `current` (the main window's), else `current`. */
export function pickDisplay(want, displays, current) {
  if (want === 'auto') return displays.find((x) => x.id !== current.id) ?? current;
  return displays[want - 1] ?? current;
}

/** BrowserWindow options of an output window. `fs=1`: borderless full screen on that display; otherwise the normal window on it. */
export function outputWindowOptions(features, displays, current) {
  const { display, fs } = parseFeatures(features);
  const d = pickDisplay(display, displays, current);
  const base = { autoHideMenuBar: true, backgroundColor: '#000000', title: 'RSMPS Output', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } };
  if (fs) {
    const b = d.bounds;
    return { ...base, x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true, frame: false, minWidth: 320, minHeight: 200 };
  }
  const b = d.workArea;
  return { ...base, x: b.x + 40, y: b.y + 40, width: Math.max(320, Math.min(1280, b.width - 80)), height: Math.max(200, Math.min(720, b.height - 80)), minWidth: 320, minHeight: 200 };
}

/** The small see-through window that shows a display's number for a moment. */
export function identifyOptions(display) {
  const b = display.bounds;
  const size = Math.max(120, Math.min(360, Math.round(Math.min(b.width, b.height) / 3)));
  return {
    x: Math.round(b.x + (b.width - size) / 2),
    y: Math.round(b.y + (b.height - size) / 2),
    width: size,
    height: size,
    frame: false,
    transparent: true,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  };
}

/** The page of an identify window: a big number on a dark rounded square. */
export const identifyHtml = (n) =>
  `<!doctype html><meta charset="utf-8"><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:rgba(0,0,0,.78);border-radius:24px;color:#fff;font-family:system-ui,sans-serif;font-weight:700;font-size:min(70vh,70vw);user-select:none">${Math.max(0, Math.floor(Number(n) || 0))}`;
