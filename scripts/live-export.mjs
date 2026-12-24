#!/usr/bin/env node
/**
 * Writes one graph as a live web page that runs on WebGL2 (no WebGPU needed): index.html with a still and the graph,
 * live.js with the engine and only the nodes used, shaders.json, and the media.
 *   VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json node scripts/live-export.mjs project.rsmps.json --out dir
 *       [--input "Node=file"]...   media for a node, as `rsmps render`
 *       [--html words.html]        real text over the picture
 *       [--title text] [--sections n] [--auto-fall sectionsPerSecond] [--output node] [--node extra.node.ts]
 * Serve the folder over http(s); it does not run from a file:// address.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { copyManifold, generate, globPlugin } from './build-cli.mjs';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const many = (name) => {
  const out = [];
  for (let i; (i = args.indexOf(name)) >= 0; ) out.push(args.splice(i, 2)[1]);
  return out;
};
const one = (name) => many(name).pop();
const out = one('--out');
const html = one('--html');
const title = one('--title');
const sections = one('--sections');
const autoFall = one('--auto-fall');
const output = one('--output');
const inputs = many('--input');
const extraNodes = many('--node').map((f) => resolve(f));
const project = args[0];
if (!project || !out) {
  console.error('Usage: node scripts/live-export.mjs <project.rsmps.json> --out <dir> [--input "Node=file"] [--html words.html]');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'live-export-'));
try {
  generate();
  const common = { bundle: true, logLevel: 'error', plugins: [globPlugin] };
  await build({ ...common, entryPoints: [join(root, 'scripts/live-export/export.ts')], platform: 'node', format: 'esm', outfile: join(work, 'export.mjs'), external: ['sharp', 'webgpu', '@ffmpeg-installer/ffmpeg'], nodePaths: [join(root, 'node_modules')], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
  copyManifold(work);
  symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
  // extra node files are bundled too, then imported by their own path
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  const extras = [];
  for (const [i, f] of extraNodes.entries()) {
    const made = join(work, `extra${i}.mjs`);
    await build({ ...common, entryPoints: [f], platform: 'node', format: 'esm', outfile: made, external: ['sharp', 'webgpu'], nodePaths: [join(root, 'node_modules')] });
    extras.push(made);
  }
  writeFileSync(join(work, 'job.json'), JSON.stringify({ project: resolve(project), out: dir, wasm: join(root, 'public/live/rsmps-shaders.wasm'), inputs, extraNodes: extras, output, sections: sections ? Number(sections) : undefined, autoFall: autoFall !== undefined ? Number(autoFall) : undefined }));
  execFileSync(process.execPath, [join(work, 'export.mjs'), join(work, 'job.json')], { stdio: ['ignore', 'inherit', 'inherit'] });
  const r = JSON.parse(readFileSync(join(work, 'result.json'), 'utf8'));
  if (r.problems.length) {
    console.error('This graph cannot run on a live page:');
    for (const p of r.problems) console.error(`  ${p.node || 'engine'}: ${p.reason}`);
    process.exit(2);
  }

  // the page's program: the runtime and only the node files the graph uses (the app will later hand out built pieces instead)
  const files = r.modules.map((m) => (m.includes('extra') && m.startsWith(work) ? extraNodes[extras.indexOf(m)] : join(root, m)));
  const entry = [
    ...files.map((f, i) => `import * as n${i} from ${JSON.stringify(f)};`),
    `import { boot } from ${JSON.stringify(join(root, 'src/live/main.ts'))};`,
    `boot([${files.map((_, i) => `n${i}`).join(', ')}]);`,
  ].join('\n');
  await build({
    ...common,
    stdin: { contents: entry, resolveDir: root, loader: 'ts' },
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    outfile: join(dir, 'live.js'),
    nodePaths: [join(root, 'node_modules')],
    define: { 'import.meta.env': 'undefined', 'import.meta.url': '__liveBase', 'process.env.NODE_ENV': '"production"' },
    banner: { js: 'var __liveBase=document.baseURI;' },
    external: ['node:*', 'module', 'fs', 'path', 'url'],
  });

  // shaders, without their indentation
  const slim = (s) => s && { ...s, glsl: s.glsl.replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n') };
  const book = Object.fromEntries(Object.entries(r.book).map(([k, p]) => [k, { vs: slim(p.vs), fs: slim(p.fs) }]));
  writeFileSync(join(dir, 'shaders.json'), JSON.stringify(book));

  const data = JSON.stringify({ ...r.data, shaders: 'shaders.json' }).replace(/</g, '\\u003c');
  const words = html ? readFileSync(html, 'utf8') : '';
  const name = (title ?? r.data.graph.name ?? 'Live page').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${name}</title>
<style>
html, body { margin: 0; min-height: 100%; background: #000; color: #fff; font: 16px/1.5 system-ui, sans-serif; }
#live { position: fixed; inset: 0; }
#live img, #live canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
#live canvas { opacity: 0; transition: opacity 0.6s; }
.live-on #live canvas { opacity: 1; }
.live-on #live img { visibility: hidden; transition: visibility 0s 0.6s; }
.live-on, .live-on body { overflow: hidden; touch-action: none; overscroll-behavior: none; }
#words { position: relative; z-index: 1; }
</style>
<link rel="preload" href="shaders.json" as="fetch" crossorigin>
</head>
<body>
<div id="live"><img alt="" src="${r.still}"><canvas aria-hidden="true"></canvas></div>
<main id="words">${words}</main>
<script type="application/json" id="live-data">${data}</script>
<script src="live.js" defer></script>
</body>
</html>
`,
  );

  const row = (label, bytes, gz) => console.log(`  ${label.padEnd(14)} ${String(bytes).padStart(9)} bytes ${String(gz).padStart(8)} gzipped`);
  let total = 0;
  console.log(`\nLive page in ${dir} (${r.modules.length} node files, ${Object.keys(book).length} shader pairs)`);
  for (const f of ['index.html', 'live.js', 'shaders.json']) {
    const b = readFileSync(join(dir, f));
    const gz = gzipSync(b, { level: 9 }).length;
    total += gz;
    row(f, b.length, gz);
  }
  row('before media', '', total);
  const media = r.media.filter((m) => existsSync(join(dir, m))).reduce((n, m) => n + statSync(join(dir, m)).size, 0);
  console.log(`  media          ${String(media).padStart(9)} bytes in ${r.media.length} files`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
