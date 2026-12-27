// RSMPS desktop shell (Electron main process).
//
// Loads the production web build from the app bundle through a private `app://rsmps/` protocol, so the existing
// `base: './'` build, ES module workers, AudioWorklets and `import.meta` URLs behave exactly as on the web.
// Everything runs offline; there is no server. Security: sandboxed renderer, context isolation, no Node in the page,
// no preload script, strict navigation and permission policies.
import { app, BrowserWindow, Menu, net, protocol, screen, session, shell, dialog, clipboard, desktopCapturer, webContents } from 'electron';
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync, rmSync, accessSync, constants as fsConstants } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createBackupMirror, MAX_BODY as BACKUP_MAX_BODY } from './backups.mjs';
import { createPending, loopbackFor, requestFromApp, toSourceList, validChoice } from './capture.mjs';
import { UNRESPONSIVE_DIALOG, onChildGone, onRendererGone, withSafeParam } from './crash.mjs';
import { commandInfo, installCommand, refreshCommand, removeCommand } from './command.mjs';
import { identifyHtml, identifyOptions, isOutputFrame, isPanelFrame, listDisplays, outputWindowOptions as outputOptions } from './displays.mjs';
import { MAX_MENU_BODY, WINDOW_ACTIONS, macTemplate, nextZoom, validModel } from './menu.mjs';
import { createDrawWindow } from './draw.mjs';
import { createWebPages, validId, validOpen } from './webpage.mjs';
import { canSelfUpdate, initialState, macBundle } from './updater-support.mjs';

const SCHEME = 'app';
const HOST = 'rsmps';
const ORIGIN = `${SCHEME}://${HOST}`;
// Same paragraph as the README and the in-app About box (src/ui/aboutCopy.ts; a test keeps them equal).
const NOT_AFFILIATED = "RSMPS is an independent project. It is not affiliated with, sponsored by or endorsed by Blackmagic Design, the Blender Foundation, Adobe, Ableton, Apple, Sony, ARRI, Panasonic, Samsung, Kodak, the Academy of Motion Picture Arts and Sciences, Vidvox, or any other company, product or creator mentioned here. DaVinci Resolve, Fusion, Blender, Adobe Color, Ableton Live, ProRes, Resolume, DXV, DNxHR, CineForm, S-Log3, LogC, V-Log, Samsung Log, Cineon, DaVinci Intermediate, ACES and HAP are trademarks of their respective owners. They are named only to describe what inspired this tool or what it works with. Adobe Color inspired Palette Studio; Blender's shader nodes and DaVinci Resolve's Fusion page inspired the node workflow.";
const HOMEPAGE = 'https://github.com/GustafMos/rsmps';
const KOFI = 'https://ko-fi.com/ripscorpy';

const argv = process.argv.slice(1);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const smokePhone = flag('smoke-phone');
const smokeAddons = flag('smoke-addons');
const smokeAssistant = flag('smoke-assistant');
const smoke = flag('smoke-test') || smokePhone || smokeAddons || smokeAssistant;
// A dev server URL is honoured only when running unpackaged (npm run desktop:dev).
const devUrl = !app.isPackaged ? (option('dev-url') ?? process.env.RSMPS_DEV_URL) : undefined;
const appOrigin = devUrl ? new URL(devUrl).origin : ORIGIN;
// One menu bar per platform: macOS mirrors the app's menus into the system bar; Windows and Linux hide the system bar (the app has
// its own). RSMPS_MAC_MENU=1 tries the macOS path elsewhere, unpackaged only.
const macMenu = process.platform === 'darwin' || (!app.isPackaged && process.env.RSMPS_MAC_MENU === '1');
/**
 * The origin of an address as "scheme://host". Node's URL gives "null" as the origin of a non-web scheme like app://rsmps, which made
 * every check against appOrigin fail: microphone and camera requests from the app's own page were refused before Windows was asked.
 */
function originOf(raw) {
  try {
    const u = new URL(raw);
    return u.origin && u.origin !== 'null' ? u.origin : `${u.protocol}//${u.host}`;
  } catch {
    return '';
  }
}

// Chromium switches. Windows (D3D12) and macOS (Metal) need none: WebGPU ships enabled in Chromium.
// Linux: WebGPU runs on Vulkan, which Chromium keeps behind flags on many setups, so enable it explicitly.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  app.commandLine.appendSwitch('enable-features', 'Vulkan');
}

if (smoke) app.setPath('userData', join(tmpdir(), `rsmps-smoke-${process.pid}`)); // never touch real user data

// The scheme must be registered before `ready`. Standard + secure gives a real origin: IndexedDB, localStorage,
// workers/worklets, camera and MIDI (secure context only) all work like on https.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const gotLock = smoke || app.requestSingleInstanceLock();
if (!gotLock) app.quit();

/** @type {BrowserWindow | null} */
let win = null;

// ---- serving the bundle ------------------------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

// Plugins are user-supplied single-file node definitions loaded from blob: URLs, hence blob: in script-src.
// connect/img/media allow http(s) because live-input nodes can read IP-camera snapshots and streams.
const csp = () => [
  "default-src 'self'",
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: http: https:",
  "media-src 'self' blob: data: http: https:",
  "font-src 'self' data:",
  `connect-src 'self' blob: data: http: https:${phone ? ` wss://127.0.0.1:${phone.port} wss://localhost:${phone.port}` : ''}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join('; ');

/** The files of the web build, and nothing else. */
async function serveWeb(request, rel) {
  const root = resolve(join(app.getAppPath(), 'web'));
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = resolve(root, '.' + rel);
  if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
  try {
    if (!statSync(file).isFile()) throw new Error('not a file');
  } catch {
    return new Response('Not found', { status: 404 }); // also what the /__rsmps/lan-info probe gets: phone link stays off
  }
  const res = await net.fetch(pathToFileURL(file).toString(), { headers: request.headers });
  const headers = new Headers(res.headers);
  headers.set('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
  headers.set('Content-Security-Policy', csp());
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The address of an app:// request, or the answer that refuses it. */
function appRequest(request) {
  const url = new URL(request.url);
  if (url.host !== HOST) return { refused: new Response('Not found', { status: 404 }) };
  try {
    return { url, rel: decodeURIComponent(url.pathname) };
  } catch {
    return { refused: new Response('Bad request', { status: 400 }) };
  }
}

function registerAppProtocol() {
  protocol.handle(SCHEME, async (request) => {
    const { url, rel, refused } = appRequest(request);
    if (refused) return refused;
    if (rel.startsWith('/__rsmps/')) return handleInternal(request, rel, url);
    // the drawing page's own routes belong to its session alone
    if (rel.startsWith('/__draw/')) return new Response('Not found', { status: 404 });
    return serveWeb(request, rel);
  });
}

// ---- drawing for AI assistants (desktop/draw.mjs): hidden windows in a session of their own -------------------------------

// "persist:" only for the graphics driver's compiled programs (the first raytraced picture waits seconds for them otherwise); whatever
// else a page could have left is cleared at every start
const DRAW_PARTITION = 'persist:assistant-draw';
const DRAW_CLEARED = ['cookies', 'filesystem', 'indexdb', 'localstorage', 'serviceworkers', 'cachestorage'];
const SHOT_PARTITION = 'assistant-site';
let drawSessionMade = null;
/** @type {any} desktop/shot.mjs, from the MCP server's bundle */
let shot = null;
/** @type {null | ReturnType<typeof createDrawWindow>} */
let draw = null;

/**
 * The drawing pages' session. What an assistant builds is drawn here, so nothing in it can reach the network or the main process:
 * only the app's own files and `/__draw/*`, no permissions, no downloads.
 */
function drawSession() {
  if (drawSessionMade) return drawSessionMade;
  const ses = session.fromPartition(DRAW_PARTITION);
  void ses.clearStorageData({ storages: DRAW_CLEARED }).catch((err) => console.warn('[draw] storage not cleared:', err?.message ?? err));
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}), { useSystemPicker: false });
  ses.on('will-download', (e) => e.preventDefault());
  const dev = devUrl ? new URL(devUrl).host : null;
  ses.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url;
    const ok = u.startsWith(`${ORIGIN}/`) || /^(blob|data|devtools):/.test(u) || (!!dev && /^(https?|wss?):/.test(u) && new URL(u).host === dev);
    callback({ cancel: !ok });
  });
  const handle = async (request) => {
    const { url, rel, refused } = appRequest(request);
    if (refused) return refused;
    if (rel.startsWith('/__draw/')) return draw.handle(request, rel, url);
    if (rel.startsWith('/__rsmps/')) return new Response('Not found', { status: 404 });
    return serveWeb(request, rel);
  };
  if (dev) {
    // the dev server serves the page; its /__draw/ requests are answered here
    ses.protocol.handle('http', (request) => {
      const url = new URL(request.url);
      return url.host === dev && url.pathname.startsWith('/__draw/') ? draw.handle(request, url.pathname, url) : net.fetch(request, { bypassCustomProtocolHandlers: true });
    });
  } else ses.protocol.handle(SCHEME, handle);
  return (drawSessionMade = ses);
}
/** A hidden window made for an AI assistant: it keeps its own rules, not the app's. */
const isDrawContents = (contents) => contents.session === session.fromPartition(DRAW_PARTITION) || contents.session === session.fromPartition(SHOT_PARTITION);

