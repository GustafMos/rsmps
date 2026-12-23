// npm run desktop:smoke: runs the packaged (unpacked) app once with --smoke-test and prints its JSON result.
// npm run desktop:smoke:phone: same with --smoke-phone (also tests the on-demand phone server end to end).
// npm run desktop:smoke:assistant: --smoke-assistant (the AI assistant connection saves a project, a picture and a clip into a temp folder).
// npm run desktop:smoke:command: --smoke-command (the `rsmps` command; see smoke-command.mjs).
// Build one first: node desktop/scripts/pack.mjs --dir
// Extra arguments are passed to the app (for example --no-sandbox on a CI runner without the SUID sandbox helper).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The `rsmps` command has no window: its own script.
if (process.argv.includes('--smoke-command')) await import('./smoke-command.mjs'); // it exits by itself

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = join(root, 'release');
const dirs = existsSync(rel) ? readdirSync(rel).filter((d) => d.endsWith('-unpacked') || d.startsWith('mac')) : [];
const candidates = [];
for (const d of dirs) {
  if (process.platform === 'win32') candidates.push(join(rel, d, 'RSMPS.exe'));
  else if (process.platform === 'darwin') candidates.push(join(rel, d, 'RSMPS.app', 'Contents', 'MacOS', 'RSMPS'));
  else candidates.push(join(rel, d, 'rsmps'));
}
const exe = candidates.find(existsSync);
if (!exe) {
  console.error('No unpacked build found in release/. Run: node desktop/scripts/pack.mjs --dir');
  process.exit(2);
}
const extra = process.argv.slice(2);
const args = extra.includes('--smoke-addons') && !extra.some((a) => a.startsWith('--smoke-ffmpeg=')) ? [...extra, `--smoke-ffmpeg=${(await import('node:module')).createRequire(import.meta.url)('@ffmpeg-installer/ffmpeg').path}`] : extra;
const r = spawnSync(exe, ['--smoke-test', ...args], { stdio: 'inherit', timeout: extra.includes('--smoke-assistant') ? 660000 : 120000 });
process.exit(r.status ?? 1);
