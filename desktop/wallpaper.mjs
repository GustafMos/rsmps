// The live wallpaper's process: the same program, started with --wallpaper (docs/WALLPAPER.md). It is separate from the editor, has a
// Chromium profile and a single instance lock of its own, owns one window (the player page), the tray icon and the pausing. The native
// helper puts the window behind the desktop icons and says when something covers it. No network, no permissions, nothing leaves.
import { app, BrowserWindow, Menu, Tray, nativeImage, net, powerMonitor, protocol, screen, session } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { serveFile } from './serve-web.mjs';
import { createLimiter, createStore, parseHelperLine, pauseReason, pidAlive, trayModel, validPath } from './wallpaper-files.mjs';
import { helperPath } from './wallpaper-helper.mjs';

const ORIGIN = 'app://rsmps';
// The page's own session. Not the default one: the protocol handler reads the files through that, and the page's filter would block it.
const PARTITION = 'persist:wallpaper';
const argv = process.argv.slice(1);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const stopAsked = flag('stop');
const keepAutostart = flag('keep-autostart'); // the installer's stop: what the person chose at sign-in stays

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  app.commandLine.appendSwitch('enable-features', 'Vulkan');
}
// Windows would otherwise call a window behind the desktop icons "covered" and stop drawing it.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const rootOption = !app.isPackaged || flag('wallpaper-test') ? option('wallpaper-root') : undefined;
const root = rootOption || join(app.getPath('userData'), 'wallpaper');
mkdirSync(join(root, 'profile'), { recursive: true });
app.setPath('userData', join(root, 'profile'));
// names the "Start with Windows" entry (the installer removes it by this name)
app.setAppUserModelId('rip.scorpy.rsmps.wallpaper');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