// ---- phone link (on demand, in this process; see desktop/phone/service.mjs) --------------------------------------------

/** @type {null | ReturnType<typeof import('./phone/service.mjs').createPhoneService>} */
let phone = null;
let phoneAsk = null;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': csp() } });

const unavailableInfo = () => ({ lan: false, desktop: true, state: 'off', origins: [], candidates: [], ws: '' });

/** The native confirmation before the first time a port is opened (unless the user chose "Don't ask again"). */
async function confirmPhoneLink() {
  if (!phone) return false;
  if (phone.settings.consent === 'allow' || smoke) return true;
  phoneAsk ??= (async () => {
    const opts = {
      type: 'question',
      title: 'RSMPS phone link',
      message: 'Allow phones on your network to connect to RSMPS?',
      detail: 'This opens a port on this computer while the phone link is in use. It closes by itself when you close the link, and after 10 minutes without use. Windows may ask you to allow RSMPS through the firewall: allow it on private networks only.',
      buttons: ['Allow', 'Not now'],
      defaultId: 0,
      cancelId: 1,
      checkboxLabel: "Don't ask again (always allow)",
      noLink: true,
    };
    const r = await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
    if (r.response !== 0) return false;
    if (r.checkboxChecked) phone.setSettings({ consent: 'allow' });
    return true;
  })().finally(() => (phoneAsk = null));
  return phoneAsk;
}

async function phoneStart() {
  if (!phone) return { ...unavailableInfo(), state: 'error', error: 'The phone link is not available in this build.' };
  if (phone.state === 'on') return phone.info();
  if (!(await confirmPhoneLink())) return { ...phone.info(), declined: true };
  return phone.start();
}

/** app://rsmps/__rsmps/*: the only way the (sandboxed, preload-less) renderer talks to the main process. */
async function handleInternal(request, rel, url) {
  const ownPage = (request.headers.get('origin') ?? ORIGIN) === ORIGIN && request.headers.get('sec-fetch-site') !== 'cross-site';
  if (!ownPage) return new Response('Forbidden', { status: 403 });
  if (rel === '/__rsmps/lan-info') return request.method === 'GET' ? json(phone ? phone.info() : unavailableInfo()) : new Response('Method not allowed', { status: 405 });
  if (rel === '/__rsmps/lan-start' || rel === '/__rsmps/lan-stop') {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (!phone) return json(unavailableInfo());
    return json(rel.endsWith('start') ? await phoneStart() : await phone.stopUnlessBusy());
  }
  if (rel === '/__rsmps/lan-settings') {
    if (request.method === 'GET') return json(phone ? { tailscale: phone.settings.tailscale, consent: phone.settings.consent } : { tailscale: false, consent: 'ask' });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (!phone) return json({ error: 'The phone link is not available in this build.' }, 503);
    let body = null;
    try {
      body = await request.json();
    } catch {
      /* treated as an empty patch */
    }
    const patch = {};
    if (typeof body?.tailscale === 'boolean') patch.tailscale = body.tailscale;
    if (body?.consent === 'ask' || body?.consent === 'allow') patch.consent = body.consent;
    phone.setSettings(patch);
    buildMenu();
    return json({ tailscale: phone.settings.tailscale, consent: phone.settings.consent });
  }
  if (rel === '/__rsmps/window') return handleWindow(request);
  if (rel === '/__rsmps/command') return handleCommand(request);
  if (rel === '/__rsmps/menu') return handleMenu(request);
  if (rel === '/__rsmps/mcp' || rel.startsWith('/__rsmps/mcp/')) return handleMcp(request, rel);
  if (rel === '/__rsmps/update' || rel.startsWith('/__rsmps/update/')) return handleUpdate(request, rel, url);
  if (rel === '/__rsmps/backups' || rel.startsWith('/__rsmps/backups/')) return handleBackups(request, rel, url);
  if (rel === '/__rsmps/addons' || rel.startsWith('/__rsmps/addons/')) return handleAddons(request, rel);
  if (rel === '/__rsmps/export/ffmpeg' || rel.startsWith('/__rsmps/export/ffmpeg/') || rel.startsWith('/__rsmps/export/file/')) return handleExport(request, rel, url);
  if (rel === '/__rsmps/splat-train' || rel.startsWith('/__rsmps/splat-train/')) return handleSplatTrain(request, rel, url);
  if (rel === '/__rsmps/camera-track' || rel.startsWith('/__rsmps/camera-track/')) return handleCameraTrack(request, rel, url);
  if (rel === '/__rsmps/live' || rel.startsWith('/__rsmps/live/')) return handleLive(request, rel, url);
  if (rel === '/__rsmps/vcam' || rel.startsWith('/__rsmps/vcam/')) return handleVcam(request, rel);
  if (rel === '/__rsmps/displays' || rel === '/__rsmps/displays/identify') return handleDisplays(request, rel);
  if (rel === '/__rsmps/capture/sources' || rel === '/__rsmps/capture/choose') return handleCapture(request, rel);
  if (rel === '/__rsmps/webpage/open' || rel === '/__rsmps/webpage/reload' || rel === '/__rsmps/webpage/close' || rel === '/__rsmps/webpage/frame' || rel === '/__rsmps/webpage/state') return handleWebPage(request, rel, url);
  if (rel === '/__rsmps/hap-convert' || rel.startsWith('/__rsmps/hap-convert/')) return handleHapConvert(request, rel, url);
  return new Response('Not found', { status: 404 });
}

// ---- the in-app menus (desktop/menu.mjs) ------------------------------------------------------------------------------------

/** POST window {action}: what the system menu bar offered and the app's own menus now do (Windows and Linux hide that bar). */
async function handleWindow(request) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let body = null;
  try {
    body = await request.json();
  } catch {
    /* refused below */
  }
  const action = body?.action;
  if (!WINDOW_ACTIONS.includes(action)) return json({ error: 'Unknown window action.' }, 400);
  if (!win || win.isDestroyed()) return json({ ok: false });
  const wc = win.webContents;
  if (action.startsWith('zoom')) wc.setZoomLevel(nextZoom(wc.getZoomLevel(), action));
  else if (action === 'fullscreen') win.setFullScreen(!win.isFullScreen());
  else if (action === 'devtools') wc.toggleDevTools();
  // after the answer has gone out: both take the asking page with them
  else if (action === 'reload') setImmediate(() => wc.reload());
  else setImmediate(() => app.quit());
  return json({ ok: true });
}

/** The page's File / Edit / View, mirrored into the macOS menu bar; null until it posts (and again after a reload or crash). */
let menuModel = null;

/** POST menu {menus}: answers {native: true} when the system bar now shows them, so the page can hide its own buttons. */
async function handleMenu(request) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!macMenu) return json({ native: false });
  if (Number(request.headers.get('content-length') ?? 0) > MAX_MENU_BODY) return new Response('Too large', { status: 413 });
  let model = null;
  try {
    const text = await request.text();
    if (text.length > MAX_MENU_BODY) return new Response('Too large', { status: 413 });
    model = validModel(JSON.parse(text));
  } catch {
    /* refused below */
  }
  if (!model) return json({ error: 'Not a menu.' }, 400);
  menuModel = model;
  buildMenu();
  return json({ native: true });
}

function forgetMenuModel() {
  if (!menuModel) return;
  menuModel = null;
  buildMenu();
}

/** Run one mirrored item in the page. True when the page handled it. `userGesture`: file pickers need it. */
function runPageItem(id) {
  if (!win || win.isDestroyed()) return Promise.resolve(false);
  return win.webContents.executeJavaScript(`window.__rsmpsMenu?.(${JSON.stringify(id)})`, true).then(
    (v) => v === true,
    () => false,
  );
}

/** Undo, Copy and friends: the page first; a text field (or another window, or the developer tools) gets the system's own command. */
async function editCommand(id, method) {
  const main = win && !win.isDestroyed() ? win.webContents : null;
  const focused = webContents.getFocusedWebContents();
  if (focused && focused !== main) return focused[method]();
  if (main && !(await runPageItem(id))) main[method]();
}

/** Windows and Linux: no system bar on this window, not even with Alt. The menu stays set, so its keys keep working. */
function hideMenuBar(w) {
  if (macMenu) return;
  const hide = () => {
    if (w.isDestroyed()) return;
    w.setAutoHideMenuBar(false);
    w.setMenuBarVisibility(false);
  };
  hide();
  for (const ev of ['leave-full-screen', 'leave-html-full-screen']) w.on(ev, () => setImmediate(hide)); // leaving full screen can bring it back
}

// ---- Screen Capture (desktop/capture.mjs) -----------------------------------------------------------------------------------

const capturePending = createPending();

/**
 * GET capture/sources: the screens and windows (with a small picture each) for the in-app picker; RSMPS's own window is flagged `self`.
 * POST capture/choose {id, audio}: remembers the choice for the one `getDisplayMedia` call that follows (see installSessionPolicies).
 */
