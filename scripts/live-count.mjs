#!/usr/bin/env node
/**
 * What one picture of an exported live page costs: draw calls, instances, vertices and full-screen passes (with the pixels
 * they shade), and the milliseconds per picture with the graphics forced to finish (software graphics: only compare runs).
 *   node scripts/live-count.mjs <site dir> [--positions 0.47] [--size 1440x900] [--list]
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { launch } from './live-browser.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const has = (name) => args.includes(name) && !!args.splice(args.indexOf(name), 1);
const positions = flag('--positions', '0.47').split(',').map(Number);
const [width, height] = flag('--size', '1440x900').split('x').map(Number);
const list = has('--list');
const site = resolve(args[0]);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp' };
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

/** Counts every draw of the page; the draw onto the canvas ends a picture. */
function probe() {
  const P = WebGL2RenderingContext.prototype;
  const zero = () => ({ draws: 0, instances: 0, vertices: 0, full: 0, fullPixels: 0, list: [] });
  let now = zero();
  const state = new WeakMap();
  const of = (gl) => state.get(gl) ?? state.set(gl, { fb: null, vw: 0, vh: 0 }).get(gl);
  const bind = P.bindFramebuffer;
  P.bindFramebuffer = function (target, fb) {
    if (target !== this.READ_FRAMEBUFFER) of(this).fb = fb;
    return bind.call(this, target, fb);
  };
  const viewport = P.viewport;
  P.viewport = function (x, y, w, h) {
    Object.assign(of(this), { vw: w, vh: h });
    return viewport.call(this, x, y, w, h);
  };
  window.__count = { frames: 0, last: null };
  const count = (gl, vertices, instances) => {
    const s = of(gl);
    now.draws++;
    now.instances += instances;
    now.vertices += vertices * instances;
    const full = vertices === 3 && instances === 1;
    if (full) {
      now.full++;
      now.fullPixels += s.vw * s.vh;
    }
    now.list.push(`${s.vw}x${s.vh} ${vertices}v x${instances}`);
    if (s.fb === null) {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      window.__count.last = now;
      window.__count.frames++;
      now = zero();
    }
  };
  for (const [name, at] of [['drawArrays', (a) => [a[2], 1]], ['drawArraysInstanced', (a) => [a[2], a[3]]], ['drawElements', (a) => [a[1], 1]], ['drawElementsInstanced', (a) => [a[1], a[4]]]]) {
    const real = P[name];
    P[name] = function (...a) {
      real.apply(this, a);
      count(this, ...at(a));
    };
  }
}

const browser = await launch('chromium');
const page = await browser.newPage();
await page.addInitScript(probe);
await page.setViewportSize({ width, height });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.rsmpsLive && window.rsmpsLive.state.firstFrameMs !== null, null, { timeout: 90_000, polling: 100 });
for (const p of positions) {
  await page.evaluate((to) => window.rsmpsLive.hold(to, null), p);
  await page.waitForFunction(() => window.rsmpsLive.state.settled >= 2, null, { timeout: 90_000, polling: 100 });
  const from = await page.evaluate(() => [window.__count.frames, performance.now()]);
  await page.waitForFunction((f) => window.__count.frames >= f + 12, from[0], { timeout: 90_000, polling: 20 });
  const to = await page.evaluate(() => [window.__count.frames, performance.now()]);
  const c = await page.evaluate(() => window.__count.last);
  const ms = (to[1] - from[1]) / (to[0] - from[0]);
  console.log(`${width}x${height} position ${p}: ${c.draws} draws, ${c.instances} instances, ${(c.vertices / 1000).toFixed(0)}k vertices, ${c.full} full-screen passes (${(c.fullPixels / 1e6).toFixed(2)} Mpx), ${ms.toFixed(0)} ms per picture`);
  if (list) console.log(c.list.join(' | '));
}
await browser.close();
server.close();
process.exit(0);
