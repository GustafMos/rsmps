#!/usr/bin/env node
/**
 * Writes a project as a live web page that runs on WebGL2 (no WebGPU needed). A Page node with Layout "Live, full screen" gives
 * the whole page, words included; without one the picture wired into Image Out is shown.
 *   VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json node scripts/live-export.mjs project.rsmps.json --out dir
 *       [--input "Node=file"]...   media for a node, as `rsmps render`
 *       [--html words.html]        text over the picture (only without a Page node)
 *       [--title text] [--sections n] [--auto-fall sectionsPerSecond] [--output node] [--node extra.node.ts]
 * Serve the folder over http(s); it does not run from a file:// address. Empties nothing: give it an empty folder.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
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
  console.error('Usage: node scripts/live-export.mjs <project.rsmps.json> --out <dir> [--input "Node=file"]');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'live-export-'));
try {
  generate();
  const common = { bundle: true, logLevel: 'error', plugins: [globPlugin] };
  await build({ ...common, entryPoints: [join(root, 'scripts/live-export/export.ts')], platform: 'node', format: 'esm', outfile: join(work, 'export.mjs'), external: ['sharp', 'webgpu', 'esbuild', '@ffmpeg-installer/ffmpeg'], nodePaths: [join(root, 'node_modules')], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
  copyManifold(work);
  symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
  // extra node files are bundled too, then imported by their own path
  const dir = resolve(out);
  mkdirSync(dir, { recursive: true });
  const extras = [];
  for (const [i, f] of extraNodes.entries()) {
    const made = join(work, `extra${i}.mjs`);
    await build({ ...common, entryPoints: [f], platform: 'node', format: 'esm', outfile: made, external: ['sharp', 'webgpu'], nodePaths: [join(root, 'node_modules')] });
    extras.push({ source: f, built: made });
  }
  writeFileSync(join(work, 'job.json'), JSON.stringify({ root, project: resolve(project), out: dir, wasm: join(root, 'public/live/rsmps-shaders.wasm'), inputs, extraNodes: extras, output, sections: sections ? Number(sections) : undefined, autoFall: autoFall !== undefined ? Number(autoFall) : undefined, words: html ? readFileSync(html, 'utf8') : undefined, title }));
  try {
    execFileSync(process.execPath, [join(work, 'export.mjs'), join(work, 'job.json')], { stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    process.exit(2);
  }
  const r = JSON.parse(readFileSync(join(work, 'result.json'), 'utf8'));
  for (const line of r.baked) console.log(`Baked: ${line}`);
  for (const line of r.notes) console.log(`Note: ${line}`);

  const row = (label, bytes, gz) => console.log(`  ${label.padEnd(14)} ${String(bytes).padStart(9)} bytes ${String(gz).padStart(8)} gzipped`);
  let total = 0;
  let media = 0;
  let count = 0;
  console.log(`\nLive page in ${dir} (${r.modules.length} node types)`);
  for (const f of r.files) {
    if (/^((media|fonts)\/|stills-)/.test(f)) {
      media += statSync(join(dir, f)).size;
      count++;
      continue;
    }
    const b = readFileSync(join(dir, f));
    const gz = gzipSync(b, { level: 9 }).length;
    total += gz;
    row(f, b.length, gz);
  }
  row('before media', '', total);
  console.log(`  media          ${String(media).padStart(9)} bytes in ${count} files`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
