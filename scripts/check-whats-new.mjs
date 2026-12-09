// CI guard: the version in package.json must have its tries file (the "Test this beta" / "What's new" project).
import { existsSync, readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const file = `src/io/whats-new/tries/${version}.ts`;
const fail = () => {
  console.error(`No tries for ${version}: add ${file} (see docs/test-checklists/README.md)`);
  process.exit(1);
};
if (!existsSync(file)) fail();
const text = readFileSync(file, 'utf8');
const release = !version.includes('-');
if (!text.includes(`version: '${version}'`) && !(release && text.includes('// no changes since the last beta'))) fail();
console.log(`Tries found for ${version}.`);
