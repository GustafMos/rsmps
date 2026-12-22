// Zip a plugin folder into a .rsmps-plugin file:  npm run plugin:pack -- <folder> [out-file]
// The folder holds plugin.json, main.js and an optional assets/ folder. Plain node + fflate, no other tools.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { zipSync } from 'fflate';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: npm run plugin:pack -- <folder> [out-file]');
  process.exit(1);
}
const root = resolve(dir);
const files = {};
const walk = (d) => {
  for (const name of readdirSync(d).sort()) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const full = join(d, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[relative(root, full).split(sep).join('/')] = new Uint8Array(readFileSync(full));
  }
};
walk(root);
for (const need of ['plugin.json', 'main.js']) {
  if (!files[need]) {
    console.error(`Missing ${need} in ${root}`);
    process.exit(1);
  }
}
let manifest;
try {
  manifest = JSON.parse(new TextDecoder().decode(files['plugin.json']));
} catch {
  console.error('plugin.json is not valid JSON');
  process.exit(1);
}
const out = resolve(process.argv[3] ?? `${manifest.id || basename(root)}-${manifest.version || '0.0.0'}.rsmps-plugin`);
// fixed file times so the same folder always gives the same bytes
const zipped = zipSync(files, { level: 9, mtime: new Date('2020-01-01T00:00:00Z') });
writeFileSync(out, zipped);
console.log(`${out}  (${Object.keys(files).length} files, ${(zipped.length / 1024).toFixed(1)} KB)`);
