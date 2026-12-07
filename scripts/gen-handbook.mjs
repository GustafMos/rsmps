// Writes the node handbook (generated from the node definitions, see src/help/handbook.ts) as files.
//
//   npm run docs:handbook                      Markdown into docs/handbook/ (one file per node + wire types + index)
//   node scripts/gen-handbook.mjs --html dist/handbook [--app-url ../]
//                                              the same pages as static HTML with a search box, for the GitHub Pages deploy (/handbook/)
import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globPlugin } from './build-cli.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const htmlDir = flag('--html');
const appUrl = flag('--app-url');
const outDir = resolve(root, htmlDir ?? 'docs/handbook');
const format = htmlDir ? 'html' : 'md';

const bundled = await build({ entryPoints: [join(root, 'src', 'help', 'cli.ts')], bundle: true, write: false, format: 'esm', platform: 'node', target: 'node20', external: ['sharp', 'webgpu', '@ffmpeg-installer/ffmpeg'], plugins: [globPlugin], logLevel: 'error' });
const { handbookFiles } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const files = handbookFiles(format, appUrl);

if (!htmlDir) rmSync(outDir, { recursive: true, force: true }); // docs/handbook is fully generated: a removed node must not leave a stale page
for (const [path, text] of Object.entries(files)) {
  const full = join(outDir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}
console.log(`wrote ${Object.keys(files).length} files to ${outDir}`);
