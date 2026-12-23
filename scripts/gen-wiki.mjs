// Writes the GitHub wiki, generated from the repo (see src/help/wiki.ts), as a flat folder of Markdown files.
//
//   npm run docs:wiki                          into dist/wiki (.github/workflows/wiki.yml publishes it)
//   node scripts/gen-wiki.mjs --out <dir>
//
// Needs the full git history and the tags: node versions come from it.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { globPlugin } from './build-cli.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outArg = args[args.indexOf('--out') + 1];
if (!args.includes('--out') || !outArg) throw new Error('usage: node scripts/gen-wiki.mjs --out <dir>');
const outDir = resolve(outArg);
// old pages are removed first, so only accept a folder that holds nothing but pages
if (existsSync(outDir) && readdirSync(outDir).some((f) => !f.endsWith('.md'))) throw new Error(`${outDir} holds other files than .md: give an empty or new folder`);

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
if (git('rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error('gen-wiki needs the full git history (node versions come from it). Run: git fetch --unshallow --tags (in CI: fetch-depth: 0).');

const list = (dir, test) => readdirSync(join(root, dir), { recursive: true }).map((f) => `${dir}/${String(f).replace(/\\/g, '/')}`).filter((f) => test(f)).sort();
const read = (f) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');

// bundle the app's own code; every node file is imported on its own, to know which file defines which node
const nodeFiles = list('src/engine/nodes', (f) => f.endsWith('.node.ts'));
const presetFiles = list('src/io/presets', (f) => f.endsWith('.json'));
const entry = [
  ...nodeFiles.map((f, i) => `import * as n${i} from './${f.replace(/\.ts$/, '')}';`),
  ...presetFiles.map((f, i) => `import p${i} from './${f}';`),
  `export const nodeModules = [${nodeFiles.map((f, i) => `['${f}', n${i}]`).join(',')}];`,
  `export const presets = [${presetFiles.map((_, i) => `p${i}`).join(',')}];`,
  "export { Registry } from './src/engine/define';",
  "export { createRegistry } from './src/cli/nodes';",
  "export { TEMPLATES } from './src/io/templates';",
  "export { buildHandbook } from './src/help/handbook';",
  "export * from './src/help/wiki';",
].join('\n');
const bundled = await build({ stdin: { contents: entry, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', target: 'node20', external: ['sharp', 'webgpu', '@ffmpeg-installer/ffmpeg'], plugins: [globPlugin], logLevel: 'error' });
// from a file, not a data: URL: an error (a dead link) would print the whole bundle
const bundleDir = mkdtempSync(join(tmpdir(), 'rsmps-wiki-'));
const bundleFile = join(bundleDir, 'wiki.mjs');
writeFileSync(bundleFile, bundled.outputFiles[0].text);
const app = await import(pathToFileURL(bundleFile).href).finally(() => rmSync(bundleDir, { recursive: true, force: true }));

// history: what each merge on the first parent changed, and where the version changed
const commits = git('log', '--first-parent', '-m', '--reverse', '-M', '--name-status', '--format=@%H', 'HEAD', '--', 'src/engine/nodes', 'package.json')
  .split(/^@/m)
  .slice(1)
  .map((block) => {
    const [hash, ...lines] = block.split('\n');
    const files = lines
      .filter((l) => l.includes('\t'))
      .map((l) => l.split('\t'))
      .filter((f) => f.at(-1).endsWith('.node.ts'))
      .map((f) => ({ status: f[0], path: f.at(-1), ...(f.length > 2 ? { from: f[1] } : {}) }));
    return { hash, files };
  });
const bumps = new Map();
for (const block of git('log', '--first-parent', '-m', '-p', '-U0', '-G^ *"version":', '--format=@%H', 'HEAD', '--', 'package.json').split(/^@(?=[0-9a-f]{40}$)/m).slice(1)) {
  const version = /^\+ *"version": *"([^"]+)"/m.exec(block)?.[1];
  if (version) bumps.set(block.slice(0, 40), version);
}
const byFile = app.versionsFromLog(commits.map((c) => ({ files: c.files, version: bumps.get(c.hash) })));

const versions = new Map();
for (const [file, mod] of app.nodeModules) {
  for (const id of new app.Registry().registerModule(mod)) if (byFile.has(file)) versions.set(id, byFile.get(file));
}
const defs = app.createRegistry().list();
for (const d of defs) if (!versions.has(d.id)) console.warn(`warning: no version known for node "${d.id}" (not committed yet?)`);

const docs = list('docs', (f) => /^docs\/[^/]+\.md$/.test(f));
app.checkGuides(docs);
const guides = Object.fromEntries(Object.keys(app.GUIDE_PAGES).map((f) => [f, read(f)]));
const pages = existsSync(join(root, 'docs/wiki'))
  ? Object.fromEntries(list('docs/wiki', (f) => /^docs\/wiki\/[^/]+\.md$/.test(f)).map((f) => [f.slice('docs/wiki/'.length, -3), read(f)]))
  : {};

const { files, collisions } = app.buildWiki({
  defs,
  handbook: app.buildHandbook({ list: () => defs }, app.TEMPLATES),
  templates: app.TEMPLATES,
  presets: app.presets,
  pages,
  guides,
  versions,
  releases: { dates: app.changelogDates(read('CHANGELOG.md')), tags: new Set(git('tag', '--list').split('\n').filter(Boolean)) },
  stat: (p) => (existsSync(join(root, p)) ? (statSync(join(root, p)).isDirectory() ? 'dir' : 'file') : null),
});

mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) rmSync(join(outDir, f));
for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text);
for (const c of collisions) console.log(`name taken: ${c}`);
console.log(`wrote ${Object.keys(files).length} pages to ${outDir}`);
