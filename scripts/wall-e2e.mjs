// End-to-end check of Screen Wall (live part) in a real Chromium, against a running dev server (its relay stand-in).
//
//   npx vite --port 5198            (in another terminal)
//   node scripts/wall-e2e.mjs [--url http://localhost:5198] [--out /mnt/project-files/projection-mapping/part3/]
//
// The operator is the app in Electron (WebGPU). Two wall pages (a tall phone and a wide phone) are plain Chromium pages. Walks through:
// node added -> room + QR -> both screens join and show different codes -> a synthetic photo of the two (built from their code ids) is given
// to "Choose photo" -> both pages switch to the picture with the expected matrix -> Show codes / Show picture -> a reload gets the place
// back -> a phone as the camera sends a photo over the data channel -> an old relay says so. Exits 1 when a check fails.
// What it cannot show: real phones, iOS Safari, TURN, a real Cloudflare relay (see the report).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import http from 'node:http';

const req = createRequire(import.meta.url);
function load(name) {
  try { return req(name); } catch { /* fall through to the global folder */ }
  const root = execSync('npm root -g').toString().trim();
  return createRequire(root + '/')(name);
}
const { chromium, _electron } = load('playwright');
const jsQR = load('jsqr');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:5198');
const OUT = arg('out', '/mnt/project-files/projection-mapping/part3/').replace(/\/?$/, '/');
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const info = (what) => console.log(`INFO  ${what}`);
let onFail = async () => undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 25000) {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    if (Date.now() - t0 > ms) { check(false, `timed out: ${what}`); await onFail(); throw new Error('timeout: ' + what); }
    await sleep(250);
  }
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const electronPath = (await import(createRequire(import.meta.url).resolve('electron'))).default;
const mainFile = new URL('./crowd-e2e-main.cjs', import.meta.url).pathname;
let electronApp;
async function operator(vp) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  electronApp = await _electron.launch({ executablePath: electronPath, args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--force-device-scale-factor=1', mainFile, `${vp.width}x${vp.height}`], env });
  const page = await electronApp.firstWindow();
  page.on('pageerror', (e) => console.log('[operator error]', e.message, (e.stack || '').split('\n').slice(0, 8).join(' | ')));
  await page.addInitScript(() => { try { localStorage.removeItem('rsmps.guard'); } catch { /* ignore */ } });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__rsmps, null, { timeout: 60000 });
  await sleep(2000);
  return page;
}
const resizeOperator = (w, h) => electronApp.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);

