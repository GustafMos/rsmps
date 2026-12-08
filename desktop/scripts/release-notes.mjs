// Prints the CHANGELOG.md section for a version: node desktop/scripts/release-notes.mjs 0.4.0 > notes.md
// Exits 1 if the version has no section, so a release cannot go out without changelog notes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = (process.argv[2] ?? '').replace(/^v/, '');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lines = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split(/\r?\n/);
const head = (l) => /^## \[/.test(l);
const start = lines.findIndex((l) => head(l) && l.startsWith(`## [${version}]`));
if (!version || start < 0) {
  console.error(`CHANGELOG.md has no section "## [${version}]".`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && head(l));
if (end < 0) end = lines.length;
const body = lines.slice(start + 1, end).join('\n').trim();
let out = `${body}\n`;
// A version with a dash (0.80.0-beta.1) is a test build: say so, and say how to try it and where to report problems.
if (version.includes('-')) {
  out +=
    '\nThis is a beta: a test build of the next version. On a phone or any browser, open the beta at https://gustafmos.github.io/rsmps/beta/ . To get betas in the desktop app, turn on Settings > General > Get beta updates. ' +
    'What to try: the test checklists at https://github.com/GustafMos/rsmps/tree/main/docs/test-checklists . ' +
    'Found a problem? Use the Beta problem form: https://github.com/GustafMos/rsmps/issues/new?template=beta-bug.yml\n' +
    '\nWant to help shape RSMPS? Join the Discord: https://discord.gg/C7T4VwdD88\n';
}
process.stdout.write(out);
