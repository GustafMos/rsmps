// Speed report: renders the heaviest golden projects headless and writes a per-node timing table (src/bench/speed.ts, docs/SPEED.md).
//   npm run speed                      -> ./speed-report.md
//   npm run speed -- out/report.md     -> that path
//   npm run speed -- --frames 12 --width 480
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const frames = opt('frames');
const width = opt('width');
const out = resolve(args.find((a) => !a.startsWith('--')) ?? 'speed-report.md');
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [vitest, 'run', 'src/bench/speed.test.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, SPEED_RUN: '1', SPEED_OUT: out, ...(frames ? { SPEED_FRAMES: frames } : {}), ...(width ? { SPEED_WIDTH: width } : {}) },
});
if (r.status === 0) console.log(`Speed report written to ${out}`);
process.exit(r.status ?? 1);