const pages = [];
onFail = async () => {
  await op.screenshot({ path: `${OUT}fail-wall-operator.png` }).catch(() => undefined);
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}fail-wall-screen${i + 1}.png` }).catch(() => undefined);
};
const op = await operator({ width: 1440, height: 900 });
const shot = (page, name, opts = {}) => page.screenshot({ path: `${OUT}${name}.png`, ...opts });

// 1. a Screen Wall node, a picture wired in, Image to the Output
const nodeId = await op.evaluate(() => {
  const { ed } = window.__rsmps;
  const g = ed.state.graph;
  const media = g.nodes.find((n) => n.type === 'media-in');
  if (media) { ed.select([media.id]); ed.deleteSelection?.(); }
  const src = ed.addNodeAt('test-pattern', { x: 40, y: 120 });
  const id = ed.addNodeAt('screen-wall', { x: 300, y: 120 });
  ed.connect({ node: src, port: 'image' }, { node: id, port: 'image' });
  const out = ed.state.graph.nodes.find((n) => n.type === 'image-out');
  if (out) ed.connect({ node: id, port: 'image' }, { node: out.id, port: 'image' });
  ed.select([id]);
  return id;
});
const room = await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id)?.params.session, nodeId), 'room made');
check(!!room, `a new Screen Wall node made its room (${room})`);

// 2. the panel shows a QR code and the link; the QR decodes to the wall page address
const qrBox = op.locator('[data-wall-qr]');
await until(() => qrBox.count(), 'QR in the panel');
const png = await qrBox.screenshot();
const decoded = await op.evaluate(async (b64) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  return { w: c.width, h: c.height, d: Array.from(x.getImageData(0, 0, c.width, c.height).data) };
}, png.toString('base64'));
const qr = jsQR(Uint8ClampedArray.from(decoded.d), decoded.w, decoded.h);
check(!!qr && qr.data.includes(`/w/${room}`), `the panel QR code reads as the wall link (${qr?.data})`);
const joinUrl = qr.data;
check(/Screens scan this/.test(await op.locator('[data-wall-join]').innerText()), 'the panel says "Screens scan this"');
await shot(op, 'desktop-wall-live-01-qr');

// 3. two screens open the link and tap
const specs = [{ w: 390, h: 844, name: 'tall' }, { w: 844, h: 390, name: 'wide' }];
for (const s of specs) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[screen ${s.name} error]`, e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[screen ${s.name} console]`, m.text()); });
  await page.goto(joinUrl);
  pages.push(page);
}
check(/Tap to join the wall/.test(await pages[0].locator('#join').innerText()), 'the page starts with "Tap to join the wall"');
await sleep(800);
check((await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.screens.length, nodeId)) === 0, 'opening the link alone does not add a screen');
await shot(pages[0], 'phone-wall-live-01-tap-to-join');
for (const p of pages) await p.locator('#join').click();
await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.screens.length === 2, nodeId), 'both screens in the node list');
const screens0 = await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.screens, nodeId);
const codes = screens0.map((s) => s.code);
check(codes.length === 2 && codes[0] !== codes[1], `the two screens got different codes (${codes.join(', ')})`);
check(screens0.every((s) => s.found === false), 'a screen that has not been photographed has no place yet');
check(JSON.stringify(screens0.map((s) => [s.w, s.h])) === JSON.stringify([[390, 844], [844, 390]]), 'sizes reported by the devices: 390x844 and 844x390');

// 4. each page draws its own code: read the code canvas back and compare with the table
const wallCodes = await op.evaluate(async () => (await import('/src/engine/lib/wall-code.ts')).WALL_CODES);
async function readCode(page) {
  return page.evaluate(() => {
    const c = document.getElementById('code');
    const g = c.getContext('2d');
    const w = Math.round(innerWidth), h = Math.round(innerHeight), dpr = c.width / innerWidth;
    const size = Math.min(w, h) * 0.7, x0 = (w - size) / 2, y0 = (h - size) / 2, cell = size / 6;
    let bits = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const d = g.getImageData(Math.round((x0 + (x + 1.5) * cell) * dpr), Math.round((y0 + (y + 1.5) * cell) * dpr), 1, 1).data;
      bits = (bits << 1) | (d[0] > 128 ? 1 : 0);
    }
    return bits;
  });
}
await until(async () => !(await pages[0].locator('#code').isHidden()) && !(await pages[1].locator('#code').isHidden()), 'both pages show a code');
const read = [await readCode(pages[0]), await readCode(pages[1])];
check(read[0] === wallCodes[codes[0]] && read[1] === wallCodes[codes[1]], `each page draws the code it was given (read back 0x${read[0].toString(16)}, 0x${read[1].toString(16)})`);
check(read[0] !== read[1], 'the two pages show different codes');
check((await pages[0].locator('#num').innerText()) === '1' && (await pages[1].locator('#num').innerText()) === '2', 'each page shows its number in the corner');
await shot(pages[0], 'phone-wall-live-02-code-390x844');
await shot(pages[1], 'phone-wall-live-03-code-844x390');

// the panel lists both
const panel = op.locator('[data-wall-panel]');
await until(async () => (await panel.locator('[data-wall-row]').count()) === 2, 'panel rows');
check((await panel.locator('[data-wall-dot="code"]').count()) === 2, 'the panel shows both with a "showing its code" dot');
check(/2 screens/.test(await op.locator('.rs-phonechip').innerText()), `the node line counts them (${await op.locator('.rs-phonechip').innerText()})`);
await shot(op, 'desktop-wall-live-02-two-screens');
await panel.locator('[data-wall-row]').last().scrollIntoViewIfNeeded();
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}desktop-wall-live-03b-panel-screens-list.png` });
await panel.locator('[data-wall-join]').scrollIntoViewIfNeeded();
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}desktop-wall-live-03-panel-two-screens.png` });

// 5. a synthetic photo of the two screens lying on a table, made from their code ids
const photo = await op.evaluate(async (list) => {
  const { tablePhoto } = await import('/src/engine/lib/wall-testutil.ts');
  const { orbitPose } = await import('/src/engine/lib/marker-testutil.ts');
  const K = 0.5 / 390;
  const table = [
    { code: list[0].code, w: 390, h: 844, cx: -0.5, cy: 0.1, turn: 0, k: K },
    { code: list[1].code, w: 844, h: 390, cx: 0.55, cy: 0.1, turn: 0, k: K },
  ];
  const W = 960, H = 720;
  const { grey } = tablePhoto(table, orbitPose(6.5, 0, 90), W, H, 52);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = grey[i]; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png').split(',')[1];
}, screens0);
await op.locator('[data-wall-file]').setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
await until(async () => /2 codes found/.test(await op.locator('[data-wall-status]').innerText()), 'the photo found both codes');
check(true, `the photo was read: "${await op.locator('[data-wall-status]').innerText()}"`);
const solved = await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params, nodeId);
check(solved.screens.every((s) => s.found !== false), 'both screens now have a place');

// 6. both pages switch to the picture, with the matrix the operator computed
const expected = await op.evaluate(async (id) => {
  const { placeFor } = await import('/src/io/wall-compose.ts');
  const { readScreens, readAspect } = await import('/src/engine/lib/wall-layout.ts');
  const { wallPictureSize } = await import('/src/engine/lib/wall-picture.ts');
  const p = window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params;
  const size = wallPictureSize(readAspect(p.aspect), Number(p.quality));
  return readScreens(p.screens).map((s) => placeFor(s, readAspect(p.aspect), size.width, size.height));
}, nodeId);
const picState = (page) => page.evaluate(() => {
  const v = document.getElementById('pic');
  const cs = getComputedStyle(v);
  return { shown: !document.getElementById('stage').hidden && !v.hidden, transform: v.style.transform || cs.transform, w: v.style.width, h: v.style.height, vw: v.videoWidth, vh: v.videoHeight, playing: !v.paused && v.readyState >= 2, codeHidden: document.getElementById('code').hidden };
});
const nums = (t) => (t.replace(/^matrix3d/, '').match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? []).map(Number);
await until(async () => (await picState(pages[0])).shown && (await picState(pages[1])).shown, 'both pages switch to the picture');
check(true, 'both pages switched from their code to the picture');
for (const i of [0, 1]) {
  const s = await picState(pages[i]);
  const want = expected[i].m;
  const got = nums(s.transform);
  const ok = got.length === 16 && want.every((x, k) => Math.abs(got[k] - x) <= 1e-5 * Math.max(1, Math.abs(x)));
  if (!ok) info(`got ${s.transform}\n      want ${JSON.stringify(want)}`);
  check(ok && s.w === `${expected[i].pw}px` && s.h === `${expected[i].ph}px`, `screen ${i + 1}'s picture element is ${s.w} x ${s.h} with the expected matrix3d`);
  check(s.codeHidden, `screen ${i + 1} no longer draws its code`);
}
check(!!(await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.session, nodeId)), 'the node still has its room');
// video: signalling done, and (when headless Chromium can) frames arrive
await sleep(4000);
const vs = [await picState(pages[0]), await picState(pages[1])];
const pcs = await Promise.all(pages.map((p) => p.evaluate(() => document.getElementById('pic').srcObject !== null)));
check(pcs.every(Boolean), 'both pages received a video stream from the operator (the WebRTC offer/answer completed)');
if (vs.every((s) => s.vw > 0)) check(true, `video frames arrive on both pages (${vs[0].vw}x${vs[0].vh})`);
else info(`video frames did NOT arrive in this headless run (videoWidth ${vs.map((s) => s.vw).join(', ')}): only the signalling is verified here`);
const colours = (page, sel) => page.evaluate((q) => {
  const src = q === 'feed' ? window.__rsmps.io.player.nodeFeedCanvas(window.__wallNode, 'wall') : document.getElementById('pic');
  if (!src) return -1;
  const t = document.createElement('canvas'); t.width = 48; t.height = 48;
  const g = t.getContext('2d'); g.drawImage(src, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data; const set = new Set();
  for (let i = 0; i < d.length; i += 4) set.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  return set.size;
}, sel);
await op.evaluate((id) => { window.__wallNode = id; }, nodeId);
info(`(in this software-GPU headless run the viewer itself renders flat white, so picture CONTENT cannot be judged here) distinct colours (48x48 sample): operator feed canvas ${await colours(op, 'feed')}, screen 1 video ${await colours(pages[0], 'video')}, screen 2 video ${await colours(pages[1], 'video')}`);
const dots = await panel.locator('[data-wall-dot]').evaluateAll((els) => els.map((e) => e.getAttribute('data-wall-dot')));
check(dots.every((d) => d === 'picture' || d === 'connecting'), `the panel dots say picture/connecting (${dots.join(', ')})`);
check(/showing the picture|2 screens/.test(await op.locator('.rs-phonechip').innerText()), `the node line: "${await op.locator('.rs-phonechip').innerText()}"`);
await shot(pages[0], 'phone-wall-live-04-picture-390x844');
await shot(pages[1], 'phone-wall-live-05-picture-844x390');
await shot(op, 'desktop-wall-live-04-after-photo');

// 7. Show codes / Show picture by hand
await panel.locator('[data-wall-mode]').click();
await until(async () => (await picState(pages[0])).codeHidden === false && (await picState(pages[1])).codeHidden === false, 'Show codes brings the codes back');
check(true, '"Show codes" puts the codes back on both screens');
await panel.locator('[data-wall-mode]').click();
await until(async () => (await picState(pages[0])).shown && (await picState(pages[1])).shown, 'Show picture');
check(true, '"Show picture" sends them back to the picture');

// 8. a screen that reloads (same tab id) gets its place back, and keeps its code
await pages[0].reload();
await until(async () => (await picState(pages[0])).shown, 'the reloaded screen shows the picture again by itself', 30000);
const after = await op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.screens, nodeId);
check(after.length === 2 && after[0].code === codes[0], 'the reload did not add a screen and kept its code');
const s0 = await picState(pages[0]);
check(nums(s0.transform).every((x, k) => Math.abs(x - expected[0].m[k]) <= 1e-5 * Math.max(1, Math.abs(expected[0].m[k]))), 'the reloaded screen got the same place back');

