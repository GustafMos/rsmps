#!/usr/bin/env node
/**
 * Opens an exported live page in a headless browser with WebGPU switched off, scrolls it to the positions asked for and takes
 * a screenshot of each, standing still at time --at (seconds) once everything is loaded; prints the first-frame time and the cost of a frame (software graphics: far slower than a real card).
 *   node scripts/live-shot.mjs <site dir> <shots dir> [--positions 0.35,0.95] [--size 1280x720] [--browser firefox] [--at 1]
 *       [--hash about]   open a page of the site by its address    [--wait 700]   milliseconds to wait before each picture (words gather)
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { launch } from './live-browser.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const positions = flag('--positions', '0.35,0.95').split(',').map(Number);
const [width, height] = flag('--size', '1280x720').split('x').map(Number);
const browserName = flag('--browser', 'chromium');
const at = Number(flag('--at', '1'));
const hash = flag('--hash', '');
const wait = Number(flag('--wait', '700'));
const [site, shots] = args.map((a) => resolve(a));
mkdirSync(shots, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  try {
    const body = readFileSync(join(site, path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await launch(browserName);
// the page's own rules forbid eval, which the waiting below uses
const page = await browser.newPage({ bypassCSP: true });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('  [page]', m.text().slice(0, 300)));
await page.setViewportSize({ width, height });
await page.goto(hash ? `${url}#${hash.replace(/^#/, '')}` : url);
/** Wait in the page until `test` is true (both browsers understand a promise). */
const until = (test, ms = 90_000) =>
  page.evaluate(
    ([source, limit]) =>
      new Promise((done) => {
        const from = performance.now();
        const look = () => {
          if (eval(source) || performance.now() - from > limit) done(!!eval(source));
          else setTimeout(look, 50);
        };
        look();
      }),
    [test, ms],
  );
if (!(await until('window.rsmpsLive && window.rsmpsLive.state.firstFrameMs !== null'))) {
  console.log('No live picture:', await page.evaluate(() => window.rsmpsLive?.state.error ?? 'did not start'));
  await page.screenshot({ path: join(shots, `${browserName}-still.png`) });
} else {
  console.log(`WebGPU in the page: ${await page.evaluate(() => (navigator.gpu ? 'present' : 'absent'))}`);
  console.log(`first live frame after ${Math.round(await page.evaluate(() => window.rsmpsLive.state.firstFrameMs))} ms`);
  for (const p of positions) {
    // stand still: the same position and time every run, full size, and wait until every picture it needs has arrived
    await page.evaluate(([to, seconds]) => window.rsmpsLive.hold(to, seconds), [p, at]);
    // (behind a page opened by its address the picture may rest and never count as settled: not waited for long)
    if (!(await until('window.rsmpsLive.state.settled >= 2', hash ? 6_000 : 90_000)) && !hash) console.log(`position ${p}: did not settle`);
    await new Promise((r) => setTimeout(r, wait));
    const file = join(shots, `${browserName}-${p}.png`);
    await page.screenshot({ path: file });
    const s = await page.evaluate(() => ({ ...window.rsmpsLive.state }));
    console.log(`position ${p}: ${s.width}x${s.height}, ${Math.round(s.frameMs)} ms per frame, ${file}${s.error ? `, error: ${s.error}` : ''}`);
  }
}
await browser.close();
server.close();
process.exit(0);
