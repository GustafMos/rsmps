// node desktop/scripts/smoke.mjs --smoke-command: the `rsmps` command of the packaged app, through the launcher the app writes, in a
// temporary home. --gpu-optional: a computer without graphics may fail to draw (what happened is printed). --appimage=<file>: the Linux
// AppImage instead of the unpacked build.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appImageLauncher, installCommand } from '../command.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const flags = process.argv.slice(2);
const gpuOptional = flags.includes('--gpu-optional');
const appImage = flags.find((a) => a.startsWith('--appimage='))?.slice('--appimage='.length);
const win = process.platform === 'win32';

const rel = join(root, 'release');
const resourcesPath = (existsSync(rel) ? readdirSync(rel) : [])
  .map((d) => (process.platform === 'darwin' ? join(rel, d, 'RSMPS.app', 'Contents', 'Resources') : d.endsWith('-unpacked') ? join(rel, d, 'resources') : ''))
  .find((d) => d && existsSync(join(d, 'cli', 'entry.mjs')));
if (!resourcesPath) {
  console.error('No unpacked build with the rsmps command in release/. Run: node desktop/scripts/pack.mjs --dir');
  process.exit(2);
}

const tmp = mkdtempSync(join(tmpdir(), 'rsmps-command-'));
const home = join(tmp, 'home');
const work = join(tmp, 'work dir é');
mkdirSync(work, { recursive: true });
const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: join(home, '.config') };
for (const k of ['DISPLAY', 'WAYLAND_DISPLAY', 'ELECTRON_RUN_AS_NODE']) delete env[k]; // the command needs no display

const info = installCommand({ env, home, resourcesPath, appImage: '', systemBin: join(tmp, 'system') });
if (info.state !== 'installed') throw new Error(`The launcher was not written: ${JSON.stringify(info)}`);
if (appImage) writeFileSync(info.path, appImageLauncher(resolve(appImage)), { mode: 0o755 });

/** How to start the launcher: on Windows a .cmd file needs cmd.exe. */
function start(args) {
  if (!win) return [info.path, args, {}];
  const q = (a) => `"${String(a).replace(/"/g, '\\"')}"`;
  return ['cmd.exe', ['/d', '/s', '/c', `"${[info.path, ...args].map(q).join(' ')}"`], { windowsVerbatimArguments: true }];
}
function rsmps(...args) {
  const [cmd, argv, more] = start(args);
  return spawnSync(cmd, argv, { cwd: work, env, encoding: 'utf8', timeout: 300000, maxBuffer: 256 << 20, ...more });
}
const failed = [];
function check(name, ok, r) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) {
    failed.push(name);
    if (r) console.log(`exit ${r.status} ${r.error?.message ?? ''}\n${String(r.stdout).slice(-2000)}\n${String(r.stderr).slice(-4000)}`);
  }
}
function drawing(name, ok, r) {
  if (!ok && gpuOptional) console.log(`skip ${name} (allowed without graphics): exit ${r.status}\n${String(r.stderr).slice(-1500)}`);
  else check(name, ok, r);
}

try {
  let r = rsmps('--help');
  check('--help', r.status === 0 && r.stdout.includes('rsmps render'), r);

  r = rsmps('nodes', '--json');
  let count = 0;
  try {
    count = JSON.parse(r.stdout).length;
  } catch {
    /* cut off */
  }
  check(`nodes --json, complete through a pipe (${count} nodes, ${r.stdout?.length} characters)`, r.status === 0 && count > 100, r);

  const odd = 'two words "quoted" é';
  r = rsmps(odd);
  check('a wrong command gives exit code 2, its argument unchanged', r.status === 2 && r.stderr.includes(`Unknown command "${odd}"`), r);

  writeFileSync(join(work, 'spec.json'), JSON.stringify({ parts: { block: { recipe: 'box 10 10 10 | bevel sharp 0.6 2', look: { base: 'plastic', color: '#d4241c' } } } }));
  r = rsmps('model', 'scene', 'spec.json', '--out', 'a.rsmps.json');
  check('model scene', r.status === 0 && existsSync(join(work, 'a.rsmps.json')), r);
  r = rsmps('check', 'a.rsmps.json');
  check('check', r.status === 0 && r.stdout.startsWith('OK:'), r);

  r = rsmps('model', 'scene', 'spec.json', '--out', 'b.rsmps.json', '--picture', 'a.png');
  const png = (f) => existsSync(f) && readFileSync(f).subarray(1, 4).toString() === 'PNG';
  drawing('model scene --picture', r.status === 0 && png(join(work, 'a.png')), r);
  if (png(join(work, 'a.png'))) copyFileSync(join(work, 'a.png'), join(tmpdir(), 'rsmps-command-picture.png'));

  r = rsmps('render', 'a.rsmps.json', '--kind', 'image', '--format', 'png', '--size', '1920x1080', '--render-quality', 'proxy', '--out', 'render out');
  const out = join(work, 'render out');
  const files = existsSync(out) ? readdirSync(out).filter((f) => f.endsWith('.png')) : [];
  drawing('render to PNG', r.status === 0 && files.length > 0 && png(join(out, files[0])), r);

  // MCP over stdio: answers initialize
  const answer = await new Promise((done) => {
    const [cmd, argv, more] = start(['mcp']);
    const p = spawn(cmd, argv, { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'], ...more });
    let text = '';
    let err = '';
    const finish = (status) => {
      clearTimeout(timer);
      p.stdin.end();
      if (win) spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f']);
      else p.kill();
      done({ status, stdout: text, stderr: err });
    };
    const timer = setTimeout(() => finish(null), 60000);
    p.stdout.on('data', (d) => {
      text += d;
      if (text.includes('\n')) finish(0);
    });
    p.stderr.on('data', (d) => (err += d));
    p.on('exit', (code) => finish(code));
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } }) + '\n');
  });
  check('mcp answers initialize over stdio', answer.stdout.includes('"serverInfo"'), answer);
} finally {
  try {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    /* Windows may still hold a file */
  }
}
console.log(failed.length ? `${failed.length} failed.` : 'The rsmps command works.');
process.exit(failed.length ? 1 : 0);