// 9. turning the wide page (resize) makes it show its code again and ask for a new photo
await pages[1].evaluate(() => document.exitFullscreen?.().catch(() => {}));
await pages[1].setViewportSize({ width: 390, height: 844 });
await until(async () => !(await pages[1].locator('#moved').isHidden()), 'the turned screen shows "Moved?"');
check(/Moved\? Ask for a new photo/.test(await pages[1].locator('#moved').innerText()), 'a turned screen shows its code again with "Moved? Ask for a new photo."');
await until(() => op.evaluate((id) => { const s = window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id).params.screens[1]; return s.found === false && s.w === 390 && s.h === 844; }, nodeId), 'the operator learns the new size');
check(true, 'the operator learned the new size and marked that screen as not placed');
await shot(pages[1], 'phone-wall-live-06-moved');
await pages[1].setViewportSize({ width: 844, height: 390 });

// 10. a joined phone as the camera: its page shows the button, a photo goes over the data channel
await op.locator('[data-wall-camera]').click();
await until(async () => (await op.locator('[data-wall-cams]').count()) > 0, 'camera choice');
await op.locator('[data-wall-cams] button', { hasText: /Phone|Screen/ }).first().click();
await until(async () => !(await pages[0].locator('#photo').isHidden()), 'the chosen phone shows its "Take the photo" button');
check(/Take the photo/.test(await pages[0].locator('#photo').innerText()), 'the chosen phone shows a "Take the photo" button (its code is replaced)');
await shot(pages[0], 'phone-wall-live-07-camera-duty');
// a fresh code layout photo again from that phone's file input (a synthetic JPEG of the other screen only)
const jpg = await op.evaluate(async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 640, 480); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; });
await until(() => pages[0].evaluate(() => true), 'page alive');
await sleep(1500);
await pages[0].locator('#photoFile').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
await until(async () => /not found|codes? found|could not be read/i.test(await op.locator('[data-wall-status]').innerText().catch(() => '')) && /No codes found/.test(await op.locator('[data-wall-status]').innerText()), 'the operator received the phone photo and read it (it holds no codes, so it says so)', 30000);
check(true, 'the photo arrived over the data channel and went through the same reading as "Choose photo" ("No codes found" for a grey picture)');
await until(async () => (await pages[0].locator('#photo').isHidden()), 'the phone goes back to its code after the photo');
check(true, 'after the photo, the phone leaves the camera duty and shows its code again');