async function handleCapture(request, rel) {
  if (rel === '/__rsmps/capture/sources') {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    try {
      const raw = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
      const selfId = win && !win.isDestroyed() ? win.getMediaSourceId() : '';
      return json({ sources: toSourceList(raw, selfId), soundSupported: process.platform === 'win32' });
    } catch (err) {
      return json({ error: String(err?.message ?? err) }, 500); // e.g. macOS screen-recording permission not given
    }
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let body = null;
  try {
    body = await request.json();
  } catch {
    /* refused below */
  }
  const choice = validChoice(body);
  if (!choice) return json({ error: 'Not a screen or window.' }, 400);
  capturePending.set(choice);
  return json({ ok: true });
}

// ---- Web Page node (desktop/webpage.mjs) ------------------------------------------------------------------------------------

/** The pages' own session: in memory only (nothing is kept between runs), and it is allowed nothing. */
const WEBPAGE_PARTITION = 'webpage';
let webpageSessionReady = false;
function webpageSession() {
  const ses = session.fromPartition(WEBPAGE_PARTITION);
  if (!webpageSessionReady) {
    webpageSessionReady = true;
    // Nothing is allowed, except 'display-capture': Chromium asks the page's session for it when the app takes the page's sound (tab capture).
    // A page cannot use it for itself: its own getDisplayMedia is answered with nothing below.
    ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'display-capture'));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}), { useSystemPicker: false });
    ses.on('will-download', (e) => e.preventDefault());
  }
  return ses;
}
const isWebPageContents = (contents) => contents.session === session.fromPartition(WEBPAGE_PARTITION);

const webpages = createWebPages({
  BrowserWindow,
  getSession: webpageSession,
  getMain: () => (win && !win.isDestroyed() ? win.webContents : null),
  log: (...a) => console.warn('[webpage]', ...a),
});

/**
 * POST webpage/open {id, url, width, height, fps, transparent, css, zoom} -> {ok, mediaSourceId} (creates the page, or changes it; a new address loads it),
 * POST webpage/reload {id}, POST webpage/close {id},
 * GET webpage/frame?id=&since= -> 204 (nothing newer) or the raw picture (BGRA, premultiplied) with x-width, x-height, x-version,
 * GET webpage/state?id= -> {open, state: loading|ready|error|closed, error, title, version}.
 */
async function handleWebPage(request, rel, url) {
  const op = rel.slice('/__rsmps/webpage/'.length);
  if (op === 'frame' || op === 'state') {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    const id = validId(url.searchParams.get('id'));
    if (!id) return json({ error: 'Not a page.' }, 400);
    if (op === 'state') return json(webpages.state(id));
    const since = Number(url.searchParams.get('since') ?? -1);
    const f = webpages.frame(id, Number.isFinite(since) ? since : -1);
    if (!f) return new Response(null, { status: 204 });
    return new Response(f.data, { headers: { 'content-type': 'application/octet-stream', 'x-width': String(f.width), 'x-height': String(f.height), 'x-version': String(f.version), 'cache-control': 'no-store' } });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let body = null;
  try {
    body = await request.json();
  } catch {
    /* refused below */
  }
  if (op === 'open') {
    const opts = validOpen(body);
    if (!opts) return json({ ok: false, error: 'That is not a web address (it must start with http:// or https://).' }, 400);
    return json(webpages.open(opts));
  }
  const id = validId(body?.id);
  if (!id) return json({ error: 'Not a page.' }, 400);
  return json({ ok: op === 'reload' ? webpages.reload(id) : webpages.close(id) });
}

// ---- self-update: installed Windows app and Linux AppImage (desktop/updater.mjs), Mac (mac-updater.mjs) ---------------------------------------

/** @type {null | ReturnType<typeof import('./updater.mjs').createUpdater>} */
let updater = null;
/** When "Restart now" was pressed (Mac), so that the quit it starts opens the new version again. */
let restartAsked = 0;
const writable = (p) => {
  try {
    accessSync(p, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
};
const selfUpdatePossible = () => canSelfUpdate({ platform: process.platform, isPackaged: app.isPackaged, env: process.env, execPath: process.execPath, exists: existsSync, writable }) && !smoke;

async function loadUpdater() {
  if (!selfUpdatePossible()) return;
  const log = (...a) => console.log('[update]', ...a);
  try {
    if (process.platform === 'darwin') {
      const { createMacUpdater } = await import(pathToFileURL(join(app.getAppPath(), 'mac-updater.mjs')).toString());
      const mac = createMacUpdater({ current: app.getVersion(), bundle: macBundle(process.execPath), workDir: join(app.getPath('userData'), 'update'), fetch: (u, o) => net.fetch(u, o), log });
      // will-quit: every window has closed, so the quit can no longer be called off
      app.on('will-quit', () => mac.swapOnQuit({ pid: process.pid, relaunch: Date.now() - restartAsked < 30_000 }));
      updater = {
        ...mac,
        install() {
          if (mac.state().phase !== 'ready') return false;
          restartAsked = Date.now();
          setImmediate(() => app.quit());
          return true;
        },
      };
      return;
    }
    const mod = await import(pathToFileURL(join(app.getAppPath(), 'updater.mjs')).toString());
    updater = mod.createUpdater({ log });
  } catch (err) {
    updater = null; // the page falls back to the plain "a new version is available" notice
    console.warn('Self-update unavailable:', err?.message ?? err);
  }
}

/** GET update = state; POST update/check[?beta=1] = look for a newer version and download it; POST update/install = restart into it. */
async function handleUpdate(request, rel, url) {
  const state = () => updater?.state() ?? initialState(false);
  if (rel === '/__rsmps/update') return request.method === 'GET' ? json(state()) : new Response('Method not allowed', { status: 405 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!updater) return json(state());
  if (rel === '/__rsmps/update/check') return json(await updater.check({ beta: url?.searchParams.get('beta') === '1' }));
  if (rel === '/__rsmps/update/install') return json({ ok: updater.install() });
  return new Response('Not found', { status: 404 });
}

// ---- autosave backups (desktop/backups.mjs) ---------------------------------------------------------------------------------

let backupMirror = null;
const backups = () => (backupMirror ??= createBackupMirror(join(app.getPath('userData'), 'backups')));

async function handleBackups(request, rel, url) {
  try {
    if (rel === '/__rsmps/backups') {
      if (request.method === 'GET') return json({ backups: backups().list() });
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      if (Number(request.headers.get('content-length') ?? 0) > BACKUP_MAX_BODY) return new Response('Too large', { status: 413 });
      backups().write(await request.json());
      return json({ ok: true });
    }
    if (rel === '/__rsmps/backups/file' && request.method === 'GET') {
      return new Response(backups().read(url.searchParams.get('name') ?? ''), { headers: { 'content-type': 'application/json; charset=utf-8' } });
    }
    if (rel === '/__rsmps/backups/reveal' && request.method === 'POST') {
      const dir = backups().dir;
      mkdirSync(dir, { recursive: true });
      void shell.openPath(dir);
      return json({ path: dir });
    }
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 400);
  }
  return new Response('Not found', { status: 404 });
}

async function loadPhone() {
  const file = app.isPackaged ? join(app.getAppPath(), 'phone-server.mjs') : join(dirname(fileURLToPath(import.meta.url)), 'build', 'phone-server.mjs');
  try {
    const mod = await import(pathToFileURL(file).toString());
    phone = mod.createPhoneService({ userData: app.getPath('userData'), webRoot: join(app.getAppPath(), 'web'), appOrigin: ORIGIN, version: app.getVersion() });
    await phone.reservePort();
    phone.onChange(() => buildMenu());
    return mod;
  } catch (err) {
    phone = null; // the app still works; only the phone link is off
    console.warn('Phone link unavailable:', err?.message ?? err);
    return null;
  }
}

// ---- the `rsmps` command (desktop/command.mjs) -----------------------------------------------------------------------------

// A development run has no resources/cli, so there it answers "unavailable".
const commandOptions = () => ({ resourcesPath: app.isPackaged ? process.resourcesPath : '' });

async function handleCommand(request) {
  if (request.method === 'GET') return json(commandInfo(commandOptions()));
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  try {
    const action = (await request.json())?.action;
    if (action !== 'install' && action !== 'remove') return json({ error: 'Unknown command action.' }, 400);
    return json((action === 'install' ? installCommand : removeCommand)(commandOptions()));
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 400);
  }
}

// ---- built-in MCP server for AI assistants (desktop/mcp/) -----------------------------------------------------------------

/** @type {null | ReturnType<typeof import('./mcp/index.mjs').createMcpService>} */
let mcp = null;
/** The bundle is large (the whole node list), so it loads in the background after start-up; the routes wait for it. */
let mcpLoading = null;

async function loadMcp() {
  const file = app.isPackaged ? join(app.getAppPath(), 'mcp-server.mjs') : join(dirname(fileURLToPath(import.meta.url)), 'build', 'mcp-server.mjs');
  try {
    const mod = await import(pathToFileURL(file).toString());
    draw = createDrawWindow({ BrowserWindow, getSession: drawSession, url: devUrl ? new URL('draw.html', devUrl).toString() : `${ORIGIN}/draw.html`, log: (...a) => console.warn('[draw]', ...a) });
    // no "persist:": the session that looks at exported websites lives in memory only
    shot = mod.createShooter({ BrowserWindow, getSession: () => session.fromPartition(SHOT_PARTITION) });
    mcp = mod.createMcpService({ userData: app.getPath('userData'), draw, shot, appDirs: [app.getAppPath(), dirname(app.getPath('exe'))] });
    if (mcp.settings.autoStart && !smoke) void mcp.start();
  } catch (err) {
    mcp = null; // the app still works; only the assistant connection is off
    console.warn('MCP server unavailable:', err?.message ?? err);
  }
}

async function handleMcp(request, rel) {
  await (mcpLoading ??= loadMcp());
  const none = { available: false, state: 'off', port: 0, url: '', autoStart: false, folder: '', draws: false };
  if (rel === '/__rsmps/mcp') return request.method === 'GET' ? json(mcp ? mcp.info() : none) : new Response('Method not allowed', { status: 405 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!mcp) return json({ error: 'The assistant connection is not available in this build.' }, 400);
  try {
    if (rel === '/__rsmps/mcp/start') return json(await mcp.start());
    if (rel === '/__rsmps/mcp/stop') return json(await mcp.stop());
    if (rel === '/__rsmps/mcp/settings') {
      let body = null;
      try {
        body = await request.json();
      } catch {
        /* empty patch */
      }
      return json(await mcp.setSettings({ port: body?.port, autoStart: body?.autoStart }));
    }
    if (rel === '/__rsmps/mcp/folder') {
      let body = null;
      try {
        body = await request.json();
      } catch {
        /* refused below */
      }
      return json(await mcpFolder(body?.action));
    }
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 400);
  }
  return new Response('Not found', { status: 404 });
}

/** The folder assistants save into: chosen only with the system's own dialog, so the page never names a path. */
async function mcpFolder(action) {
  if (action === 'forget') return mcp.setFolder('');
  if (action === 'open') {
    const { folder } = mcp.info();
    if (folder) await shell.openPath(folder);
    return mcp.info();
  }
  if (action !== 'choose') throw new Error('Unknown folder action.');
  const opts = { title: 'Folder for AI assistants', buttonLabel: 'Use this folder', defaultPath: mcp.info().folder || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] };
  const r = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts));
  return r.canceled || !r.filePaths[0] ? mcp.info() : mcp.setFolder(r.filePaths[0]);
}

