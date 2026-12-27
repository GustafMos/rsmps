// The Mac self-update on a real Mac, with the app just packaged: "download" its own zip (from disk), unpack it, swap it over a
// copy of the app in a temporary folder once the waited-for process has ended, and run the swapped-in copy.
// After: node desktop/scripts/pack.mjs --mac
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createMacUpdater, zipName } from '../build/mac-updater.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const zip = join(root, 'release', zipName(version));
const dir = mkdtempSync(join(tmpdir(), 'rsmps-update-'));
const bundle = join(dir, 'RSMPS.app');
execFileSync('/usr/bin/ditto', [join(root, 'release', 'mac-universal', 'RSMPS.app'), bundle]);
writeFileSync(join(bundle, 'old-copy'), '');

const hash = createHash('sha256');
for await (const chunk of createReadStream(zip)) hash.update(chunk);
const sum = hash.digest('hex');
const release = { tag_name: `v${version}`, prerelease: version.includes('-'), html_url: `https://github.com/GustafMos/rsmps/releases/tag/v${version}` };
const updater = createMacUpdater({
  current: '0.0.1',
  bundle,
  workDir: join(dir, 'work'),
  log: console.log,
  fetch: async (url) => {
    if (url.endsWith('SHA256SUMS.txt')) return new Response(`${sum}  ${zipName(version)}\n`);
    if (url.endsWith('.zip')) return new Response(Readable.toWeb(createReadStream(zip)));
    return new Response(JSON.stringify(url.includes('?') ? [release] : release));
  },
});
await updater.check({ beta: true });
while (updater.state().phase === 'downloading') await new Promise((r) => setTimeout(r, 500));
if (updater.state().phase !== 'ready') throw new Error(`not ready: ${JSON.stringify(updater.state())}`);

const running = spawn('/bin/sleep', ['2']); // stands for the app that is still quitting
let swap;
updater.swapOnQuit({ pid: running.pid, start: (cmd, args) => (swap = spawn(cmd, args, { stdio: 'inherit' })) });
swap.ref(); // the updater lets go of it, this script has to wait for it
const code = await new Promise((ok) => swap.on('exit', ok));
if (code !== 0) throw new Error(`the swap script ended with ${code}`);
if (existsSync(join(bundle, 'old-copy')) || existsSync(`${bundle}.before-update`)) throw new Error('the old app is still there');
const marks = execFileSync('/usr/bin/xattr', ['-r', bundle], { encoding: 'utf8' });
if (marks.includes('com.apple.quarantine')) throw new Error('the new app is quarantined');
// the seal macOS needs to remember microphone / camera permission (desktop/scripts/mac-seal.mjs)
if (!process.env.CSC_LINK) {
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  const req = execFileSync('/usr/bin/codesign', ['--display', '--requirements', '-', bundle], { encoding: 'utf8' });
  if (!req.includes('identifier "rip.scorpy.rsmps"') || req.includes('cdhash')) throw new Error(`unexpected requirement: ${req}`);
}
execFileSync(join(bundle, 'Contents', 'MacOS', 'RSMPS'), ['-e', 'process.exit(0)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit', timeout: 60_000 });
rmSync(dir, { recursive: true, force: true });
console.log('mac self-update: ok');
