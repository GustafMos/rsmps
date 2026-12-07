// Runs the golden-projects check (src/golden). `--update` rewrites tests/golden. See docs/GOLDEN.md.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const update = process.argv.includes('--update');
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [vitest, 'run', 'src/golden/golden.test.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, GOLDEN_RUN: '1', ...(update ? { GOLDEN_UPDATE: '1' } : {}) },
});
process.exit(r.status ?? 1);
