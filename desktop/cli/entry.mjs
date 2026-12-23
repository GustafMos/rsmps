// The entry of the `rsmps` command that comes with the desktop app. It runs in resources/cli/, on the Node program beside it, next to
// rsmps.mjs (the command line bundle). Not Electron's own program as Node: Electron refuses the external buffers WebGPU reads pictures with.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Where the app keeps its settings (Electron's userData for the product name RSMPS). */
function userData() {
  if (process.platform === 'win32') return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'RSMPS');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'RSMPS');
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'RSMPS');
}

const sha256 = (file) =>
  new Promise((ok, fail) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('error', fail).on('end', () => ok(h.digest('hex')));
  });

/** The app's FFmpeg add-on, if it is installed (a download only while it is still the file that was checked, like in the app). */
async function addonFfmpeg() {
  try {
    const s = JSON.parse(readFileSync(join(userData(), 'addons', 'state.json'), 'utf8')).ffmpeg;
    if (!s || !existsSync(s.path)) return null;
    if (s.source === 'download' && s.binarySha256 && (await sha256(s.path)) !== s.binarySha256) return null;
    return s.path;
  } catch {
    return null;
  }
}

delete process.env.ELECTRON_RUN_AS_NODE;
if (!process.env.FFMPEG_PATH && ['render', 'mcp', 'formats', '--list-formats'].includes(process.argv[2])) {
  const found = await addonFfmpeg();
  if (found) process.env.FFMPEG_PATH = found;
}
// rsmps.mjs runs itself only when it is the program that was started: say that it is
const cli = fileURLToPath(new URL('./rsmps.mjs', import.meta.url));
process.argv[1] = cli;
await import(pathToFileURL(cli).href);
