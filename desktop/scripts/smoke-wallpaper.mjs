// Runs the wallpaper process (desktop/wallpaper.mjs) for real and checks that it plays, pauses when covered, takes a new wallpaper and
// stops. Needs a web build (npx vite build) and Electron. It uses a data folder of its own, never yours.
//
//   node desktop/scripts/smoke-wallpaper.mjs                              Windows: the real helper (desktop/native/wallpaper/out)
//   node desktop/scripts/smoke-wallpaper.mjs --screenshot=C:\tmp\wp.png   Windows: also saves a picture of the desktop
//   xvfb-run -a node desktop/scripts/smoke-wallpaper.mjs                  elsewhere: a stand-in helper
//   --fake-helper   use the stand-in on Windows too
// Other arguments are passed to Electron (for example --no-sandbox).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from '../wallpaper-files.mjs';
import { testProject } from './wallpaper-test-project.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const screenshot = argv.find((a) => a.startsWith('--screenshot='))?.slice('--screenshot='.length);
const fake = argv.includes('--fake-helper') || process.platform !== 'win32';
const electron = createRequire(import.meta.url)('electron');
const passed = argv.filter((a) => a !== '--fake-helper' && !a.startsWith('--screenshot='));
// no graphics card on a Linux test machine: WebGPU in software, as the other browser checks do
if (process.platform === 'linux') passed.push('--no-sandbox', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist');

if (!existsSync(join(root, 'dist', 'wallpaper.html'))) throw new Error('dist/wallpaper.html is missing. Run the web build first (npx vite build).');

const dir = mkdtempSync(join(tmpdir(), 'rsmps-wallpaper-smoke-'));
const data = join(dir, 'wallpaper');
const control = join(dir, 'helper-lines.txt');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (fake) {
  const helper = join(dir, 'fake-helper.mjs');
  // says what the real one says; more lines come from the control file
  writeFileSync(
    helper,
    `import { readFileSync } from 'node:fs';
let sent = 0;
process.stdout.write('attached raised\\ncover none\\n');
setInterval(() => {
  const lines = readFileSync(${JSON.stringify(control)}, 'utf8').split('\\n').filter(Boolean);
  for (; sent < lines.length; sent++) process.stdout.write(lines[sent] + '\\n');
}, 100);
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
`,
  );
  writeFileSync(control, '');
  env.RSMPS_WALLPAPER_HELPER = helper;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = createStore(data);
let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failed++;
};
async function until(fn, what, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) {
        check(true, what);
        return v;
      }
    } catch {
      /* not there yet */
    }
    if (Date.now() > end) {
      check(false, `${what} (timed out; state.json: ${JSON.stringify(store.readState())})`);
      throw new Error('stopped');
    }
    await sleep(200);
  }
}

async function setWallpaper(title) {
  const { game, media } = await testProject(title);
  const id = store.begin(title);
  for (const [path, bytes] of Object.entries(media)) await store.file(id, path, [bytes]);
  await store.file(id, 'game.json', [Buffer.from(JSON.stringify(game))]);
  store.commit(id);
}

const entry = join(root, 'desktop', 'entry.mjs');
const start = (extra) => spawn(electron, [entry, '--wallpaper', `--wallpaper-root=${data}`, ...passed, ...extra], { env, stdio: 'inherit' });
const exited = (child) => new Promise((r) => (child.exitCode !== null ? r(child.exitCode) : child.once('exit', r)));

/** Run JavaScript in the wallpaper page over Chromium's debugging port. */
async function inPage(expression) {
  const port = readFileSync(join(data, 'profile', 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find((p) => p.url.startsWith('app://rsmps/wallpaper.html'));
  if (!page) return undefined;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('no answer from the page')), 10_000);
      ws.onerror = () => rej(new Error('debugger connection failed'));
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id !== 1) return;
        clearTimeout(timer);
        res(d.result?.result?.value);
      };
    });
  } finally {
    ws.close();
  }
}
const pageState = () => inPage('window.__rsmpsWallpaper.state()');
const stateIs = (state, reason = '') => () => {
  const s = store.readState();
  return s?.state === state && s.reason === reason;
};
/** At least two more pictures (software WebGPU draws only one or two a second). */
async function framesMove(what, seconds = 30) {
  const a = (await pageState()).frames;
  let b = a;
  for (let i = 0; i < seconds && b < a + 2; i++) {
    await sleep(1000);
    b = (await pageState()).frames;
  }
  check(b >= a + 2, `${what}: frames grow (${a} -> ${b})`);
}
async function framesStill(what, seconds = 3) {
  await sleep(1000); // the pause reaches the page
  const a = await pageState();
  await sleep(seconds * 1000);
  const b = await pageState();
  check(b.frames === a.frames && !b.playing, `${what}: frames stand still (${a.frames} -> ${b.frames})`);
}

