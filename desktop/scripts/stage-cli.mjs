// Stages the `rsmps` command into .desktop-cli/ (electron-builder puts it in resources/cli/, outside the asar): the command line bundle,
// the entry, an official Node to run them (checked against a pinned SHA-256) and only the node_modules they load on this platform.
// Usage: node desktop/scripts/stage-cli.mjs [win32|darwin|linux]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, '.desktop-cli');
const platform = process.argv[2] ?? process.platform;
if (!['win32', 'darwin', 'linux'].includes(platform)) throw new Error(`stage-cli: unknown platform "${platform}".`);

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`stage-cli: ${cmd} ${args.join(' ')} failed (${r.status ?? r.error?.message}).`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run(process.execPath, [join(root, 'scripts', 'build-cli.mjs')]);
for (const f of ['rsmps.mjs', 'manifold.wasm']) cpSync(join(root, 'dist-cli', f), join(out, f));
cpSync(join(root, 'desktop', 'cli', 'entry.mjs'), join(out, 'entry.mjs'));
writeFileSync(join(out, 'package.json'), JSON.stringify({ type: 'module' }));
cpSync(join(root, 'public', 'skies'), join(out, 'skies'), { recursive: true }); // the built-in skies (NodeHost.appFile)

// ---- node_modules ----

function locate(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules', name);
    if (existsSync(join(p, 'package.json'))) return p;
    if (dirname(dir) === dir) return null;
  }
}
const noExtras = (p) => !/\.(map|md|ts|cts|mts)$/i.test(p) || /(licen[sc]e|copying|notice)[^\\/]*$/i.test(p);
/** A package and, unless told otherwise, its dependencies, kept flat (a second version would need nesting: none today). */
const copied = new Set();
function copy(name, from = root, { keep = () => true, deps = true } = {}) {
  if (copied.has(name)) return;
  const dir = locate(name, from);
  if (!dir) throw new Error(`stage-cli: ${name} is not installed (npm ci).`);
  copied.add(name);
  cpSync(dir, join(out, 'node_modules', name), { recursive: true, dereference: true, filter: (p) => noExtras(p) && keep(p.slice(dir.length).replace(/\\/g, '/')) });
  if (deps) for (const dep of Object.keys(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies ?? {})) copy(dep, dir);
}

const dawn = platform === 'darwin' ? 'darwin-universal' : `${platform}-x64`;
// index.js needs no dependency at run time (@webgpu/types and debug are for its types and build scripts)
copy('webgpu', root, { deps: false, keep: (rel) => rel === '' || ['/index.js', '/package.json', '/LICENSE.md', '/dist', `/dist/${dawn}`].includes(rel) || rel.startsWith(`/dist/${dawn}/`) });
// its dependencies are copied flat beside it
copy('sharp', root, { keep: (rel) => !/^\/(src|install|node_modules)(\/|$)/.test(rel) });
// macOS: one WebAssembly build serves both CPUs (npm ci on the build machine installs only its own native one).
const native = platform === 'darwin' ? [] : [`@img/sharp-${platform}-x64`, ...(platform === 'linux' ? ['@img/sharp-libvips-linux-x64'] : [])];
if (native.length && native.every((n) => locate(n, root))) for (const n of native) copy(n);
else {
  if (native.length) console.warn(`stage-cli: ${native.join(', ')} not installed here, using the WebAssembly build of sharp.`);
  copy('@img/sharp-wasm32');
}

// ---- Node ----

const runtime = JSON.parse(readFileSync(join(root, 'desktop', 'cli', 'node-runtime.json'), 'utf8'));
const cache = join(root, 'desktop', 'build', 'node');

/** Downloads (once) and unpacks the pinned Node for `key`; returns the program and its licence file. */
async function node(key) {
  const { file, sha256 } = runtime.builds[key];
  const archive = join(cache, file);
  const hash = () => createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (!existsSync(archive) || hash() !== sha256) {
    mkdirSync(cache, { recursive: true });
    // curl is on every build runner and follows the machine's proxy settings
    run('curl', ['-sSfL', '--retry', '3', '-o', archive, `https://nodejs.org/dist/v${runtime.version}/${file}`]);
    if (hash() !== sha256) throw new Error(`stage-cli: ${file} does not match its pinned SHA-256.`);
  }
  const top = file.replace(/\.(zip|tar\.gz)$/, '');
  const dir = join(cache, key);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (file.endsWith('.zip')) {
    const wanted = [`${top}/node.exe`, `${top}/LICENSE`];
    const files = unzipSync(new Uint8Array(readFileSync(archive)), { filter: (f) => wanted.includes(f.name) });
    for (const name of wanted) writeFileSync(join(dir, name.split('/')[1]), files[name]);
    return { program: join(dir, 'node.exe'), licence: join(dir, 'LICENSE') };
  }
  run('tar', ['-xzf', archive, '-C', dir, `${top}/bin/node`, `${top}/LICENSE`]);
  return { program: join(dir, top, 'bin', 'node'), licence: join(dir, top, 'LICENSE') };
}

let licence;
if (platform === 'darwin') {
  const [x64, arm64] = [await node('darwin-x64'), await node('darwin-arm64')];
  run('lipo', ['-create', x64.program, arm64.program, '-output', join(out, 'node')]); // macOS only, like the universal app itself
  licence = x64.licence;
} else {
  const n = await node(`${platform}-x64`);
  cpSync(n.program, join(out, platform === 'win32' ? 'node.exe' : 'node'));
  licence = n.licence;
}
if (platform !== 'win32') chmodSync(join(out, 'node'), 0o755);
cpSync(licence, join(out, 'LICENSE.node.txt'));
console.log(`staged the rsmps command for ${platform} into ${out} (Node ${runtime.version})`);
