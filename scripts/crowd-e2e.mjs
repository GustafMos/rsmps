// End-to-end check of Crowd Cameras in a real Chromium (WebGPU + fake cameras), against a running dev server.
//
//   npm run dev                                   (in another terminal)
//   node scripts/crowd-e2e.mjs [--url http://localhost:5173] [--out /mnt/project-files/crowd-cameras/]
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
onFail = async () => {
  await op.screenshot({ path: `${OUT}fail-operator.png` }).catch(() => undefined);
  for (const [i, p] of phones.entries()) await p.screenshot({ path: `${OUT}fail-phone${i + 1}.png` }).catch(() => undefined);
};
const op = await operator({ width: 1440, height: 900 });
const shot = (page, name, opts = {}) => page.screenshot({ path: `${OUT}${name}.png`, ...opts });

// 1. a node that is added makes its own room; Image goes to the Output
const nodeId = await op.evaluate(() => {
  const { ed } = window.__rsmps;
  const g = ed.state.graph;
  const out = g.nodes.find((n) => n.type === 'image-out');
  const media = g.nodes.find((n) => n.type === 'media-in');
  if (media) ed.select([media.id]);
  if (media) ed.deleteSelection?.();
  const id = ed.addNodeAt('crowd-cameras', { x: 100, y: 120 });
  const out2 = ed.state.graph.nodes.find((n) => n.type === 'image-out') ?? out;
  if (out2) ed.connect({ node: id, port: 'image' }, { node: out2.id, port: 'image' });
  ed.select([id]);
  return id;
});
const room = await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id)?.params.session, nodeId), 'room made');
check(!!room, `a new node made its room (${room})`);

// 2. the viewer shows the QR code: read it from a screenshot of the viewer
const viewer = op.locator('.rs-viewer-wrap');
async function decodeQr() {
  const png = await viewer.screenshot();
  const url = await op.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    return { w: c.width, h: c.height, d: Array.from(x.getImageData(0, 0, c.width, c.height).data) };
  }, png.toString('base64'));
  const r = jsQR(Uint8ClampedArray.from(url.d), url.w, url.h);
  return r?.data ?? null;
}
const joinUrl = await until(decodeQr, 'QR code readable in the viewer', 30000);
check(joinUrl.includes(`/j/${room}`), `the viewer shows a QR code for ${joinUrl}`);
await shot(op, '01-desktop-viewer-qr');
await viewer.screenshot({ path: `${OUT}01b-desktop-viewer-qr-closeup.png` });

// 3. three phones
for (let i = 0; i < 3; i++) {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[phone ${i + 1} error]`, e.message));
  await page.goto(joinUrl.replace('localhost', 'localhost'));
  phones.push(page);
}
await sleep(1500);
const panel = op.locator('.rs-crowd');
check(!(await panel.innerText()).includes('Waiting'), 'people who only opened the page are not listed');
check(/3 people are looking at the join page/.test(await panel.innerText()), 'the panel says 3 people are looking at the join page');
check(/No phones yet/.test(await op.locator('.rs-phonechip').innerText()), 'the summary does not count them');
await shot(phones[0], '10-phone-first-screen');
for (let i = 0; i < 3; i++) {
  await phones[i].locator('#name').fill(`Guest ${i + 1}`);
  await phones[i].locator('#start').click();
}
await until(async () => (await panel.locator('.rs-crowd__phone').count()) === 3, '3 phones listed');
check(true, 'the panel lists 3 phones after they pressed Start');
await until(() => op.evaluate(() => [...document.querySelectorAll('canvas.rs-crowd__thumb')].filter((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4000) s += d[i] + d[i + 1] + d[i + 2]; return s > 0; }).length === 3), 'live thumbnails for 3 phones', 30000);
check(true, '3 waiting phones show live thumbnails');
check(await panel.locator('.rs-crowd__phone.is-waiting').count() === 3, 'all 3 are waiting');
await shot(op, '02-desktop-inspector-waiting');
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}02b-desktop-inspector-waiting-only.png` });
await shot(phones[0], '11-phone-waiting');

