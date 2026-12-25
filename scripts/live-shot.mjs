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
import { shootPositions } from '../desktop/shot-steps.mjs';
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
await shootPositions(
  {
    evaluate: (code) => page.evaluate(code),
    take: async (name) => {
      const file = join(shots, `${browserName}-${name}.png`);
      await page.screenshot({ path: file });
      return file;
    },
  },
  { positions, at, wait, hash },
);
await browser.close();
server.close();
process.exit(0);
