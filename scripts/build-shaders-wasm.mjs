#!/usr/bin/env node
/**
 * Builds rust/shaders (the WGSL to GLSL ES 3.00 translator the web page export uses) to WebAssembly and writes
 * public/live/rsmps-shaders.wasm. The file is committed; it is loaded only while exporting and is never part of the app's
 * main bundle or of an exported page.
 *   node scripts/build-shaders-wasm.mjs
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'rust', 'shaders');
const out = path.join(root, 'public', 'live', 'rsmps-shaders.wasm');
const home = process.env.HOME ?? '';
// Keep machine paths out of the output.
const rustflags = [process.env.RUSTFLAGS ?? '', `--remap-path-prefix=${root}=.`, `--remap-path-prefix=${home}/.cargo=cargo`].join(' ').trim();
const env = { ...process.env, RUSTFLAGS: rustflags, PATH: `${process.env.PATH}:${home}/.cargo/bin` };
const r = spawnSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], { stdio: 'inherit', env, cwd: crate });
if (r.status !== 0) process.exit(r.status || 1);
mkdirSync(path.dirname(out), { recursive: true });
copyFileSync(path.join(crate, 'target', 'wasm32-unknown-unknown', 'release', 'rsmps_shaders.wasm'), out);
const bytes = readFileSync(out);
console.log(`wrote ${path.relative(root, out)} (${bytes.length} bytes, ${gzipSync(bytes).length} gzipped)`);