// 11. an old relay: a second node pointing at a relay without the feature says so and gives the Deploy link
const old = http.createServer((rq, rs) => { rs.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); rs.end(JSON.stringify({ ok: true, version: '1' })); });
await new Promise((r) => old.listen(0, '127.0.0.1', r));
const oldBase = `http://127.0.0.1:${old.address().port}`;
const node2 = await op.evaluate(() => { const { ed } = window.__rsmps; return ed.addNodeAt('screen-wall', { x: 300, y: 400 }); });
await until(() => op.evaluate((id) => window.__rsmps.ed.state.graph.nodes.find((n) => n.id === id)?.params.session, node2), 'the second node made its room on the stand-in');
// the person pastes an address of a relay that is not new enough (the node had a room on the stand-in before)
await op.evaluate(([id, relay]) => { const { ed } = window.__rsmps; ed.setParams(id, { relay, session: '' }); ed.select([id]); }, [node2, oldBase]);
await until(async () => (await op.locator('[data-wall-panel] button', { hasText: /Make a new room/ }).count()) > 0, 'make a new room button');
await op.locator('[data-wall-panel] button', { hasText: /Make a new room/ }).click();
await until(async () => (await op.locator('[data-wall-old]').count()) > 0, 'relay too old message');
check(/Your relay is from before Screen Wall\. Deploy it again: same button as the first time\./.test(await op.locator('[data-wall-old]').innerText()), 'an old relay gets "Your relay is from before Screen Wall. Deploy it again: same button as the first time."');
check((await op.locator('[data-wall-old] a[href*="deploy.workers.cloudflare.com"]').count()) === 1, 'with the Deploy to Cloudflare link');
await shot(op, 'desktop-wall-live-05-relay-too-old');
await op.locator('[data-panel="inspector"]').screenshot({ path: `${OUT}desktop-wall-live-06-relay-too-old-panel.png` });
old.close();

// 12. the panel on a phone-sized operator window
await op.evaluate((id) => { const { ed } = window.__rsmps; ed.select([id]); }, nodeId);
await resizeOperator(390, 844);
await sleep(1200);
const tab = (name) => op.getByText(name, { exact: true }).last();
await tab('Inspector').click();
await sleep(900);
await shot(op, 'phone-wall-live-08-panel');
await op.locator('[data-wall-join]').scrollIntoViewIfNeeded().catch(() => undefined);
await shot(op, 'phone-wall-live-09-panel-qr');
await resizeOperator(1440, 900);

// 13. deleting the node closes its room
await op.evaluate((id) => { const { ed } = window.__rsmps; ed.select([id]); ed.deleteSelection(); }, nodeId);
await until(async () => /has ended/i.test(await pages[0].locator('#infoText').innerText().catch(() => '')), 'the screen says the wall has ended after the node was deleted', 45000);
check(true, 'deleting the node closed the room (the page says the wall has ended)');
await shot(pages[0], 'phone-wall-live-10-ended');

await browser.close();
await electronApp.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
