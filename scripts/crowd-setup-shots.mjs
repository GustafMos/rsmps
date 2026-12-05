// Screenshots of the Crowd Cameras relay setup (no relay yet), against a running dev server. The dev stand-in relay is hidden from the app
//
//   npm run dev                                   (in another terminal)
//   node scripts/crowd-setup-shots.mjs [--url http://localhost:5173] [--out /mnt/project-files/crowd-cameras/]
//
// Opens the app, adds a Crowd Cameras node, wires it to the Output, reads the QR code from the viewer, opens it in 3 fake phones,
// and walks through: waiting -> let in -> Show now -> grid -> Remove -> Stop. Exits 1 when a check fails. Screenshots go to --out.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const req = createRequire(import.meta.url);
function load(name) {
  try { return req(name); } catch { /* fall through to the global folder */ }
  const root = execSync('npm root -g').toString().trim();
  return createRequire(root + '/')(name);
}
const { chromium } = load('playwright');
const jsQR = load('jsqr');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:5173');
const OUT = arg('out', '/mnt/project-files/crowd-cameras/').replace(/\/?$/, '/');
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
let onFail = async () => undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    if (Date.now() - t0 > ms) { check(false, `timed out: ${what}`); await onFail(); throw new Error('timeout: ' + what); }
    await sleep(250);
  }
}

// The phones are plain Chromium pages with a fake camera. The operator is the app itself, in Electron (what the other screenshot scripts use):
// WebGPU in the headless Chromium of some machines loses its device at once, Electron keeps it.
const CAM_ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
const browser = await chromium.launch({ args: CAM_ARGS });
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, permissions: ['camera'] };
const { _electron } = load('playwright');
const electronPath = (await import(createRequire(import.meta.url).resolve('electron'))).default;
const mainFile = new URL('./crowd-e2e-main.cjs', import.meta.url).pathname;
let electronApp;

async function operator(vp) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  electronApp = await _electron.launch({ executablePath: electronPath, args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--force-device-scale-factor=1', mainFile, `${vp.width}x${vp.height}`], env });
  const page = await electronApp.firstWindow();
  page.on('pageerror', (e) => console.log('[operator error]', e.message));
  await page.addInitScript(() => { try { localStorage.removeItem('rsmps.guard'); } catch { /* ignore */ } });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__rsmps, null, { timeout: 60000 });
  await sleep(2000);
  return page;
}
const resizeOperator = (w, h) => electronApp.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);

