// Builds the phone page into public/: phone/main.ts -> public/crowd.js (one small file) and phone/index.html -> public/crowd.html.
import { build } from 'esbuild';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'public');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({ entryPoints: [resolve(root, 'phone/main.ts')], outfile: resolve(out, 'crowd.js'), bundle: true, minify: true, format: 'esm', target: 'es2020', platform: 'browser', logLevel: 'warning' });
const html = (await readFile(resolve(root, 'phone/index.html'), 'utf8')).replace(/src="[^"]*main\.ts"/, 'src="/crowd.js"');
if (!html.includes('src="/crowd.js"')) throw new Error('phone/index.html has no script tag for main.ts');
await writeFile(resolve(out, 'crowd.html'), html);
console.log('phone page built: public/crowd.html + public/crowd.js');
