// Web Page node in the desktop app: web pages drawn off screen, one hidden window per node.
//
// The window is a normal browser window that is never shown (`offscreen: true`): Chromium paints it into memory and main keeps the
// latest picture (BGRA, premultiplied alpha, so a transparent page really is transparent). The (sandboxed, preload-less) app page
// asks for it over `app://rsmps/__rsmps/webpage/*` (see main.mjs) and puts it on the graph as a picture. The page's sound is
// muted on the computer's speakers and handed to the app through tab capture (`getMediaSourceId`), so all sound travels on wires.
//
// Nothing here imports Electron: main.mjs passes what is needed in, so the rules (which addresses, which sizes, when a page is
// closed) can be tested.

export const MAX_PAGES = 8;
export const MAX_WIDTH = 3840;
export const MAX_HEIGHT = 2160;
/** A page that nobody has asked for within this time is closed (the node was deleted, the tab closed, the app page crashed). */
export const IDLE_MS = 10_000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The id of a page window, or null. */
export function validId(id) {
  return typeof id === 'string' && ID_RE.test(id) ? id : null;
}

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** Only http and https pages, with a host. Returns the cleaned address or null. */
export function validPageUrl(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text || text.length > 4000) return null;
  try {
    const u = new URL(text);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * The body of `webpage/open` -> `{ id, url, width, height, fps, transparent, css, zoom }`, or null when it is not well formed.
 * Sizes are capped at 3840 x 2160, the frame rate at 1 to 60, the zoom at 0.25 to 5, the custom CSS at 20 000 letters.
 */
export function validOpen(body) {
  if (!body || typeof body !== 'object') return null;
  const id = validId(body.id);
  const url = validPageUrl(body.url);
  if (!id || !url) return null;
  const zoom = Number(body.zoom);
  return {
    id,
    url,
    width: clampInt(body.width, 16, MAX_WIDTH, 1280),
    height: clampInt(body.height, 16, MAX_HEIGHT, 720),
    fps: clampInt(body.fps, 1, 60, 30),
    transparent: body.transparent !== false,
    css: typeof body.css === 'string' ? body.css.slice(0, 20_000) : '',
    zoom: Number.isFinite(zoom) ? Math.min(5, Math.max(0.25, zoom)) : 1,
  };
}

/** A plain browser name for the pages: the app's own and Electron's names are taken out, so a site treats it as an ordinary Chrome. */
export function plainUserAgent(ua) {
  return String(ua ?? '')
    .replace(/\s+(Electron|rsmps|RSMPS)\/\S+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** What a failed load means, in plain words (the codes are Chromium's net error numbers). */
export function loadErrorWords(code, description, url) {
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    host = '';
  }
  const where = host || 'that address';
  if (code === -105 || code === -137) return `The address ${where} could not be found. Check the spelling.`;
  if (code === -106 || code === -109 || code === -118 || code === -7) return `Could not reach ${where}. Check your internet connection.`;
  if (code === -102) return `${where} refused the connection.`;
  if (code <= -200 && code >= -299) return `The security certificate of ${where} is not valid, so the page was not opened.`;
  if (code === -324 || code === -101) return `${where} closed the connection without an answer.`;
  return `Could not open the page${description ? ` (${String(description).replace(/^ERR_/, '').toLowerCase().replace(/_/g, ' ')})` : ''}.`;
}

/**
 * The windows. `deps`: `{ BrowserWindow, getSession, getMain, now, log }`
 *  - `BrowserWindow`: Electron's class (or a stand-in in tests),
 *  - `getSession()`: the pages' own session (no permissions, see main.mjs),
 *  - `getMain()`: the web contents of the app window (it receives the page's sound),
 */
export function createWebPages(deps) {
  const { BrowserWindow, getSession, getMain, now = () => Date.now(), log = () => undefined } = deps;
  /** @type {Map<string, any>} */
  const pages = new Map();
  let timer = null;

  const touch = (p) => {
    p.seen = now();
  };

  function applyZoomAndCss(p) {
    const wc = p.win.webContents;
    if (wc.isDestroyed()) return;
    try {
      wc.setZoomFactor(p.opts.zoom);
    } catch {
      /* the page is going away */
    }
    // no scroll bars in the picture (a page can still scroll by itself); then the user's own style rules
    const css = `::-webkit-scrollbar { display: none; }\n${p.opts.css}`;
    void wc
      .insertCSS(css)
      .then((key) => {
        if (p.closed || wc.isDestroyed()) return;
        if (p.cssKey) void wc.removeInsertedCSS(p.cssKey).catch(() => undefined);
        p.cssKey = key;
      })
      .catch(() => undefined);
  }

  function start(p) {
    p.state = 'loading';
    p.error = '';
    p.win.webContents.loadURL(p.opts.url).catch(() => undefined); // a failure arrives as did-fail-load
  }

  function create(opts) {
    const win = new BrowserWindow({
      show: false,
      width: opts.width,
      height: opts.height,
      useContentSize: true,
      transparent: true,
      frame: false,
      focusable: false,
      skipTaskbar: true,
      webPreferences: {
        offscreen: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        session: getSession(),
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required', // an alert page plays its sound without anyone clicking in a window nobody sees
        spellcheck: false,
      },
    });
    const wc = win.webContents;
    const p = { id: opts.id, win, opts, frame: null, version: 0, state: 'loading', error: '', title: '', seen: now(), cssKey: '', closed: false };
    wc.setUserAgent(plainUserAgent(wc.getUserAgent()));
    wc.setAudioMuted(true); // never to the speakers: the sound goes to the graph through tab capture
    wc.setFrameRate(opts.fps);
    win.setBackgroundColor(opts.transparent ? '#00000000' : '#FFFFFFFF');
    wc.on('paint', (_e, _dirty, image) => {
      const size = image.getSize();
      if (!size.width || !size.height) return;
      p.frame = { data: image.toBitmap(), width: size.width, height: size.height };
      p.version++;
    });
    wc.on('did-finish-load', () => {
      if (p.state !== 'error') p.state = 'ready';
      applyZoomAndCss(p);
    });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: replaced by a newer load
      p.state = 'error';
      p.error = loadErrorWords(code, description, url || p.opts.url);
    });
    wc.on('page-title-updated', (_e, title) => {
      p.title = String(title ?? '').slice(0, 120);
    });
    wc.on('render-process-gone', () => {
      p.state = 'error';
      p.error = 'The page crashed. Press Reload page.';
    });
    wc.on('will-download', (e) => e.preventDefault());
    win.on('closed', () => {
      p.closed = true;
      if (pages.get(p.id) === p) pages.delete(p.id);
    });
    pages.set(p.id, p);
    start(p);
    return p;
  }

  function sweep() {
    const t = now();
    for (const p of [...pages.values()]) if (t - p.seen > IDLE_MS) close(p.id);
    if (pages.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function close(id) {
    const p = pages.get(id);
    if (!p) return false;
    pages.delete(id);
    p.closed = true;
    try {
      if (!p.win.isDestroyed()) p.win.destroy();
    } catch (err) {
      log('close failed', err);
    }
    return true;
  }

  return {
    /** Create the page, or change an open one (a new address loads it again). `{ ok, mediaSourceId, error }`. */
    open(opts) {
      let p = pages.get(opts.id);
      if (!p) {
        if (pages.size >= MAX_PAGES) return { ok: false, error: `Only ${MAX_PAGES} web pages can be open at once.` };
        p = create(opts);
        if (!timer) {
          timer = setInterval(sweep, 2000);
          timer.unref?.();
        }
      } else {
        const old = p.opts;
        p.opts = opts;
        touch(p);
        const wc = p.win.webContents;
        if (opts.width !== old.width || opts.height !== old.height) p.win.setContentSize(opts.width, opts.height);
        if (opts.fps !== old.fps) wc.setFrameRate(opts.fps);
        if (opts.transparent !== old.transparent) p.win.setBackgroundColor(opts.transparent ? '#00000000' : '#FFFFFFFF');
        if (opts.url !== old.url) start(p);
        else if (opts.zoom !== old.zoom || opts.css !== old.css) applyZoomAndCss(p);
      }
      touch(p);
      let mediaSourceId = '';
      try {
        const main = getMain();
        if (main && !main.isDestroyed()) mediaSourceId = p.win.webContents.getMediaSourceId(main);
      } catch (err) {
        log('no sound source', err);
      }
      return { ok: true, mediaSourceId };
    },
    reload(id) {
      const p = pages.get(id);
      if (!p) return false;
      touch(p);
      start(p);
      return true;
    },
    close,
    closeAll() {
      for (const id of [...pages.keys()]) close(id);
      if (timer) clearInterval(timer);
      timer = null;
    },
    /** The latest picture if it is newer than `since`: `{ data, width, height, version }`; else null. */
    frame(id, since) {
      const p = pages.get(id);
      if (!p) return null;
      touch(p);
      return p.frame && p.version > since ? { ...p.frame, version: p.version } : null;
    },
    state(id) {
      const p = pages.get(id);
      if (!p) return { open: false, state: 'closed', error: '', title: '', version: 0 };
      touch(p);
      return { open: true, state: p.state, error: p.error, title: p.title, version: p.version };
    },
    count: () => pages.size,
  };
}
