#!/usr/bin/env node
/**
 * Makes a "Save with media" file (name.rsmps.zip) from a project whose asset ids are file paths (absolute, or from the project's folder).
 *   node scripts/pack-project.mjs project.rsmps.json out.rsmps.zip
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { generate, globPlugin } from './build-cli.mjs';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('Usage: node scripts/pack-project.mjs <project.rsmps.json> <out.rsmps.zip>');
  process.exit(1);
}
const work = mkdtempSync(join(tmpdir(), 'pack-project-'));
try {
  generate();
  await build({ bundle: true, logLevel: 'error', plugins: [globPlugin], entryPoints: [join(root, 'scripts/pack-project/pack.ts')], platform: 'node', format: 'esm', outfile: join(work, 'pack.mjs'), external: ['sharp', 'webgpu', 'esbuild', '@ffmpeg-installer/ffmpeg'], nodePaths: [join(root, 'node_modules')], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
  symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'));
  execFileSync(process.execPath, [join(work, 'pack.mjs'), ...args], { stdio: 'inherit' });
} finally {
  rmSync(work, { recursive: true, force: true });
}
