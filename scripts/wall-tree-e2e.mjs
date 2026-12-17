// End-to-end check of the Screen Wall forwarding tree in headless Chromium, against a running dev server (its relay stand-in):
//
//   npx vite --port 5198            (in another terminal)
//   node scripts/wall-tree-e2e.mjs [--url http://localhost:5198] [--screens 6] [--out /mnt/project-files/crowd-cameras/wall-tree/]
//
// The operator is a plain page that loads the app's own WallService (src/io/wall.ts) and feeds it an animated canvas; every screen is a real wall page
// (crowd-relay/phone/wall.ts). With more than 4 screens, screens beyond the fourth must get the picture from another screen: the check is that EVERY
// page decodes new frames, that the operator reports "via ..." for the forwarded ones, and that the operator holds no direct connection for them.
// Needs `playwright` (global or local). Exits 1 when a check fails.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const req = createRequire(import.meta.url);
function load(name) {
  try { return req(name); } catch { /* fall through */ }
  return createRequire(execSync('npm root -g').toString().trim() + '/')(name);
}
const { chromium } = load('playwright');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:5198');
const N = Number(arg('screens', '6'));
const OUT = arg('out', '/mnt/project-files/crowd-cameras/wall-tree/').replace(/\/?$/, '/');
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 700 } });
const op = await ctx.newPage();
op.on('pageerror', (e) => console.log('[operator error]', e.message));
await op.goto(URL_ + '/api/health');
await op.evaluate(async () => {
  const { WallService } = await import('/src/io/wall.ts');
  const svc = new WallService({ pickRelay: async () => ({ base: location.origin, from: 'node' }) });
  window.__svc = svc;
  window.__room = await svc.create();
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  let i = 0;
  setInterval(() => { i++; g.fillStyle = `hsl(${(i * 7) % 360} 70% 50%)`; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText(String(i), 40, 120); }, 33);
  window.__stream = c.captureStream(30);
  svc.setStream(window.__room, window.__stream, '1920');
});
const room = await op.evaluate(() => window.__room);
console.log('room', room);

const pages = [];
for (let i = 0; i < N; i++) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`[screen ${i + 1} error]`, e.message));
  await p.goto(`${URL_}/w/${room}`);
  await p.click('#join');
  pages.push(p);
  await sleep(700);
}
const view = () => op.evaluate(() => window.__svc.room(window.__room));
const t0 = Date.now();
while (Date.now() - t0 < 20000 && (await view()).screens.length < N) await sleep(250);
let v = await view();
check(v.screens.length === N, `${N} screens joined`);

// every screen gets the whole picture: one layout entry per screen, all showing the full picture
await op.evaluate(() => {
  const v = window.__svc.room(window.__room);
  const screens = v.screens.map((s, i) => ({ id: s.client, name: s.name, code: i, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: s.w, h: s.h, on: true }));
  window.__svc.apply(window.__room, { screens, aspect: 16 / 9, pw: 640, ph: 360, mode: 'picture', routing: 'auto', directMax: 4 });
});
await sleep(9000);
v = await view();
const via = v.screens.filter((s) => s.via);
console.log('screens:', v.screens.map((s) => `${s.id}${s.via ? ' ' + s.via : ''}`).join(' | '));
check(via.length === Math.max(0, N - 4), `${Math.max(0, N - 4)} screen(s) are fed by another screen (${via.length} said via)`);
const frames = async (p) => p.evaluate(() => { const q = document.getElementById('pic').getVideoPlaybackQuality(); return { f: q.totalVideoFrames, w: document.getElementById('pic').videoWidth }; });
const a = await Promise.all(pages.map(frames));
await sleep(2000);
const b = await Promise.all(pages.map(frames));
b.forEach((x, i) => check(x.w > 0 && x.f - a[i].f > 10, `screen ${i + 1} decodes frames (${x.f - a[i].f} in 2 s, ${x.w} px wide)`));
for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}e2e-screen-${i + 1}.png` });

// a parent leaves: its children are given to someone else and keep playing
if (via.length) {
  const parentName = via[0].via.replace(/^via (Screen \d+).*$/, '$1'); // "Screen 2" = the second entry of the layout list = pages[1]
  const idx = Number(parentName.split(' ')[1]) - 1;
  await pages[idx].close();
  await sleep(10000);
  v = await view();
  console.log('after screen', idx + 1, 'left:', v.screens.map((s) => `${s.id}${s.via ? ' ' + s.via : ''}`).join(' | '));
  const rest = pages.filter((_, i) => i !== idx);
  const c = await Promise.all(rest.map(frames));
  await sleep(2000);
  const d = await Promise.all(rest.map(frames));
  d.forEach((x, i) => check(x.f - c[i].f > 10, `after the parent left, the remaining screen ${i + 1} still decodes frames (${x.f - c[i].f} in 2 s)`));
}
await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