// ---- official add-ons and ffmpeg export (desktop/addons/) ---------------------------------------------------------------------

/** @type {null | { mgr: any, exporter: any, mod: any, splat?: any, prep?: any, bad?: any }} */
let addons = null;
const smokeFfmpeg = option('smoke-ffmpeg');
const smokeExportOut = join(tmpdir(), 'rsmps-smoke-export.mov');

async function loadAddons() {
  const file = app.isPackaged ? join(app.getAppPath(), 'addons.mjs') : join(dirname(fileURLToPath(import.meta.url)), 'build', 'addons.mjs');
  try {
    const mod = await import(pathToFileURL(file).toString());
    const platformKey = `${process.platform}-${process.arch}`;
    let catalogue;
    let prep;
    let bad;
    if (smokeAddons) {
      if (!smokeFfmpeg) throw new Error('--smoke-addons needs --smoke-ffmpeg=<path to an ffmpeg binary>');
      prep = await mod.prepareAddonSmoke(smokeFfmpeg, platformKey);
      bad = await mod.prepareAddonSmoke(smokeFfmpeg, platformKey, { corrupt: true });
      catalogue = mod.parseCatalogue(prep.catalogue, { allowLocalHttp: true });
    } else catalogue = mod.parseCatalogue(mod.catalogueRaw);
    const mgr = mod.createAddonManager({ userData: app.getPath('userData'), catalogue, platformKey, allowLocalHttp: smokeAddons, detectSystem: !smokeAddons });
    const exporter = mod.createExportService({
      tmpRoot: join(tmpdir(), 'rsmps-export'),
      binary: () => mgr.binary('ffmpeg'),
      pickSavePath: async (name, ext) => {
        if (smokeAddons) return smokeExportOut;
        const r = await dialog.showSaveDialog(win ?? undefined, { title: 'Save video', defaultPath: `${name}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
        return r.canceled ? null : r.filePath;
      },
    });
    // Splat from Video: COLMAP (the CUDA build when installed) then Brush, as child processes; work folders under the app data folder
    const splat = mod.createSplatTrainService({
      root: join(app.getPath('userData'), 'splat-train'),
      tools: async () => {
        const cuda = await mgr.binary('colmap-cuda');
        const colmap = cuda ?? (await mgr.binary('colmap'));
        return { colmap: colmap ? { path: colmap, gpu: !!cuda } : null, brush: await mgr.binary('brush') };
      },
    });
    // Track Camera: COLMAP only (either build), as child processes; work folders under the app data folder
    const cameraTrack = mod.createCameraTrackService({
      root: join(app.getPath('userData'), 'camera-track'),
      tools: async () => {
        const cuda = await mgr.binary('colmap-cuda');
        const colmap = cuda ?? (await mgr.binary('colmap'));
        return { colmap: colmap ? { path: colmap, gpu: !!cuda } : null };
      },
    });
    // Go live: the page's recording of its output, re-encoded by FFmpeg and sent to an RTMP address (desktop/addons/live.mjs)
    const live = mod.createLiveService({ binary: () => mgr.binary('ffmpeg') });
    // Fast copy as HAP: a clip from Media re-encoded by FFmpeg and handed back to the page (desktop/addons/hap-convert.mjs)
    const hapConvert = mod.createHapConvertService({ tmpRoot: join(tmpdir(), 'rsmps-hap-convert'), binary: () => mgr.binary('ffmpeg') });
    // Use in other apps: the Output as a camera and a microphone (desktop/addons/virtual-out.mjs). Nothing starts until the page asks.
    const vcam = mod.createVirtualOutService({ platform: process.platform, exe: app.isPackaged ? join(process.resourcesPath, 'camera', process.platform === 'darwin' ? 'rsmps-camera' : 'rsmps-camera.exe') : null, binary: () => mgr.binary('ffmpeg') });
    addons = { mgr, exporter, live, vcam, hapConvert, mod, splat, cameraTrack, prep, bad, badCatalogue: bad && mod.parseCatalogue(bad.catalogue, { allowLocalHttp: true }), platformKey };
    return addons;
  } catch (err) {
    addons = null;
    console.warn('Add-ons unavailable:', err?.message ?? err);
    return null;
  }
}

const readBody = async (request) => Buffer.from(await request.arrayBuffer());
const readJson = async (request) => {
  try {
    return JSON.parse((await readBody(request)).toString('utf8') || '{}');
  } catch {
    return {};
  }
};

async function confirmInstall(info) {
  if (smoke) return true;
  const d = info.download;
  const r = await dialog.showMessageBox(win ?? undefined, {
    type: 'question',
    title: 'Install add-on',
    message: `Download ${info.name} ${d.version}?`,
    detail: [info.title, '', `Licence: ${d.license.name}`, `Source: ${d.source.name}`, `Downloaded from: ${d.host}`, `Size: about ${d.sizeLabel}`, ...(info.notice ? ['', info.notice] : []), '', 'RSMPS does not include or host this program. The file is checked against a known checksum before it is used. You can remove it again at any time.'].join('\n'),
    buttons: ['Download and install', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return r.response === 0;
}

/** The FFmpeg add-on's entry also lists which of the optional encoders it has (DXV, HAP...), so the renderer can grey out what is missing. */
async function withEncoders(info) {
  if (!info || info.id !== 'ffmpeg' || !info.installed || !addons) return info;
  return { ...info, encoders: await addons.exporter.encoders() };
}

async function withEncodersList(list) {
  return { ...list, addons: await Promise.all(list.addons.map(withEncoders)) };
}

async function handleAddons(request, rel) {
  if (!addons) return json({ error: 'Add-ons are not available in this build.' }, 503);
  const { mgr } = addons;
  const parts = rel.split('/').slice(3); // after /__rsmps/addons
  if (parts.length === 0) return request.method === 'GET' ? json(await withEncodersList(await mgr.list())) : new Response('Method not allowed', { status: 405 });
  const [id, action] = parts;
  const info = await mgr.get(id);
  if (!info) return json({ error: 'Unknown add-on.' }, 404);
  if (!action) return request.method === 'GET' ? json(await withEncoders(info)) : new Response('Method not allowed', { status: 405 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (action === 'install') {
    if (!info.download) return json({ ...info, error: `No download is offered for this platform. Use Locate to pick ${info.name} if you already have it.` }, 400);
    if (info.state === 'installing') return json(info);
    if (!(await confirmInstall(info))) return json({ ...info, declined: true });
    void mgr.install(id);
    return json(await withEncoders(await mgr.get(id)));
  }
  if (action === 'cancel') {
    mgr.cancel(id);
    return json(await withEncoders(await mgr.get(id)));
  }
  if (action === 'remove') {
    mgr.remove(id);
    return json(await withEncoders(await mgr.get(id)));
  }
  if (action === 'locate') {
    // Only a native file dialog can name the program to run; the renderer never supplies a path.
    if (!info.canLocate) return json({ ...info, error: 'This add-on cannot be located.' }, 400);
    const r = await dialog.showOpenDialog(win ?? undefined, { title: `Choose your ${info.name} program`, properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] });
    if (r.canceled || !r.filePaths[0]) return json({ ...(await withEncoders(await mgr.get(id))), canceled: true });
    try {
      await mgr.locate(id, r.filePaths[0]);
    } catch (err) {
      return json({ ...(await mgr.get(id)), error: String(err?.message ?? err) }, 400);
    }
    return json(await withEncoders(await mgr.get(id)));
  }
  return new Response('Not found', { status: 404 });
}

const bytesResponse = (buf) => new Response(buf, { status: 200, headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': csp() } });

async function handleExport(request, rel, url) {
  if (!addons) return json({ error: 'Add-ons are not available in this build.' }, 503);
  const { mgr, exporter, mod } = addons;
  try {
    // Files the app writes itself (same origin checks as every /__rsmps endpoint, see handleInternal). The path comes from the native Save dialog only.
    if (rel.startsWith('/__rsmps/export/file/')) {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      const fp = rel.split('/').slice(4); // after /__rsmps/export/file
      if (fp[0] === 'start') return json(await exporter.fileStart(await readJson(request)));
      const [fid, faction] = fp;
      if (faction === 'write') return json(exporter.fileWrite(fid, Number(url.searchParams.get('at')), await readBody(request)));
      if (faction === 'finish') return json(exporter.fileFinish(fid));
      if (faction === 'cancel') return json(exporter.fileCancel(fid));
      return new Response('Not found', { status: 404 });
    }
    const parts = rel.split('/').slice(4); // after /__rsmps/export/ffmpeg
    if (parts.length === 0) {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      const b = await mgr.get('ffmpeg');
      return json({ available: !!b?.installed, source: b?.installed?.source ?? null, version: b?.installed?.version ?? null, codecs: exporter.codecs(), encoders: b?.installed ? await exporter.encoders() : null, active: exporter.sessions.size > 0 });
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (parts[0] === 'start') return json(await exporter.start(await readJson(request)));
    if (parts[0] === 'still') return bytesResponse(await exporter.still(Object.fromEntries(url.searchParams), await readBody(request)));
    if (parts[0] === 'sound') return bytesResponse(await exporter.sound(Object.fromEntries(url.searchParams), await readBody(request)));
    const [id, action] = parts;
    if (action === 'audio') return json(await exporter.audio(id, await readBody(request)));
    if (action === 'frame') return json(await exporter.frame(id, await readBody(request)));
    if (action === 'finish') return json(await exporter.finish(id));
    if (action === 'cancel') return json(await exporter.cancel(id));
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.ExportError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

// ---- Go live (desktop/addons/live.mjs) --------------------------------------------------------------------------------------

const LIVE_MAX_CHUNK = 64 * 1024 * 1024;

/**
 * Same origin checks as every /__rsmps endpoint (handleInternal).
 *   GET  live            what is possible here and what is running
 *   POST live/start      { service, key, url, width, height, fps, videoKbps, audioKbps, hasAudio }
 *   POST live/chunk?id=  the next piece of the page's recording (bytes)
 *   POST live/stop?id=
 */
async function handleLive(request, rel, url) {
  if (!addons) return json({ error: 'Add-ons are not available in this build.' }, 503);
  const { mgr, live, mod } = addons;
  try {
    const action = rel.split('/')[3] ?? '';
    if (action === '') {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      const b = await mgr.get('ffmpeg');
      return json({ available: !!b?.installed, services: live.services(), ...live.status() });
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (action === 'start') return json(await live.start(await readJson(request)));
    if (action === 'chunk') {
      const body = await readBody(request);
      if (body.byteLength > LIVE_MAX_CHUNK) return json({ error: 'That piece is too large.' }, 413);
      return json(await live.chunk(String(url.searchParams.get('id') ?? ''), body));
    }
    if (action === 'stop') return json(await live.stop(url.searchParams.get('id') ?? undefined));
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.LiveError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

// ---- Use in other apps (desktop/addons/virtual-out.mjs) ---------------------------------------------------------------------

/**
 * Same origin checks as every /__rsmps endpoint (handleInternal).
 *   GET  vcam/status        { platform, camera, device, cameraRunning, micRunning, error }
 *   POST vcam/setup         register the Windows camera (asks Windows for permission)
 *   POST vcam/remove        unregister it
 *   POST vcam/camera-start  { width, height, fps } from the fixed list
 *   POST vcam/camera-stop
 *   POST vcam/frame         one picture, raw RGBA, width x height x 4 bytes -> { accepted }
 *   POST vcam/mic-start / vcam/mic-stop   Linux only: the virtual microphone
 */
async function handleVcam(request, rel) {
  if (!addons) return json({ error: 'Add-ons are not available in this build.' }, 503);
  const { vcam, mod } = addons;
  try {
    const action = rel.split('/')[3] ?? '';
    if (action === 'status') {
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      return json(await vcam.status());
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (action === 'setup') return json(await vcam.setup());
    if (action === 'remove') return json(await vcam.remove());
    if (action === 'camera-start') return json(await vcam.cameraStart(await readJson(request)));
    if (action === 'camera-stop') return json(await vcam.cameraStop());
    if (action === 'frame') return json({ accepted: vcam.frame(await readBody(request)) });
    if (action === 'mic-start') return json(await vcam.micStart());
    if (action === 'mic-stop') return json(await vcam.micStop());
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.VirtualOutError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

// ---- Fast copy as HAP (desktop/addons/hap-convert.mjs) ----------------------------------------------------------------------

/**
 * Same origin checks as every /__rsmps endpoint (handleInternal).
 *   GET  hap-convert                     is there an FFmpeg, and can it write HAP
 *   POST hap-convert/start               { format, width, height, maxSide, duration, fps, ext } -> { id, width, height, estimate }
 *   POST hap-convert/<id>/chunk          the next piece of the clip (bytes)
 *   POST hap-convert/<id>/run            start FFmpeg
 *   GET  hap-convert/<id>                { state, fraction, bytes, error }
 *   GET  hap-convert/<id>/result?at=&length=   a piece of the finished file (bytes)
 *   POST hap-convert/<id>/cancel         stop and delete the work folder (also the normal end)
 */
async function handleHapConvert(request, rel, url) {
  if (!addons?.hapConvert) return json({ error: 'Add-ons are not available in this build.' }, 503);
  const { hapConvert, mod } = addons;
  const parts = rel.split('/').slice(3); // after /__rsmps/hap-convert
  const get = request.method === 'GET';
  try {
    if (parts.length === 0) return get ? json(await hapConvert.info()) : new Response('Method not allowed', { status: 405 });
    if (parts[0] === 'start') return request.method === 'POST' ? json(await hapConvert.start(await readJson(request))) : new Response('Method not allowed', { status: 405 });
    const [id, action] = parts;
    if (!action) return get ? json(hapConvert.status(id)) : new Response('Method not allowed', { status: 405 });
    if (action === 'result') return get ? bytesResponse(hapConvert.read(id, Number(url.searchParams.get('at')), Number(url.searchParams.get('length')))) : new Response('Method not allowed', { status: 405 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (action === 'chunk') return json(hapConvert.chunk(id, await readBody(request)));
    if (action === 'run') return json(hapConvert.run(id));
    if (action === 'cancel') return json(hapConvert.cancel(id));
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.HapConvertError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

// ---- Splat from Video (desktop/addons/splat-train.mjs) ---------------------------------------------------------------------------

const SPLAT_MAX_FRAME = 24 * 1024 * 1024;

/** Same origin checks as every /__rsmps endpoint (handleInternal). Frames arrive one per request; results are read back, then disposed. */
async function handleSplatTrain(request, rel, url) {
  if (!addons?.splat) return json({ error: 'Splat from Video is not available in this build.' }, 503);
  const { splat, mod } = addons;
  const parts = rel.split('/').slice(3); // after /__rsmps/splat-train
  try {
    if (parts.length === 0) return request.method === 'GET' ? json(await splat.status()) : new Response('Method not allowed', { status: 405 });
    if (parts[0] === 'start') return request.method === 'POST' ? json(splat.create()) : new Response('Method not allowed', { status: 405 });
    const [id, action, what] = parts;
    if (!action) return request.method === 'GET' ? json(splat.get(id)) : new Response('Method not allowed', { status: 405 });
    if (action === 'result' && request.method === 'GET') {
      const body = splat.result(id, what);
      return new Response(body, { headers: { 'content-type': what === 'ply' ? 'application/octet-stream' : 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (action === 'frame') {
      if (Number(request.headers.get('content-length') ?? 0) > SPLAT_MAX_FRAME) return json({ error: 'A frame must be at most 24 MB.' }, 413);
      return json(splat.addFrame(id, url.searchParams.get('name') ?? '', await readBody(request)));
    }
    if (action === 'run') return json(splat.run(id, await readJson(request)));
    if (action === 'cancel') return json(splat.cancel(id));
    if (action === 'dispose') return json(await splat.dispose(id));
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.SplatTrainError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

// ---- Track Camera (desktop/addons/camera-track.mjs) ------------------------------------------------------------------------------

/** Same origin checks as every /__rsmps endpoint (handleInternal). Frames arrive one per request; the solved model is read back, then disposed. */
async function handleCameraTrack(request, rel, url) {
  if (!addons?.cameraTrack) return json({ error: 'Track Camera is not available in this build.' }, 503);
  const { cameraTrack: svc, mod } = addons;
  const parts = rel.split('/').slice(3); // after /__rsmps/camera-track
  try {
    if (parts.length === 0) return request.method === 'GET' ? json(await svc.status()) : new Response('Method not allowed', { status: 405 });
    if (parts[0] === 'start') return request.method === 'POST' ? json(svc.create()) : new Response('Method not allowed', { status: 405 });
    const [id, action, what] = parts;
    if (!action) return request.method === 'GET' ? json(svc.get(id)) : new Response('Method not allowed', { status: 405 });
    if (action === 'result' && request.method === 'GET') return new Response(svc.result(id, what), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    if (action === 'frame') {
      if (Number(request.headers.get('content-length') ?? 0) > SPLAT_MAX_FRAME) return json({ error: 'A frame must be at most 24 MB.' }, 413);
      return json(svc.addFrame(id, url.searchParams.get('name') ?? '', await readBody(request)));
    }
    if (action === 'run') return json(svc.run(id, await readJson(request)));
    if (action === 'cancel') return json(svc.cancel(id));
    if (action === 'dispose') return json(await svc.dispose(id));
    return new Response('Not found', { status: 404 });
  } catch (err) {
    if (err instanceof mod.CameraTrackError) return json({ error: err.message }, err.status);
    return json({ error: String(err?.message ?? err) }, 500);
  }
}

/** The Windows installer's optional "download FFmpeg" tick leaves a request file; the SAME in-app install flow runs, nothing else downloads. */
async function processAddonRequests() {
  const file = join(app.getPath('userData'), 'addon-requests.json');
  let req;
  try {
    req = JSON.parse(readFileSync(file, 'utf8'));
    rmSync(file, { force: true });
  } catch {
    return;
  }
  for (const id of Object.keys(req ?? {})) {
    if (req[id] !== true || !addons) continue;
    const info = await addons.mgr.get(id);
    if (!info?.download || info.installed) continue;
    await addons.mgr.install(id);
    const after = await addons.mgr.get(id);
    if (after.state === 'error' && win) dialog.showMessageBox(win, { type: 'error', title: 'Add-on', message: `${info.name} could not be installed.`, detail: `${after.error}\n\nYou can try again from the Plugins dialog (Official add-ons).` });
  }
}

// ---- policies ----------------------------------------------------------------------------------------------------

/** Open only well-formed https links in the system browser. Everything else is dropped. */
function openExternalSafe(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && !u.username && !u.password) void shell.openExternal(u.toString());
  } catch {
    /* ignore malformed URLs */
  }
}

function installSessionPolicies(ses) {
  // Camera + microphone ("media") and MIDI for the app's own origin only. Everything else is denied.
  const allowed = new Set(['media', 'midi', 'display-capture']);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = originOf(details.requestingUrl);
    callback(allowed.has(permission) && origin === appOrigin && wc === win?.webContents);
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowed.has(permission) && (requestingOrigin === appOrigin || originOf(requestingOrigin) === appOrigin));
  ses.setDevicePermissionHandler(() => false);
  // Screen Capture: getDisplayMedia is answered with the one source the page chose in its own picker (capture/choose), and only
  // for the app's main window. With no choice pending the request is refused, so nothing can start a capture silently.
  ses.setDisplayMediaRequestHandler(
    (request, callback) => {
      void (async () => {
        const refuse = () => {
          try {
            callback({});
          } catch {
            /* already answered */
          }
        };
        try {
          const main = win && !win.isDestroyed() ? win.webContents.mainFrame : null;
          const fromApp = requestFromApp(request, main, appOrigin);
          const choice = capturePending.take(); // taken (and so used up) even when refused
          if (!fromApp || !choice) {
            console.warn('[capture] refused:', !fromApp ? `not from the app window (origin ${request.securityOrigin}, frame ${request.frame?.url ?? 'none'})` : 'no choice pending');
            return refuse();
          }
          // the chosen source as the system lists it; RSMPS's own window is not always listed, so its id alone (the form Electron accepts) is used then
          const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
          const ownId = win && !win.isDestroyed() ? win.getMediaSourceId() : '';
          const source = all.find((s) => s.id === choice.id) ?? (choice.id === ownId ? { id: ownId, name: 'RSMPS' } : null);
          if (!source) {
            console.warn('[capture] refused: the chosen source is gone', choice.id);
            return refuse();
          }
          const loopback = loopbackFor(process.platform, choice.audio && request.audioRequested);
          callback(loopback ? { video: source, audio: loopback } : { video: source });
        } catch {
          refuse();
        }
      })();
    },
    { useSystemPicker: false },
  );
}

// The renderer's own WebSocket to the phone server (wss://127.0.0.1:<port>) uses a self-signed certificate. Trust exactly
// that certificate (matched by fingerprint) for this app's window, our own host names and our port. Certificate checking
// is not disabled anywhere else: every other certificate error keeps failing.
app.on('certificate-error', (event, wc, url, _error, certificate, callback) => {
  let ok = false;
  try {
    const u = new URL(url);
    ok = !!phone && phone.state === 'on' && wc === win?.webContents && (u.protocol === 'wss:' || u.protocol === 'https:') && Number(u.port) === phone.port && phone.hosts().includes(u.hostname) && phone.isOurCertificate(certificate.fingerprint);
  } catch {
    /* untrusted */
  }
  if (ok) event.preventDefault();
  callback(ok);
});

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
  // A Web Page node's hidden window: it may browse the web (http and https) like a browser tab, but it opens no windows and never
  // hands anything to the system browser.
  if (isWebPageContents(contents)) {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (e, target) => {
      if (!/^https?:/i.test(target)) e.preventDefault();
    });
    return;
  }
  // the hidden drawing windows go nowhere else and open nothing, the system browser included
  if (isDrawContents(contents)) {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (e) => e.preventDefault());
    return;
  }
  contents.setWindowOpenHandler(({ url, frameName, features }) => {
    // The output window (performance mode): the app's own blank popup, opened by the main window only. Nothing else may open a window.
    if (isOutputFrame(frameName) && (url === 'about:blank' || url === '') && contents === win?.webContents) {
      return { action: 'allow', overrideBrowserWindowOptions: outputWindowOptions(String(features ?? '')) };
    }
    // A panel popped out of the main window (Media, Inspector, Outputs, Data or Speed): the app's own blank popup, opened by the main window only.
    if (isPanelFrame(frameName) && (url === 'about:blank' || url === '') && contents === win?.webContents) {
      return { action: 'allow', overrideBrowserWindowOptions: panelWindowOptions(frameName, String(features ?? '')) };
    }
    openExternalSafe(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (child, details) => {
    hideMenuBar(child);
    if (isOutputFrame(details.frameName)) {
      // Esc leaves full screen (an output window opened with fs=1 is borderless; it stays where it is, as a window)
      child.webContents.on('before-input-event', (e, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape' && child.isFullScreen()) {
          e.preventDefault();
          child.setFullScreen(false);
        }
      });
      return;
    }
    if (!isPanelFrame(details.frameName)) return;
    panelWindows.add(child);
    child.on('closed', () => panelWindows.delete(child));
  });
  contents.on('will-navigate', (e, url) => {
    if (originOf(url) === appOrigin) return; // reloads
    e.preventDefault();
    openExternalSafe(url);
  });
});

// ---- window ------------------------------------------------------------------------------------------------------

/** Where the output window opens: `display=auto` = the first display that is not the main window's, `display=N` = the Nth display, `fs=1` = borderless full screen there (see displays.mjs). */
function outputWindowOptions(features) {
  const current = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  return outputOptions(features, screen.getAllDisplays(), current);
}

/** GET displays: the list for the display picker. POST displays/identify: every display shows its number for 3 s. */
async function handleDisplays(request, rel) {
  if (rel === '/__rsmps/displays') {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    return json({ displays: listDisplays(screen.getAllDisplays(), screen.getPrimaryDisplay().id) });
  }
  if (rel === '/__rsmps/displays/identify') {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    screen.getAllDisplays().forEach((d, i) => {
      const w = new BrowserWindow(identifyOptions(d));
      w.setIgnoreMouseEvents(true);
      w.once('ready-to-show', () => w.showInactive());
      void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(identifyHtml(i + 1))}`);
      setTimeout(() => {
        if (!w.isDestroyed()) w.close();
      }, 3000);
    });
    return json({ ok: true });
  }
  return new Response('Not found', { status: 404 });
}

/** Pop-out panel windows that are open; they close with the main window. */
const panelWindows = new Set();
const PANEL_TITLES = { media: 'Media', inspector: 'Inspector', outputs: 'Outputs', data: 'Data', viewer: 'Viewer' };

/** An ordinary resizable window for a popped-out panel. Size and place come from the features string (`width=..,left=..`) when given. */
function panelWindowOptions(frameName, features) {
  const num = (k) => {
    const m = new RegExp(`(?:^|,)\\s*${k}=(-?\\d+)`).exec(features);
    return m ? Number(m[1]) : undefined;
  };
  const w = Math.max(240, Math.min(2400, num('width') ?? 380));
  const h = Math.max(160, Math.min(2000, num('height') ?? 640));
  const opts = {
    width: w,
    height: h,
    minWidth: 240,
    minHeight: 160,
    autoHideMenuBar: true,
    backgroundColor: '#0d0f14',
    title: `RSMPS – ${frameName === 'rsmps-speed' ? 'Speed' : (PANEL_TITLES[frameName.replace('rsmps-panel-', '')] ?? 'Panel')}`,
    // A child of the main window: it always stays above it (and minimises and closes with it) but not above other apps. `parent` works
    // the same on Windows, macOS and Linux, so no global alwaysOnTop.
    parent: win && !win.isDestroyed() ? win : undefined,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  };
  let x = num('left');
  let y = num('top');
  if (x === undefined || y === undefined) {
    // beside the main window, on its display
    const b = win && !win.isDestroyed() ? win.getBounds() : screen.getPrimaryDisplay().workArea;
    x = b.x + Math.max(40, b.width - w - 60);
    y = b.y + 90;
  }
  // only where a display shows it (a remembered spot on a screen that has gone must not hide the panel)
  const seen = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return x + 80 > a.x && x < a.x + a.width - 80 && y + 40 > a.y && y < a.y + a.height - 40;
  });
  if (seen) {
    opts.x = x;
    opts.y = y;
  }
  return opts;
}

