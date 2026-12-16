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
// the Screen Wall page (wall.html + wall.ts -> public/wall.html + public/wall.js)
await build({ entryPoints: [resolve(root, 'phone/wall.ts')], outfile: resolve(out, 'wall.js'), bundle: true, minify: true, format: 'esm', target: 'es2020', platform: 'browser', logLevel: 'warning' });
const wall = (await readFile(resolve(root, 'phone/wall.html'), 'utf8')).replace(/src="[^"]*wall\.ts"/, 'src="/wall.js"');
if (!wall.includes('src="/wall.js"')) throw new Error('phone/wall.html has no script tag for wall.ts');
await writeFile(resolve(out, 'wall.html'), wall);
console.log('pages built: public/crowd.html + crowd.js, public/wall.html + wall.js');