const store = createStore(root);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!app.requestSingleInstanceLock({ stop: stopAsked, keepAutostart })) {
  // a running one has been told; a --stop waits for it to be gone, so that an installer can replace the files
  if (stopAsked) {
    const pid = store.readState()?.pid;
    for (let i = 0; i < 80 && pidAlive(pid); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  app.exit(0);
} else if (stopAsked) {
  app.exit(0); // none is running
} else {
  run();
}

function run() {
  /** @type {BrowserWindow | null} */
  let win = null;
  /** @type {import('node:child_process').ChildProcess | null} */
  let helper = null;
  /** @type {Tray | null} */
  let tray = null;
  let slot = null;
  let title = '';
  let ready = false;
  let shown = false;
  let failed = '';
  let desktop = '';
  let quitting = false;
  let loads = 0;
  let againTimer = null;
  let written = '';
  let menuWritten = '';
  const flags = { user: false, locked: false, asleep: false, cover: 'none' };
  const lostLimit = createLimiter();
  const crashLimit = createLimiter();

  // ---- state.json and the tray icon ---------------------------------------------------------------------------------------

  const loginItem = { path: process.execPath, args: ['--wallpaper'] };
  const canAutostart = () => app.isPackaged && process.platform === 'win32';
  const autostart = () => (canAutostart() ? app.getLoginItemSettings(loginItem).openAtLogin : null);
  const setAutostart = (on) => {
    if (canAutostart()) app.setLoginItemSettings({ ...loginItem, openAtLogin: on });
  };

  function publish() {
    const reason = pauseReason(flags);
    const state = quitting ? 'stopped' : failed ? 'error' : !ready || !desktop ? 'starting' : reason ? 'paused' : 'playing';
    const next = { pid: process.pid, state, reason: state === 'paused' ? reason : '', message: failed, desktop };
    const key = JSON.stringify(next);
    if (key !== written) {
      written = key;
      try {
        store.writeState(next);
      } catch (err) {
        console.warn('[wallpaper] state.json:', err?.message ?? err);
      }
    }
    updateTray();
  }

  function updateTray() {
    if (!tray || quitting) return;
    const model = trayModel({ title: failed ? 'Wallpaper problem' : title, paused: flags.user, autostart: autostart() });
    const key = JSON.stringify(model) + failed;
    if (key === menuWritten) return;
    menuWritten = key;
    const clicks = {
      pause: () => setUser(true),
      play: () => setUser(false),
      autostart: (item) => {
        setAutostart(item.checked);
        menuWritten = '';
        updateTray();
      },
      open: openEditor,
      stop: () => void stop(),
    };
    tray.setContextMenu(Menu.buildFromTemplate(model.map(({ id, ...item }) => (clicks[id] ? { ...item, click: clicks[id] } : item))));
    tray.setToolTip(failed ? `RSMPS wallpaper: ${failed}`.slice(0, 120) : 'RSMPS wallpaper');
  }

  function makeTray() {
    const icon = [join(app.getAppPath(), 'icon.png'), join(app.getAppPath(), '..', 'public', 'favicon-32.png')].find((f) => existsSync(f));
    const image = icon ? nativeImage.createFromPath(icon).resize({ width: 32, height: 32 }) : nativeImage.createEmpty();
    try {
      tray = new Tray(image);
      tray.on('click', () => tray?.popUpContextMenu());
    } catch (err) {
      console.warn('[wallpaper] no tray icon:', err?.message ?? err);
    }
  }

  function openEditor() {
    const child = spawn(process.execPath, app.isPackaged ? [] : [join(app.getAppPath(), 'entry.mjs'), ...argv.filter((a) => a === '--no-sandbox')], { detached: true, stdio: 'ignore' });
    child.on('error', (err) => console.warn('[wallpaper] could not open RSMPS:', err.message));
    child.unref();
  }

  // ---- pausing ------------------------------------------------------------------------------------------------------------

  /** Ask the page. Null when there is no page to ask. */
  async function page(call) {
    const w = win;
    if (!w || w.isDestroyed()) return null;
    try {
      return await w.webContents.executeJavaScript(`window.__rsmpsWallpaper?.${call} ?? null`);
    } catch {
      return null;
    }
  }

  function applyPause() {
    void page(pauseReason(flags) ? 'pause()' : 'play()');
    publish();
  }

  function setUser(on) {
    flags.user = on;
    applyPause();
  }

  // ---- the window and the helper ------------------------------------------------------------------------------------------

  function createWindow() {
    const bounds = screen.getPrimaryDisplay().bounds;
    const w = new BrowserWindow({
      ...bounds,
      frame: false,
      thickFrame: false, // with it, a frameless window keeps invisible resize borders: a gap at the left and right of the screen
      hasShadow: false,
      roundedCorners: false,
      focusable: false,
      skipTaskbar: true,
      show: false,
      resizable: false,
      backgroundColor: '#000000',
      opacity: 0, // the helper makes it opaque once it is behind the icons: never call setOpacity(1) here
      title: 'RSMPS wallpaper',
      webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false },
    });
    w.setBounds(bounds);
    w.webContents.setAudioMuted(true);
    w.webContents.on('render-process-gone', () => {
      if (quitting || win !== w) return;
      ready = false;
      if (crashLimit.take()) load();
      else fail('The wallpaper crashed several times in a row.');
    });
    // Explorer restarting destroys the desktop window we are a child of, and ours with it
    w.on('closed', () => {
      if (win !== w) return;
      win = null;
      void again();
    });
    win = w;
    shown = false;
  }

  /** (Re)load the current wallpaper into the window. */
  function load() {
    const current = store.current();
    if (!current) return void stop({ keepAutostart: true, message: 'There is no wallpaper set.' });
    if (!win) createWindow();
    slot = current.slot;
    title = current.title;
    ready = false;
    failed = '';
    const seq = ++loads;
    publish();
    win.loadURL(`${ORIGIN}/wallpaper.html`).catch(() => undefined); // a failed load shows up as no answer below
    void waitForPage(seq);
  }

  async function waitForPage(seq) {
    const until = Date.now() + 90_000;
    for (;;) {
      const s = await page('state()');
      if (seq !== loads || quitting) return;
      if (s?.ready) break;
      if (s?.error) return fail(s.error);
      if (Date.now() > until) return fail('The wallpaper showed no picture. Check that the project shows one, then set it again.');
      await sleep(200);
    }
    ready = true;
    applyPause();
    if (!shown) {
      shown = true;
      win.showInactive();
      startHelper();
    }
    publish();
  }

  function startHelper() {
    const exe = helperPath(app);
    if (!exe) return fail('The wallpaper helper is missing.');
    const handle = win.getNativeWindowHandle();
    const hwnd = String(handle.length >= 8 ? handle.readBigUInt64LE(0) : handle.readUInt32LE(0));
    // a .mjs "helper" is the smoke test's stand-in (helperPath allows it unpackaged only)
    const script = !app.isPackaged && exe.endsWith('.mjs');
    const child = spawn(script ? process.execPath : exe, [...(script ? [exe] : []), 'attach', hwnd], {
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
      env: script ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env,
    });
    helper = child;
    let problem = '';
    child.stdin.on('error', () => undefined);
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (helper !== child) return;
      const e = parseHelperLine(line);
      if (e?.type === 'attached') desktop = e.desktop;
      else if (e?.type === 'cover') flags.cover = e.cover;
      else if (e?.type === 'error') problem = e.message;
      else if (e?.type === 'lost') return void again();
      if (e) applyPause();
    });
    const gone = () => {
      if (helper !== child || quitting) return;
      helper = null;
      void again(problem);
    };
    child.on('error', gone);
    child.on('exit', gone);
  }

  /** Close the helper's input: it takes the window off the desktop and leaves. */
  async function stopHelper() {
    const child = helper;
    helper = null;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((r) => child.once('exit', r));
    child.stdin?.end();
    await Promise.race([exited, sleep(2000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill(); // our own child
  }

  async function discard() {
    loads++;
    ready = false;
    desktop = '';
    flags.cover = 'none';
    const w = win;
    win = null;
    await stopHelper();
    if (w && !w.isDestroyed()) w.destroy();
  }

  /** The desktop was lost: a new window and a new helper, shortly. */
  async function again(problem = '') {
    if (quitting || againTimer) return;
    againTimer = true;
    await discard();
    if (quitting) return;
    if (!lostLimit.take()) {
      againTimer = null;
      return fail(problem || 'The wallpaper could not stay on the desktop.');
    }
    publish();
    againTimer = setTimeout(() => {
      againTimer = null;
      load();
    }, 2000);
  }

  /** Give up: the person's own wallpaper shows again, the tray icon stays and says why. Setting a wallpaper again tries again. */
  function fail(message) {
    failed = message;
    console.warn('[wallpaper]', message);
    void discard();
    publish();
  }

  /** A new wallpaper was set (or this one is asked for again). */
  function reload() {
    clearTimeout(againTimer);
    againTimer = null;
    lostLimit.reset();
    crashLimit.reset();
    load();
  }

  async function stop({ keepAutostart: keep = false, message = '' } = {}) {
    if (quitting) return;
    quitting = true;
    clearTimeout(againTimer);
    failed = message;
    await discard();
    if (!keep) setAutostart(false);
    publish();
    tray?.destroy();
    app.exit(0);
  }

  // ---- start ----------------------------------------------------------------------------------------------------------------

  publish(); // "starting": the editor sees at once that one is running

  app.on('second-instance', (_e, args, _cwd, data) => {
    if (data?.stop || args.includes('--stop')) void stop({ keepAutostart: !!data?.keepAutostart || args.includes('--keep-autostart') });
    else if (!quitting) reload();
  });
  app.on('window-all-closed', () => {}); // the tray icon keeps it running

  app.on('web-contents-created', (_e, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const ev of ['will-navigate', 'will-redirect', 'will-attach-webview']) contents.on(ev, (e) => e.preventDefault());
  });
  app.on('child-process-gone', (_e, details) => {
    if (quitting || details.type !== 'GPU' || details.reason === 'clean-exit' || !win) return;
    if (crashLimit.take()) load(); // the page's WebGPU device went with it
    else fail('The graphics process crashed several times in a row.');
  });

  // No top-level await on whenReady(): the entry module has to finish loading before Electron raises it.
  void app.whenReady().then(() => {
    session.defaultSession.setSpellCheckerEnabled(false); // it would fetch dictionaries
    const ses = session.fromPartition(PARTITION);
    ses.setSpellCheckerEnabled(false);
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}), { useSystemPicker: false });
    ses.on('will-download', (e) => e.preventDefault());
    ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith(`${ORIGIN}/`) || /^(blob|data):/.test(details.url)) }));
    serve(ses);
    Menu.setApplicationMenu(null);
    makeTray();
    powerMonitor.on('lock-screen', () => ((flags.locked = true), applyPause()));
    powerMonitor.on('unlock-screen', () => ((flags.locked = false), applyPause()));
    powerMonitor.on('suspend', () => ((flags.asleep = true), applyPause()));
    powerMonitor.on('resume', () => ((flags.asleep = false), applyPause()));
    // a page whose graphics device is gone cannot come back by itself
    setInterval(async () => {
      if (!ready || quitting) return;
      const s = await page('state()');
      if (!ready || !s?.error) return;
      ready = false;
      if (crashLimit.take()) load();
      else fail(s.error);
    }, 5000);
    load();
  });

  function serve(ses) {
    const csp = "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
    const headers = { 'Content-Security-Policy': csp };
    // unpackaged, `electron desktop/entry.mjs` has no web/ folder beside it: the repository's build is used
    const web = [join(app.getAppPath(), 'web'), join(app.getAppPath(), '..', 'dist')].find((d) => existsSync(join(d, 'wallpaper.html'))) ?? join(app.getAppPath(), 'web');
    ses.protocol.handle('app', (request) => {
      const url = new URL(request.url);
      let rel;
      try {
        rel = decodeURIComponent(url.pathname);
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      if (url.host !== 'rsmps') return new Response('Not found', { status: 404 });
      if (rel.startsWith('/wallpaper-files/')) {
        const path = rel.slice('/wallpaper-files/'.length);
        if (!slot || !validPath(path)) return new Response('Not found', { status: 404 });
        return serveFile({ net, root: store.slotDir(slot), request, rel: `/${path}`, headers: { ...headers, 'Cache-Control': 'no-store' } });
      }
      if (rel.startsWith('/__')) return new Response('Not found', { status: 404 });
      return serveFile({ net, root: web, request, rel, headers });
    });
  }
}
