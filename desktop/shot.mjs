// The hidden window that looks at an exported website for an AI assistant (screenshot_website).
//
// The website is made from what an assistant built, so the window is locked down: sandboxed, no preload, a session of its own that
// lives in memory only, and nothing but the files of that one website (handed out by `read`) can be loaded. No network, no
// permissions, no new windows, no other address. Nothing here imports Electron: main.mjs passes BrowserWindow and the session in.
import { shootPositions } from './shot-steps.mjs';

/** The app's own scheme (registered as a standard, secure one), answered in this session by the website's files. */
export const SITE_ORIGIN = 'app://site';
export const SHOT_LIMIT_MS = 4 * 60_000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm' };
/** On top of what the page says itself: no connection anywhere else, none around the session either. */
const POLICY = "connect-src 'self' blob: data:; form-action 'none'; object-src 'none'";

/** The file a request of the page asks for, as a name inside the website, or null. */
export function siteName(url) {
  if (!url.startsWith(`${SITE_ORIGIN}/`)) return null;
  let name;
  try {
    name = decodeURIComponent(new URL(url).pathname).slice(1) || 'index.html';
  } catch {
    return null;
  }
  return name.split('/').some((p) => !p || p.startsWith('.') || p.includes('\\') || p.includes('\0')) ? null : name;
}

export function createShooter({ BrowserWindow, getSession, limit = SHOT_LIMIT_MS }) {
  let session = null;
  /** The website being looked at now. */
  let read = null;
  /** One at a time: the session serves one website. */
  let queue = Promise.resolve();
  const open = new Set();
  let disposed = false;

  const answer = async (request) => {
    const name = siteName(request.url);
    const data = name && read && request.method === 'GET' ? await read(name) : null;
    if (!data) return new Response('Not found', { status: 404 });
    const type = MIME[/\.[^./]*$/.exec(name)?.[0].toLowerCase()] ?? 'application/octet-stream';
    return new Response(data, { headers: { 'content-type': type, 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  };

  function locked() {
    if (session) return session;
    const ses = getSession();
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}), { useSystemPicker: false });
    ses.on('will-download', (e) => e.preventDefault());
    ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith(`${SITE_ORIGIN}/`) || /^(blob|data|devtools):/.test(details.url)) }));
    ses.protocol.handle('app', answer);
    return (session = ses);
  }

  async function look({ size, positions, page }) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({
      show: false,
      frame: false,
      width,
      height,
      useContentSize: true,
      enableLargerThanScreen: true,
      skipTaskbar: true,
      focusable: false,
      webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: locked(), spellcheck: false },
    });
    open.add(win);
    const said = [];
    const pngs = [];
    let timer;
    try {
      const contents = win.webContents;
      contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      for (const event of ['will-navigate', 'will-redirect', 'will-attach-webview']) contents.on(event, (e) => e.preventDefault());
      contents.setAudioMuted(true);
      // Electron 36+ passes the message as an object, older ones as arguments
      contents.on('console-message', (e, level, message) => {
        const m = typeof e?.message === 'string' ? e : { level, message };
        if (['warning', 'error', 2, 3].includes(m.level)) said.push(`  [page] ${String(m.message).slice(0, 300)}`);
      });
      const run = async () => {
        await win.loadURL(`${SITE_ORIGIN}/index.html${page ? `#${page}` : ''}`);
        win.setContentSize(width, height);
        await shootPositions(
          {
            evaluate: (code) => contents.executeJavaScript(code),
            take: async () => {
              let image = await contents.capturePage(undefined, { stayHidden: true });
              // a screen with larger pixels gives a larger picture: back to the size asked for
              if (image.getSize().width !== width) image = image.resize({ width, height });
              pngs.push(image.toPNG());
              return '';
            },
            say: (line) => said.push(line),
          },
          { positions, hash: page ?? '', wait: 2500 },
        );
      };
      const given = run();
      given.catch(() => undefined); // also after the time is up
      await Promise.race([given, new Promise((_ok, no) => (timer = setTimeout(() => no(new Error('Looking at the website took too long and was given up.')), limit)))]);
      if (!pngs.length) throw new Error(said.join('\n') || 'No picture was taken.');
      return { pngs, log: said.slice(0, 20).join('\n') };
    } finally {
      clearTimeout(timer);
      open.delete(win);
      if (!win.isDestroyed()) win.destroy();
    }
  }

  function close() {
    for (const win of open) if (!win.isDestroyed()) win.destroy();
  }

  return {
    /** `files(name)` gives the bytes of one file of the website, or null. */
    shoot(files, o) {
      const next = queue.then(async () => {
        if (disposed) throw new Error('RSMPS is closing.');
        read = files;
        try {
          return await look(o);
        } finally {
          read = null;
        }
      });
      queue = next.catch(() => undefined);
      return next;
    },
    close,
    dispose() {
      disposed = true;
      close();
    },
  };
}
