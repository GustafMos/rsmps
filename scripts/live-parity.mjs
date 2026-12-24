#!/usr/bin/env node
/**
 * Draws a set of picture nodes twice, with WebGPU (headless renderer's device) and through the WebGL2 live device in a
 * browser with WebGPU switched off, and prints how far apart they are (mean difference in steps of 1/255).
 *   VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json node scripts/live-parity.mjs [name-regex] [--browser firefox] [--keep dir]
 * --all draws every node with a picture input and output instead of the chosen list.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import sharp from 'sharp';
import { generate, globPlugin, copyManifold } from './build-cli.mjs';
import { launch } from './live-browser.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const browserName = flag('--browser') ?? 'chromium';
const keep = flag('--keep');
const reuse = args.includes('--reuse') && !!args.splice(args.indexOf('--reuse'), 1);
const all = args.includes('--all') && !!args.splice(args.indexOf('--all'), 1);
const filter = args[0] ?? '';
const root = join(import.meta.dirname, '..');
const dir = keep ?? mkdtempSync(join(tmpdir(), 'live-parity-'));
mkdirSync(dir, { recursive: true });

// made-up pictures
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270">${body}</svg>`);
const make = (name, body, opaque = true) => {
  let img = sharp(svg(body));
  if (opaque) img = img.flatten({ background: '#000' });
  return img.ensureAlpha().png().toFile(join(dir, name));
};
await make('pic.png', '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2a6b"/><stop offset="1" stop-color="#f0a045"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><circle cx="150" cy="130" r="80" fill="#e8f0ff"/><rect x="260" y="60" width="140" height="150" fill="#1fbf8f"/><path d="M0 270 L120 190 L230 250 L360 170 L480 270 Z" fill="#20101a"/><g stroke="#fff" stroke-width="3">' + Array.from({ length: 12 }, (_, i) => `<line x1="${20 + i * 38}" y1="10" x2="${50 + i * 38}" y2="50"/>`).join('') + '</g>');
await make('pic2.png', '<rect width="480" height="270" fill="#3a0f4f"/>' + Array.from({ length: 30 }, (_, i) => `<circle cx="${(i * 97) % 480}" cy="${(i * 61) % 270}" r="${12 + (i % 5) * 9}" fill="hsl(${i * 47},80%,60%)"/>`).join(''));
await make('alpha.png', '<circle cx="240" cy="135" r="90" fill="#ff3060" fill-opacity="0.75"/><rect x="40" y="40" width="120" height="90" fill="#30d0ff"/>', false);

generate();
const common = { bundle: true, format: 'esm', logLevel: 'error', plugins: [globPlugin] };
await build({ ...common, entryPoints: [join(root, 'scripts/live-parity/ref.ts')], platform: 'node', outfile: join(dir, 'ref.mjs'), external: ['sharp', 'webgpu', '@ffmpeg-installer/ffmpeg'], nodePaths: [join(root, 'node_modules')], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
copyManifold(dir);
const page = await build({ ...common, entryPoints: [join(root, 'scripts/live-parity/page.ts')], platform: 'browser', format: 'iife', write: false, define: { 'import.meta.env': 'undefined', 'import.meta.url': '"file:///"' }, external: ['node:*', 'module', 'fs', 'path', 'url'] });
// the node bundle needs the packages of this checkout
execFileSync('ln', ['-sfn', join(root, 'node_modules'), join(dir, 'node_modules')]);
if (!reuse)
  execFileSync(process.execPath, [join(dir, 'ref.mjs'), dir, join(root, 'public/live/rsmps-shaders.wasm'), filter, ...(all ? ['all'] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });

const list = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8'));
const media = ['pic.png', 'pic2.png', 'alpha.png'].map((f) => ({ id: join(dir, f), name: f, kind: 'image', width: 480, height: 270, large: `data:image/png;base64,${readFileSync(join(dir, f)).toString('base64')}` }));
const browser = await launch(browserName);
let tab = null;
const fresh = async () => {
  await tab?.close();
  tab = await browser.newPage();
  tab.on('console', (m) => m.type() === 'error' && console.log('  [page]', m.text().slice(0, 300)));
  await tab.setContent('<!doctype html><title>parity</title>');
  await tab.addScriptTag({ content: page.outputFiles[0].text });
  return tab.evaluate(() => ({ gpu: !!navigator.gpu }));
};
console.log('WebGPU in the test page:', (await fresh()).gpu ? 'present' : 'absent');
const rows = [];
for (const c of list) {
  const row = { node: c.name, passes: '', mean: '', max: '', result: '' };
  rows.push(row);
  const blocked = (c.problems ?? []).map((p) => `${p.node}: ${p.reason}`).join('; ');
  if (c.error) {
    row.result = `reference failed: ${c.error.slice(0, 160)}`;
    continue;
  }
  const got = await Promise.race([tab.evaluate(([run, m]) => window.runCase(run, m), [c, media]), new Promise((r) => setTimeout(() => r({ error: 'timed out' }), 90_000))]).catch((e) => ({ error: e.message }));
  if (got.error) {
    row.result = `${got.error.slice(0, 220)}${blocked ? ` [trace: ${blocked.slice(0, 120)}]` : ''}`;
    await fresh();
    continue;
  }
  const a = readFileSync(join(dir, c.ref));
  const b = Buffer.from(got.data, 'base64');
  row.passes = got.draws;
  if (got.width !== c.width || got.height !== c.height) {
    row.result = `size ${got.width}x${got.height}, expected ${c.width}x${c.height}`;
    continue;
  }
  let sum = 0;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > max) max = d;
  }
  const mean = sum / a.length;
  row.mean = mean.toFixed(3);
  row.max = max;
  row.result = mean < c.allow ? (c.allow > 1 ? `ok (allowed ${c.allow})` : 'ok') : 'DIFFERS';
  if (mean >= c.allow || keep) {
    const png = (buf, name) => sharp(buf, { raw: { width: c.width, height: c.height, channels: 4 } }).png().toFile(join(dir, name));
    const n = c.ref.replace('.bin', '');
    await png(a, `${n}-webgpu.png`);
    await png(b, `${n}-webgl.png`);
  }
}
await browser.close();
console.log(`\n${'node'.padEnd(44)} passes  mean    max  result`);
for (const r of rows) console.log(`${r.node.padEnd(44)} ${String(r.passes).padStart(6)}  ${String(r.mean).padStart(6)} ${String(r.max).padStart(4)}  ${r.result}`);
console.log(`\n${rows.filter((r) => r.result.startsWith('ok')).length} of ${rows.length} match. Pictures and data: ${dir}`);
process.exit(0);