const phones = [];
const op = await operator({ width: 1440, height: 900 });
const shot = (name, opts = {}) => op.screenshot({ path: `${OUT}setup-${name}.png`, ...opts });
// hide the dev server's own relay from the app (a person who downloaded the app has none): only this page's own /api/health is blocked
await op.route((u) => u.pathname === '/api/health' && u.port === new URL(URL_).port && u.hostname === 'localhost', (r) => r.abort());
await op.evaluate(() => localStorage.removeItem('rsmps.crowd.relay'));
const nodeId = await op.evaluate(() => {
  const { ed } = window.__rsmps;
  const g = ed.state.graph;
  const media = g.nodes.find((n) => n.type === 'media-in');
  if (media) { ed.select([media.id]); ed.deleteSelection?.(); }
  const id = ed.addNodeAt('crowd-cameras', { x: 100, y: 120 });
  const out = ed.state.graph.nodes.find((n) => n.type === 'image-out');
  if (out) ed.connect({ node: id, port: 'image' }, { node: out.id, port: 'image' });
  ed.select([id]);
  return id;
});
const panel = op.locator('.rs-crowd');
await until(async () => /Needs your relay/.test(await op.locator('.rs-phonechip').innerText()), 'summary asks for the relay');
check(true, 'summary line asks for the relay: ' + (await op.locator('.rs-phonechip').innerText()));
check(await panel.getByRole('link', { name: 'Deploy to Cloudflare' }).getAttribute('target') === '_blank', 'the Deploy button opens a new tab');
check((await panel.getByRole('link', { name: 'Deploy to Cloudflare' }).getAttribute('href')).startsWith('https://deploy.workers.cloudflare.com/?url=https://github.com/GustafMos/rsmps/tree/main/crowd-relay'), 'the Deploy link points at crowd-relay');
check((await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.session, nodeId)) === '', 'no room is made without a relay');
await sleep(1500);
await shot('1-desktop-needs-relay');
await op.locator('.rs-viewer-wrap').screenshot({ path: `${OUT}setup-1b-desktop-picture.png` });
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}setup-1c-desktop-card.png` });

const input = panel.getByLabel('Paste your relay address');
const connect = panel.getByRole('button', { name: 'Connect' });
const say = async () => (await panel.locator('[role=alert],[role=status]').last().innerText());
await input.fill('http://rsmps-crowd.demo.workers.dev');
await connect.click();
await until(async () => /https:\/\//.test(await say()), 'http message');
check(true, 'http: ' + (await say()));
await input.fill('https://nothing-here.invalid');
await connect.click();
await until(async () => /Could not reach/.test(await say()), 'not reachable message');
check(true, 'unreachable: ' + (await say()));
await shot('2-desktop-error');
// a real relay: the dev server, by a different name (127.0.0.1) so that it is not the blocked one
await panel.getByLabel('Paste your relay address').fill('http://127.0.0.1:5173');
await connect.click();
await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.session, nodeId), 'room made after Connect', 15000);
const p = await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params, nodeId);
check(p.relay === 'http://127.0.0.1:5173', 'Connect wrote the address into the node: ' + p.relay);
check((await op.evaluate(() => localStorage.getItem('rsmps.crowd.relay'))) === 'http://127.0.0.1:5173', 'the address is remembered app-wide');
await op.evaluate(() => window.__rsmps.ed.undo());
await sleep(500);
check((await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params, nodeId)).relay === '', 'one undo takes the address and room back');
await op.evaluate(() => window.__rsmps.ed.redo());
await sleep(1500);
await shot('3-desktop-connected');
// a second node gets the remembered address by itself
const id2 = await op.evaluate(() => window.__rsmps.ed.addNodeAt('crowd-cameras', { x: 100, y: 400 }));
await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.session, id2), 'second node makes its room');
const p2 = await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params, id2);
check(p2.relay === 'http://127.0.0.1:5173', 'a new node gets the remembered address in its own Relay address: ' + p2.relay);
// a node pointing somewhere unknown does not make a room by itself
const id3 = await op.evaluate(() => window.__rsmps.ed.addNodeAt('crowd-cameras', { x: 100, y: 600 }, undefined, { relay: 'https://stranger.example' }));
await sleep(1500);
check(!(await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.session, id3)), 'a node with a stranger relay makes no room by itself');
await op.evaluate((a) => { const { ed } = window.__rsmps; ed.select([a]); }, id3);
await sleep(800);
await shot('4-desktop-unknown-relay');

// phone size: forget the relay and look at a fresh node
await op.evaluate(([a, b, c]) => { const { ed } = window.__rsmps; ed.select([a, b, c]); ed.deleteSelection(); localStorage.removeItem('rsmps.crowd.relay'); }, [nodeId, id2, id3]);
const id4 = await op.evaluate(() => {
  const { ed } = window.__rsmps;
  const id = ed.addNodeAt('crowd-cameras', { x: 100, y: 120 });
  const out = ed.state.graph.nodes.find((n) => n.type === 'image-out');
  if (out) ed.connect({ node: id, port: 'image' }, { node: out.id, port: 'image' });
  ed.select([id]);
  return id;
});
await sleep(1500);
await resizeOperator(390, 844);
await sleep(1200);
const tab = (name) => op.getByText(name, { exact: true }).last();
await tab('View').click();
await sleep(800);
await shot('5-phone-picture');
await tab('Inspector').click();
await sleep(800);
await shot('6-phone-card');
await op.evaluate(() => { const el = document.querySelector('.rs-crowd__setup'); el?.scrollIntoView({ block: 'center' }); });
await sleep(300);
await shot('7-phone-card-scrolled');

await browser.close();
await electronApp.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