/** Saves a picture of the desktop and returns the colours [r, g, b] at the left edge, near the right, and at the right edge. */
function desktopPicture(file) {
  const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing
(New-Object -ComObject Shell.Application).MinimizeAll(); Start-Sleep -Seconds 2
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$img = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($img).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$img.Save($env:RSMPS_SHOT)
$y = [int]($b.Height * 0.75)
foreach ($x in 1, [int]($b.Width * 0.85), ($b.Width - 2)) { $p = $img.GetPixel($x, $y); Write-Output "PIXEL $($p.R) $($p.G) $($p.B)" }`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { env: { ...env, RSMPS_SHOT: file }, encoding: 'utf8' });
  if (r.stderr) console.log(r.stderr);
  return [...(r.stdout ?? '').matchAll(/PIXEL (\d+) (\d+) (\d+)/g)].map((m) => m.slice(1).map(Number));
}
/** The test project is deep red low down; the desktops of the test machines are blue or black there. */
const isTestPicture = ([r, g, b]) => r > 90 && r > 2 * g && r > 2 * b;

let main = null;
let cover = null;
try {
  await setWallpaper('Wallpaper test');
  main = start(['--remote-debugging-port=0', '--wallpaper-test']);
  await until(stateIs('playing'), 'state is playing', 120_000);
  console.log(`      desktop layout: ${store.readState().desktop || '(not reported yet)'}`);
  await framesMove('playing');
  check((await inPage(`fetch('https://example.com/').then(() => 'reached', () => 'blocked')`)) === 'blocked', 'the page cannot reach the network');

  if (screenshot && process.platform === 'win32') {
    const seen = desktopPicture(resolve(screenshot));
    check(seen.length === 3 && seen.every(isTestPicture), `the wallpaper is what the desktop shows, up to both edges (${JSON.stringify(seen)})`);
  }

  if (fake) appendFileSync(control, 'cover fullscreen\n');
  else {
    // a window of our own over the whole screen
    const file = join(dir, 'cover.cjs');
    writeFileSync(file, `const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => new BrowserWindow({ fullscreen: true }));`);
    cover = spawn(electron, [file, `--user-data-dir=${join(dir, 'cover-profile')}`], { env, stdio: 'inherit' });
  }
  await until(stateIs('paused', 'fullscreen'), 'a full-screen window pauses it');
  await framesStill('covered');
  if (fake) appendFileSync(control, 'cover none\n');
  else cover.kill();
  await until(stateIs('playing'), 'uncovered, it plays again');
  await framesMove('uncovered');

  await setWallpaper('Second wallpaper');
  const second = start([]);
  await exited(second);
  await until(async () => (await inPage('document.readyState')) === 'complete' && stateIs('playing')(), 'a second start loads the new wallpaper and leaves');
  await framesMove('new wallpaper');

  const stopper = start(['--stop']);
  await exited(stopper);
  await until(() => main.exitCode !== null, '--stop ends the process', 15_000);
  check(store.readState()?.state === 'stopped', 'state.json says stopped');
  if (screenshot && process.platform === 'win32') {
    const seen = desktopPicture(resolve(screenshot).replace(/(\.\w+)?$/, '-after$1'));
    check(seen.length === 3 && !seen.some(isTestPicture), `the desktop's own picture is back (${JSON.stringify(seen)})`);
  }
  check((await exited(start(['--stop']))) === 0 && store.readState()?.state === 'stopped', '--stop with none running does nothing');
} catch (err) {
  if (err.message !== 'stopped') {
    console.error(err);
    failed++;
  }
} finally {
  cover?.kill();
  if (main && main.exitCode === null) main.kill();
  await sleep(500);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    console.log(`      left behind: ${dir}`);
  }
}
console.log(failed ? `${failed} check(s) failed` : 'wallpaper smoke test passed');
process.exit(failed ? 1 : 0);