const statePath = () => join(app.getPath('userData'), 'window-state.json');

function loadState() {
  const fallback = { width: 1440, height: 900, maximized: false };
  try {
    const s = JSON.parse(readFileSync(statePath(), 'utf8'));
    if (!Number.isFinite(s.width) || !Number.isFinite(s.height)) return fallback;
    const out = { width: Math.max(800, s.width), height: Math.max(560, s.height), maximized: s.maximized === true };
    // Restore the position only if it is still on a connected display.
    if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
      const visible = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return s.x >= b.x - 20 && s.y >= b.y - 20 && s.x < b.x + b.width - 100 && s.y < b.y + b.height - 100;
      });
      if (visible) Object.assign(out, { x: s.x, y: s.y });
    }
    return out;
  } catch {
    return fallback;
  }
}

function trackState(w) {
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    if (w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
    const maximized = w.isMaximized();
    const b = maximized ? w.getNormalBounds() : w.getBounds();
    try {
      mkdirSync(dirname(statePath()), { recursive: true });
      writeFileSync(statePath(), JSON.stringify({ ...b, maximized }));
    } catch {
      /* state is a convenience only */
    }
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) w.on(ev, later);
  w.on('close', save);
}

const windowIcon = join(app.getAppPath(), 'icon.png');

function createWindow() {
  const st = smoke ? { width: 1280, height: 800, maximized: false } : loadState();
  const { maximized, ...bounds } = st;
  win = new BrowserWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: '#0d0f14',
    title: 'RSMPS',
    ...(process.platform !== 'darwin' && existsSync(windowIcon) ? { icon: windowIcon } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  hideMenuBar(win);
  // The page asks to stay while imported files are being written. Electron shows no dialog of its own: it would just not close.
  win.webContents.on('will-prevent-unload', (event) => {
    const r = dialog.showMessageBoxSync(win, { type: 'warning', title: 'RSMPS', message: 'Files are still being saved.', detail: 'Closing now may lose the files you just added.', buttons: ['Wait', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true });
    if (r === 1) event.preventDefault(); // in Electron this means: go ahead
  });
  win.once('ready-to-show', () => {
    if (smoke) return;
    if (maximized) win.maximize();
    win.show();
  });
  win.on('closed', () => {
    webpages.closeAll(); // the hidden page windows must not keep the app alive
    draw?.close();
    shot?.close();
    win = null;
    forgetMenuModel(); // its items would have nothing to run in
    for (const w of [...panelWindows]) if (!w.isDestroyed()) w.close();
  });
  // A reload or a crashed page cannot switch the camera helper or the Linux microphone off any more: do it here.
  win.webContents.on('render-process-gone', () => {
    addons?.vcam?.dispose();
    forgetMenuModel();
  });
  win.webContents.on('did-start-navigation', (e, _url, inPlace, isMainFrame) => {
    if ((e?.isMainFrame ?? isMainFrame) && !(e?.isSameDocument ?? inPlace)) {
      addons?.vcam?.dispose();
      forgetMenuModel();
    }
  });
  if (!smoke) trackState(win);
  void win.loadURL(devUrl ?? `${ORIGIN}/index.html`);
  if (!smoke) watchHealth(win);
  return win;
}

// ---- crash and hang recovery (policy in crash.mjs) ----------------------------------------------------------------------------

/** Reload the page with rendering paused (?safe=1): the project opens, nothing is evaluated. */
function reloadSafe(w) {
  if (!w || w.isDestroyed()) return;
  const wc = w.webContents;
  const current = wc.getURL();
  const target = !current || current.startsWith('chrome-error') ? (devUrl ?? `${ORIGIN}/index.html`) : current;
  void w.loadURL(withSafeParam(target));
}

let reloads = [];
let askingHang = false;

function watchHealth(w) {
  const wc = w.webContents;
  wc.on('unresponsive', async () => {
    if (askingHang || w.isDestroyed()) return;
    askingHang = true;
    try {
      const r = await dialog.showMessageBox(w, { type: 'warning', title: UNRESPONSIVE_DIALOG.title, message: UNRESPONSIVE_DIALOG.message, detail: UNRESPONSIVE_DIALOG.detail, buttons: UNRESPONSIVE_DIALOG.buttons, defaultId: 0, cancelId: 0, noLink: true });
      if (r.response === 1) reloadSafe(w);
    } finally {
      askingHang = false;
    }
  });
  wc.on('render-process-gone', (_e, d) => {
    const plan = onRendererGone(d.reason, reloads, Date.now());
    reloads = plan.recentReloads;
    if (plan.action === 'reload-safe') reloadSafe(w);
    else if (plan.action === 'ask') {
      void dialog.showMessageBox(w, { type: 'error', title: 'RSMPS keeps crashing', message: 'RSMPS crashed several times in a row.', detail: 'Reload in safe mode to open the project with rendering paused, or close the app. Your project is saved automatically and backups are in the app data folder (Project > Backups).', buttons: ['Reload in safe mode', 'Close'], defaultId: 0, cancelId: 1, noLink: true }).then((r) => (r.response === 0 ? reloadSafe(w) : w.close()));
    }
  });
}

app.on('child-process-gone', (_e, details) => {
  if (smoke || !win || !onChildGone(details.type, details.reason)) return;
  reloadSafe(win); // the GPU process died: the page's WebGPU device is gone with it
});

// ---- menu and About ------------------------------------------------------------------------------------------------

function showAbout() {
  const detail = [
    `Version ${app.getVersion()}`,
    'Licence: MIT. The source is free; this build is a convenience package of it.',
    `Source: ${HOMEPAGE}`,
    '',
    `Electron ${process.versions.electron} / Chromium ${process.versions.chrome} / Node ${process.versions.node}`,
    'Third-party licences: THIRD_PARTY_LICENSES.txt in the application resources folder.',
    '',
    'The app asks GitHub once a day whether a newer version exists and sends nothing else. Turn it off in the About dialog inside the app.',
    '',
    NOT_AFFILIATED,
  ].join('\n');
  const opts = { type: 'info', title: 'About RSMPS', message: 'RipScorpy Media Processing Suite (RSMPS)', detail, buttons: ['OK', 'Source code', 'Support on Ko-fi'], defaultId: 0, cancelId: 0, noLink: true };
  (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then((r) => {
    if (r.response === 1) openExternalSafe(HOMEPAGE);
    if (r.response === 2) openExternalSafe(KOFI);
  });
}

function phoneMenu() {
  const st = phone?.state ?? 'off';
  const names = { off: 'Off', starting: 'Starting...', on: 'On', error: 'Error' };
  const items = [
    {
      label: `Phone link: ${names[st]}${st === 'off' ? ' (click to turn on)' : st === 'on' ? ' (click to turn off)' : ''}`,
      enabled: !!phone && st !== 'starting',
      click: async () => {
        if (!phone) return;
        if (phone.state === 'on') await phone.stop();
        else {
          const r = await phoneStart();
          if (r.state === 'error' && win) dialog.showMessageBox(win, { type: 'error', title: 'Phone link', message: 'The phone link could not start.', detail: r.error ?? '' });
        }
      },
    },
  ];
  if (phone && st === 'on') {
    items.push({ type: 'separator' }, { label: 'Addresses a phone can use (click to copy):', enabled: false });
    for (const c of phone.info().candidates) items.push({ label: `  ${c.url}  ${c.label}`, click: () => clipboard.writeText(c.url) });
  }
  if (phone) {
    items.push(
      { type: 'separator' },
      { label: 'Use Tailscale certificate when available', type: 'checkbox', checked: phone.settings.tailscale, click: (i) => phone.setSettings({ tailscale: i.checked }) },
      { label: 'Ask before opening the port', type: 'checkbox', checked: phone.settings.consent !== 'allow', click: (i) => phone.setSettings({ consent: i.checked ? 'ask' : 'allow' }) },
    );
  }
  return { label: 'Phone', submenu: items };
}

function buildMenu() {
  const link = (label, url) => ({ label, click: () => openExternalSafe(url) });
  const help = [
    link('Documentation', `${HOMEPAGE}#readme`),
    link('Report an issue', `${HOMEPAGE}/issues`),
    link('Source code (MIT)', HOMEPAGE),
    link('Support on Ko-fi', KOFI),
  ];
  if (macMenu) {
    const run = (id) => {
      void runPageItem(id);
      buildMenu(); // a tick flips by itself when clicked; show the page's state until it posts the new one
    };
    Menu.setApplicationMenu(Menu.buildFromTemplate(macTemplate({ model: menuModel, appName: app.name, about: showAbout, phone: phoneMenu(), reloadSafe: () => reloadSafe(win), help, run, edit: editCommand })));
    return;
  }
  // Windows and Linux: hidden (hideMenuBar); it is here for its keys (reload, zoom, full screen, developer tools, close, the text field edits).
  const template = [
    { label: 'File', submenu: [{ role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { label: 'Reload in safe mode (rendering paused)', click: () => reloadSafe(win) },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
    phoneMenu(),
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
    { role: 'help', submenu: [...help, { type: 'separator' }, { label: 'About RSMPS', click: showAbout }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  for (const w of BrowserWindow.getAllWindows()) w.setMenuBarVisibility(false);
}

// ---- smoke test ----------------------------------------------------------------------------------------------------

/** Loads the app, waits for the UI to leave the boot screen, checks WebGPU, prints a JSON result, exits 0 or 1. */
async function runSmokeTest(w, phoneMod) {
  const timeoutMs = Number(option('smoke-timeout')) || (smokeAssistant ? 600000 : smokePhone ? 120000 : 60000);
  const out = option('smoke-out') ?? join(tmpdir(), 'rsmps-smoke.json');
  const started = Date.now();
  const result = { ok: false, version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch, packaged: app.isPackaged, origin: appOrigin, consoleErrors: [] };
  w.webContents.on('console-message', (e) => {
    if ((e.level === 'error' || e.level === 3) && result.consoleErrors.length < 10) result.consoleErrors.push(String(e.message).slice(0, 300));
  });
  w.webContents.on('render-process-gone', (_e, d) => {
    result.error = `renderer gone: ${d.reason}`;
  });
  let done = false;
  const finish = (code) => {
    if (done) return;
    done = true;
    result.ok = code === 0;
    result.ms = Date.now() - started;
    const json = JSON.stringify(result, null, 2);
    try {
      writeFileSync(out, json);
    } catch {
      /* stdout still has it */
    }
    process.stdout.write(json + '\n', () => app.exit(code));
  };
  const timer = setTimeout(() => {
    result.error ??= `timeout after ${timeoutMs} ms`;
    finish(1);
  }, timeoutMs);
  try {
    // Ready = React rendered something other than the boot screen. Error = the boot screen's error state.
    const probe = `(() => { const r = document.getElementById('root'); if (!r || !r.firstElementChild) return 'loading';
      if (r.querySelector('.rs-boot--error')) return 'error:' + (r.querySelector('.rs-boot__msg')?.textContent || '');
      return r.querySelector('.rs-boot') ? 'booting' : 'ready'; })()`;
    let state = 'loading';
    while (Date.now() - started < timeoutMs) {
      if (w.isDestroyed() || result.error) break;
      state = await w.webContents.executeJavaScript(probe).catch(() => 'loading');
      if (state === 'ready' || state.startsWith('error:')) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    result.uiState = state;
    result.webgpu = await w.webContents.executeJavaScript(`(async () => {
      if (!navigator.gpu) return { available: false };
      const a = await navigator.gpu.requestAdapter();
      if (!a) return { available: true, adapter: false };
      const i = a.info || {};
      return { available: true, adapter: true, vendor: i.vendor, architecture: i.architecture, description: i.description, features: a.features.size };
    })()`);
    if (smokePhone && state === 'ready' && result.webgpu.adapter) {
      if (!phone || !phoneMod) result.error ??= 'phone service not loaded';
      else {
        const evalInPage = (js) => w.webContents.executeJavaScript(js);
        const pre = await evalInPage("fetch('app://rsmps/__rsmps/lan-info').then((r) => r.json())");
        const get405 = await evalInPage("fetch('app://rsmps/__rsmps/lan-start').then((r) => r.status)");
        result.phoneChecks = []; result.phone = await phoneMod.runPhoneSmoke(phone, { sink: result.phoneChecks, userData: app.getPath('userData'), appOrigin: ORIGIN, evalInPage });
        result.phone.checks.unshift(
          { name: 'renderer lan-info says off + desktop', ok: pre.desktop === true && pre.state === 'off' && pre.lan === false && /^wss:\/\/127\.0\.0\.1:\d+$/.test(pre.ws), detail: { state: pre.state, ws: pre.ws, origins: pre.origins.length } },
          { name: 'GET lan-start is refused (405)', ok: get405 === 405 },
        );
        const started = await evalInPage("fetch('app://rsmps/__rsmps/lan-start', { method: 'POST' }).then((r) => r.json())");
        const on = await evalInPage("fetch('app://rsmps/__rsmps/lan-info').then((r) => r.json())");
        const stopped = await evalInPage("fetch('app://rsmps/__rsmps/lan-stop', { method: 'POST' }).then((r) => r.json())");
        result.phone.checks.push(
          { name: 'renderer POST lan-start turns it on', ok: started.state === 'on' && on.state === 'on' && on.lan === true && on.origins.every((o) => o.startsWith('https://')), detail: { origins: on.origins.length } },
          { name: 'renderer POST lan-stop turns it off', ok: stopped.state === 'off' },
        );
        result.phone.failed = result.phone.checks.filter((c) => !c.ok).map((c) => c.name);
        result.phone.ok = result.phone.failed.length === 0;
        if (!result.phone.ok) result.error ??= 'phone smoke failed: ' + result.phone.failed.join(', ');
      }
    }
    if (smokeAddons && state === 'ready') {
      if (!addons) result.error ??= 'add-ons not loaded';
      else {
        result.addonChecks = [];
        const badDir = join(app.getPath('userData'), 'bad');
        result.addons = await addons.mod.runAddonSmoke(addons.mgr, {
          sink: result.addonChecks,
          evalInPage: (js) => w.webContents.executeJavaScript(js),
          ffmpegPath: smokeFfmpeg,
          userData: app.getPath('userData'),
          makeBadManager: () => addons.mod.createAddonManager({ userData: badDir, catalogue: addons.badCatalogue, platformKey: addons.platformKey, allowLocalHttp: true, detectSystem: false }),
        });
        addons.prep?.close();
        addons.bad?.close();
        if (!result.addons.ok) result.error ??= 'addon smoke failed: ' + result.addons.failed.join(', ');
      }
    }
    if (smokeAssistant && state === 'ready') {
      await (mcpLoading ??= loadMcp());
      if (!mcp) result.error ??= 'MCP server not loaded';
      else {
        const mod = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'smoke-assistant.mjs')).toString());
        result.assistant = await mod.runAssistantSmoke(mcp, { out: option('smoke-files') });
        if (!result.assistant.ok) result.error ??= 'assistant smoke failed: ' + result.assistant.failed.join(', ');
      }
    }
    if (state !== 'ready') result.error ??= `UI did not become ready (${state})`;
    else if (!result.webgpu.adapter) result.error ??= 'navigator.gpu returned no adapter';
  } catch (err) {
    result.error ??= String(err);
  }
  clearTimeout(timer);
  finish(result.error ? 1 : 0);
}

// ---- lifecycle ------------------------------------------------------------------------------------------------------

if (gotLock) {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('before-quit', (event) => {
    // first, so that nothing more is saved; the quit waits a moment only while something is being made, for its half-made file to be
    // removed (on macOS a quit that waits also calls off a log out)
    const making = mcp?.busy;
    const stopped = mcp?.stop();
    const stopping = making ? stopped : null;
    webpages.closeAll();
    draw?.dispose();
    shot?.dispose();
    void phone?.stop();
    if (stopping) {
      event.preventDefault();
      void Promise.race([stopping, new Promise((ok) => setTimeout(ok, 2000))]).finally(() => app.quit());
    }
    void addons?.exporter.disposeAll();
    addons?.live?.dispose(); // never leave an FFmpeg streaming after the app is gone
    addons?.vcam?.dispose(); // nor the camera helper, nor the virtual microphone
    addons?.hapConvert?.disposeAll(); // nor one converting, nor its work folders
    void addons?.splat?.disposeAll(); // kills a running COLMAP / Brush and deletes its work folder
    void addons?.cameraTrack?.disposeAll(); // kills a running COLMAP and deletes its work folder
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    // not counted by all windows: the hidden drawing and web page windows are not something to come back to
    if (!win) createWindow();
  });

  // No top-level await on whenReady(): in an ES module main, Electron emits `ready` only after the module has loaded.
  void app.whenReady().then(async () => {
    app.setAboutPanelOptions({ applicationName: 'RSMPS', applicationVersion: app.getVersion(), copyright: 'MIT licence', website: HOMEPAGE });
    const phoneMod = devUrl ? null : await loadPhone();
    if (smokePhone && phone) phone.setSettings({ consent: 'allow' });
    mcpLoading = loadMcp(); // not awaited: start-up does not wait for it
    if (!devUrl) await loadAddons();
    await loadUpdater();
    if (!devUrl) registerAppProtocol();
    installSessionPolicies(session.defaultSession);
    buildMenu();
    const w = createWindow();
    if (smoke) void runSmokeTest(w, phoneMod);
    else {
      void processAddonRequests();
      try {
        refreshCommand(commandOptions()); // an update moved the app: the `rsmps` command follows it
      } catch (err) {
        console.warn('The rsmps command could not be updated:', err?.message ?? err);
      }
    }
  });
}
