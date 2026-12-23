import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARKER, appImageLauncher, commandInfo, installCommand, refreshCommand, removeCommand, shLauncher, windowsLauncher } from './command.mjs';

const shQuoted = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'rsmps-cmd-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function app(name, platform = 'linux') {
  const resources = join(dir, name);
  mkdirSync(join(resources, 'cli'), { recursive: true });
  writeFileSync(join(resources, 'cli', platform === 'win32' ? 'node.exe' : 'node'), '');
  writeFileSync(join(resources, 'cli', 'entry.mjs'), '');
  return resources;
}
const opts = (more = {}) => ({ platform: 'linux', home: join(dir, 'home'), env: { PATH: '/usr/bin' }, appImage: '', systemBin: join(dir, 'system'), resourcesPath: app('app'), ...more });

describe('the rsmps command', () => {
  it('installs, says so and removes', () => {
    const o = opts();
    expect(commandInfo(o).state).toBe('missing');
    const done = installCommand(o);
    expect(done).toMatchObject({ state: 'installed', onPath: false, path: join(dir, 'home', '.local', 'bin', 'rsmps') });
    expect(done.hint).toContain('export PATH="$HOME/.local/bin:$PATH"');
    expect(readFileSync(done.path, 'utf8')).toContain(MARKER);
    if (process.platform !== 'win32') expect(statSync(done.path).mode & 0o111).not.toBe(0);
    expect(removeCommand(o).state).toBe('missing');
    expect(existsSync(done.path)).toBe(false);
  });

  it('knows when its folder is on the PATH', () => {
    const o = opts({ env: { PATH: join(dir, 'home', '.local', 'bin') } });
    expect(installCommand(o)).toMatchObject({ onPath: true, hint: '' });
  });

  it('never touches a file that is not ours', () => {
    const o = opts();
    const file = commandInfo(o).path;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '#!/bin/sh\necho someone else\n');
    expect(installCommand(o).state).toBe('other');
    expect(removeCommand(o).state).toBe('other');
    expect(refreshCommand(o)).toBe(false);
    expect(readFileSync(file, 'utf8')).toContain('someone else');
  });

  it('rewrites its own launcher when the app has moved, and never creates one by itself', () => {
    const o = opts();
    expect(refreshCommand(o)).toBe(false);
    installCommand(o);
    const moved = { ...o, resourcesPath: app('moved') };
    expect(commandInfo(moved).state).toBe('missing');
    expect(refreshCommand(moved)).toBe(true);
    expect(commandInfo(moved).state).toBe('installed');
  });

  it('on a Mac uses the system folder when it can, else the home folder', () => {
    const o = opts({ platform: 'darwin' });
    expect(commandInfo(o).path).toBe(join(dir, 'home', '.local', 'bin', 'rsmps'));
    mkdirSync(o.systemBin, { recursive: true });
    expect(installCommand(o)).toMatchObject({ path: join(o.systemBin, 'rsmps'), onPath: true, state: 'installed' });
  });

  it('is unavailable without the command files (a development run)', () => {
    expect(installCommand(opts({ resourcesPath: '' })).state).toBe('unavailable');
  });

  it.skipIf(process.platform === 'win32')('passes any path and argument through sh unchanged', () => {
    const odd = join(dir, `a b'c "d" $e \`f\``);
    mkdirSync(odd, { recursive: true });
    const program = join(odd, 'node');
    writeFileSync(program, '#!/bin/sh\nfor a in "$@"; do printf "[%s]" "$a"; done\nexit 7\n', { mode: 0o755 });
    const file = join(dir, 'run');
    writeFileSync(file, shLauncher(program, join(odd, 'e.mjs')), { mode: 0o755 });
    const r = spawnSync('sh', [file, 'x y', '"q"', '$HOME'], { encoding: 'utf8' });
    expect(r.stdout).toBe(`[${join(odd, 'e.mjs')}][x y]["q"][$HOME]`);
    expect(r.status).toBe(7);
    // a stand-in AppImage: prints where it is "mounted" and stays, like the real one
    mkdirSync(join(odd, 'resources', 'cli'), { recursive: true });
    writeFileSync(join(odd, 'resources', 'cli', 'node'), readFileSync(program), { mode: 0o755 });
    const image = join(odd, 'app.AppImage');
    writeFileSync(image, `#!/bin/sh\nprintf '%s\\n' ${shQuoted(odd)}\nexec sleep 30 >/dev/null 2>&1\n`, { mode: 0o755 });
    writeFileSync(file, appImageLauncher(image));
    const a = spawnSync('sh', [file, 'x y'], { encoding: 'utf8', timeout: 20000 });
    expect(a.stdout).toBe(`[${join(odd, 'resources', 'cli', 'entry.mjs')}][x y]`);
    expect(a.status).toBe(7);
  });

  it('writes a Windows launcher', () => {
    const text = windowsLauncher('C:\\Users\\Zoë\\AppData\\Local\\Programs\\RSMPS\\resources\\cli', 'C:\\Users\\Zoë\\AppData\\Local');
    expect(text).toBe(`@echo off\r\nrem ${MARKER}\r\nsetlocal DisableDelayedExpansion\r\n"%LOCALAPPDATA%\\Programs\\RSMPS\\resources\\cli\\node.exe" "%LOCALAPPDATA%\\Programs\\RSMPS\\resources\\cli\\entry.mjs" %*\r\nexit /b %errorlevel%\r\n`);
    const elsewhere = windowsLauncher('D:\\Bilder 100%\\å\\cli', 'C:\\Users\\a\\AppData\\Local');
    expect(elsewhere).toContain('chcp 65001 >nul');
    expect(elsewhere).toContain('"D:\\Bilder 100%%\\å\\cli\\node.exe"');
  });

  it('the installer writes the same Windows launcher', () => {
    const nsh = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'installer.nsh'), 'utf8');
    const lines = [...nsh.matchAll(/FileWrite \$R2 '(.*)'\r?\n/g)].map((m) => m[1].replaceAll('$\\r$\\n', '\r\n').replaceAll('$R4', '%LOCALAPPDATA%\\Programs\\RSMPS\\resources\\cli'));
    expect(lines.join('')).toBe(windowsLauncher('C:\\L\\Programs\\RSMPS\\resources\\cli', 'C:\\L'));
  });
});