// 4. a waiting phone is never drawn: switch to One phone with nobody let in; the viewer must still show the QR code
await op.evaluate((id) => window.__rsmps.ed.setParams(id, { show: 'one' }), nodeId);
await sleep(1500);
check((await decodeQr()) === joinUrl, 'with Show = One phone and nobody let in, the viewer still shows the QR code (waiting phones are never drawn)');

// 5. let in phone 1 and Show now
const rows = panel.locator('.rs-crowd__phone');
await rows.nth(0).getByRole('button', { name: 'Show now' }).click();
await until(async () => /on screen now/i.test(await phones[0].locator('#bar').innerText()), 'phone 1 says it is on screen', 20000);
check(true, 'phone 1 says "You\'re on screen now"');
await sleep(1500);
const frame1 = await viewer.screenshot();
check((await decodeQr()) === null, 'the viewer no longer shows the QR code and shows a picture');
check(await rows.nth(1).locator('.is-waiting').count() > 0 || (await rows.nth(1).innerText()).includes('Waiting'), 'the other phones are still waiting');
await shot(op, '03-desktop-viewer-one-phone');
await shot(phones[0], '12-phone-on-screen');
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}04-desktop-inspector-list.png` });

// 6. everyone in, grid
await panel.getByRole('button', { name: /Let everyone in/ }).click();
await op.evaluate((id) => window.__rsmps.ed.setParams(id, { show: 'grid' }), nodeId);
await until(async () => (await panel.locator('.rs-crowd__badge.is-live').count()) === 3, 'all three on screen in the grid', 20000);
check(true, 'grid shows 3 phones (all three are "On screen")');
await sleep(1500);
await shot(op, '05-desktop-viewer-grid');

// 7. remove one
await rows.nth(2).getByRole('button', { name: 'Remove' }).click();
await until(async () => /removed you/i.test(await phones[2].locator('#stoppedMsg').innerText()), 'phone 3 says it was removed');
check(true, 'the removed phone says the organiser removed it');
await shot(phones[2], '13-phone-removed');

// 8. stop on another phone
await phones[1].locator('#stop').click();
await until(async () => (await panel.locator('.rs-crowd__phone').count()) === 1, 'stopped phone disappears');
check(true, 'a phone that pressed Stop disappears from the panel');
await shot(phones[1], '14-phone-stopped');
await shot(op, '06-desktop-after-remove');

// 8b. a phone that reloads its page while it is on screen goes on by itself (same tab) and is shown again, without being let in again
await phones[0].reload();
await until(async () => /on screen now/i.test(await phones[0].locator('#bar').innerText()), 'the reloaded phone is on screen again without pressing Start', 30000);
check(true, 'a phone that reloads its page starts again by itself and is back on screen');
check(await panel.locator('.rs-crowd__phone').count() === 1, 'the panel lists it once (the old entry is gone)');
await shot(phones[0], '15-phone-after-reload');

// 9. the operator at phone size: the picture, then the phone list in the Inspector tab
await resizeOperator(390, 844);
await sleep(1200);
const tab = (name) => op.getByText(name, { exact: true }).last();
await tab('View').click();
await sleep(800);
await shot(op, '07-phone-operator-viewer');
await tab('Inspector').click();
await sleep(800);
await shot(op, '08-phone-operator-inspector');

// 10. deleting the node closes its room: after the grace the phone page says the code has ended
await resizeOperator(1440, 900);
await op.evaluate((id) => { const { ed } = window.__rsmps; ed.select([id]); ed.deleteSelection(); }, nodeId);
await until(async () => /has ended/i.test(await phones[0].locator('#stoppedMsg').innerText()), 'the phone page shows the room ended after the node was deleted', 40000);
check(true, 'deleting the node closed the room (the phone page says the code has ended)');
check(await phones[0].locator('#again').isHidden(), '"Join again" is hidden for an ended code');
await shot(phones[0], '16-phone-room-ended');

await browser.close();
await electronApp.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
