// The `rsmps` command of the installed app: a small launcher file in a folder that terminals search. No Electron here, so that it can be
// tested with plain Node. A file without our marker line is somebody else's: it is never replaced or removed.
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

export const MARKER = 'RSMPS command (made by the RSMPS app)';

const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export const shLauncher = (node, entry) => `#!/bin/sh\n# ${MARKER}\nexec ${shQuote(node)} ${shQuote(entry)} "$@"\n`;

// An AppImage is mounted somewhere new on every run: the launcher has the AppImage mount itself (its own --appimage-mount, which
// prints the folder and stays until stopped) and runs the command inside. Not through the app: AppRun may put --no-sandbox first.
export const appImageLauncher = (appImage) =>
  `#!/bin/sh
# ${MARKER}
tmp=$(mktemp -d) || exit 2
mkfifo "$tmp/mount" || exit 2
${shQuote(appImage)} --appimage-mount </dev/null >"$tmp/mount" &
pid=$!
trap 'kill $pid 2>/dev/null; rm -rf "$tmp"' EXIT
trap 'exit 130' HUP INT TERM
IFS= read -r app <"$tmp/mount"
if [ ! -x "$app/resources/cli/node" ]; then
  echo "rsmps: the RSMPS AppImage could not be opened (moved or deleted? FUSE missing?). Open RSMPS once to renew this command." >&2
  exit 2
fi
"$app/resources/cli/node" "$app/resources/cli/entry.mjs" "$@"
`;

/** rsmps.cmd. desktop/installer.nsh writes the same text (command.test.mjs compares them). */
export function windowsLauncher(cliDir, localAppData = '') {
  let dir = cliDir;
  const base = localAppData.replace(/\\+$/, '') + '\\';
  const inside = !!localAppData && dir.toLowerCase().startsWith(base.toLowerCase());
  const rest = inside ? dir.slice(base.length) : dir;
  dir = (inside ? '%LOCALAPPDATA%\\' : '') + rest.replace(/%/g, '%%');
  const run = `"${dir}\\node.exe" "${dir}\\entry.mjs" %*`;
  // cmd reads this file in the console's code page: a path with other letters needs UTF-8 while it is read, and the old page back after
  const utf8 = /[^\x20-\x7e]/.test(rest);
  const lines = ['@echo off', `rem ${MARKER}`, 'setlocal DisableDelayedExpansion'];
  if (utf8) lines.push(`for /f "tokens=2 delims=:." %%c in ('chcp') do set "RSMPS_CP=%%c"`, 'chcp 65001 >nul', run, 'set "RSMPS_EXIT=%errorlevel%"', 'chcp %RSMPS_CP% >nul', 'exit /b %RSMPS_EXIT%');
  else lines.push(run, 'exit /b %errorlevel%');
  return lines.join('\r\n') + '\r\n';
}

const defaults = (o = {}) => ({ platform: process.platform, env: process.env, home: homedir(), resourcesPath: process.resourcesPath ?? '', appImage: process.env.APPIMAGE ?? '', systemBin: '/usr/local/bin', ...o });

function read(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' ? null : ''; // there but unreadable: not ours
  }
}
const ours = (text) => !!text && text.split(/\r?\n/, 3).some((l) => l === `# ${MARKER}` || l === `rem ${MARKER}`);
const writable = (dir) => {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/** Which file is (or would be) the command: ours if there is one, else whoever has the name, else where to put it. */
function target(o) {
  if (o.platform === 'win32') return join(o.env.LOCALAPPDATA || join(o.home, 'AppData', 'Local'), 'Microsoft', 'WindowsApps', 'rsmps.cmd');
  const local = join(o.home, '.local', 'bin', 'rsmps');
  if (o.platform !== 'darwin') return local;
  const system = join(o.systemBin, 'rsmps');
  const both = [system, local];
  return both.find((f) => ours(read(f))) ?? both.find((f) => read(f) !== null) ?? (writable(o.systemBin) ? system : local);
}

function expected(o) {
  if (!o.resourcesPath) return null;
  const cli = join(o.resourcesPath, 'cli');
  const node = join(cli, o.platform === 'win32' ? 'node.exe' : 'node');
  if (!existsSync(node) || !existsSync(join(cli, 'entry.mjs'))) return null;
  if (o.platform === 'win32') return windowsLauncher(cli, o.env.LOCALAPPDATA);
  if (o.platform === 'linux' && o.appImage) return appImageLauncher(o.appImage);
  return shLauncher(node, join(cli, 'entry.mjs'));
}

function pathAdvice(o, file) {
  if (o.platform === 'win32') return { onPath: true, hint: '' };
  const dir = dirname(file);
  // an app started from the desktop does not see the terminal's PATH: /usr/local/bin is on every Mac's
  const onPath = (o.platform === 'darwin' && dir === o.systemBin) || String(o.env.PATH ?? '').split(delimiter).includes(dir);
  const rc = o.platform === 'darwin' ? '~/.zshrc' : '~/.profile';
  return { onPath, hint: onPath ? '' : `If a terminal does not find it, add this line to ${rc}: export PATH="$HOME/.local/bin:$PATH"` };
}

/**
 * @returns {{ state: 'installed'|'missing'|'other'|'unavailable', path: string, onPath: boolean, hint: string }}
 * "missing" includes a launcher of ours that points somewhere else: installing rewrites it.
 */
export function commandInfo(opts) {
  const o = defaults(opts);
  const want = expected(o);
  const path = target(o);
  if (want === null) return { state: 'unavailable', path, onPath: false, hint: '' };
  const have = read(path);
  const state = have === null ? 'missing' : have === want ? 'installed' : ours(have) ? 'missing' : 'other';
  return { state, path, ...pathAdvice(o, path) };
}

function write(o, path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
  if (o.platform !== 'win32') chmodSync(path, 0o755);
}

export function installCommand(opts) {
  const o = defaults(opts);
  const info = commandInfo(o);
  if (info.state === 'missing') write(o, info.path, expected(o));
  return commandInfo(o);
}

export function removeCommand(opts) {
  const o = defaults(opts);
  const path = target(o);
  if (ours(read(path))) rmSync(path, { force: true });
  return commandInfo(o);
}

/** At app start: a launcher of ours that is out of date (an update or a move of the app) is written again. Never creates one. */
export function refreshCommand(opts) {
  const o = defaults(opts);
  const want = expected(o);
  const path = target(o);
  const have = read(path);
  if (want === null || have === want || !ours(have)) return false;
  write(o, path, want);
  return true;
}
