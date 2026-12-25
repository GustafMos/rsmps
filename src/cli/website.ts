/**
 * The website tools of the MCP server, on the command line: the export and screenshot scripts of the repository, each in a process
 * of its own. Only from a copy of the repository (the installed app has no scripts): otherwise there is no maker.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WebsiteMaker } from '../mcp/website';

/** The repository this file runs from: beside dist-cli/, or two folders up from src/cli/. */
function repository(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const up of ['..', '../..']) {
    const root = resolve(here, up);
    if (existsSync(join(root, 'scripts/live-export.mjs'))) return root;
  }
  return null;
}

const run = (root: string, args: string[]): Promise<string> =>
  new Promise((done, fail) => {
    execFile(process.execPath, args, { cwd: root, timeout: 280_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      // the graphics card's own notes are not for the assistant
      const said = `${stdout}\n${stderr}`.split('\n').filter((l) => l.trim() && !/artificially reduced|GL Driver Message|^\s+at /.test(l));
      if (err) fail(new Error(said.slice(-8).join('\n') || err.message));
      else done(said.join('\n'));
    });
  });

export function createWebsiteMaker(root = repository()): WebsiteMaker | undefined {
  if (!root) return undefined;
  /** Folders this server wrote a website into: only these may be written again. */
  const mine = new Set<string>();
  return {
    folderHint: 'A new or empty folder on this computer',
    async export({ graph }, given) {
      const folder = resolve(given);
      const there = existsSync(folder) ? readdirSync(folder) : [];
      if (there.length && !mine.has(folder)) throw new Error(`${folder} is not empty. Give a new or empty folder.`);
      const work = mkdtempSync(join(tmpdir(), 'rsmps-site-'));
      try {
        const project = join(work, 'site.rsmps.json');
        writeFileSync(project, JSON.stringify(graph));
        mine.add(folder);
        return { folder, log: await run(root, [join(root, 'scripts/live-export.mjs'), project, '--out', folder]) };
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    },
    async shoot(given, o) {
      const folder = resolve(given);
      if (!existsSync(join(folder, 'index.html'))) throw new Error(`There is no index.html in ${folder}. Use export_website first.`);
      const out = mkdtempSync(join(tmpdir(), 'rsmps-shots-'));
      try {
        const log = await run(root, [join(root, 'scripts/live-shot.mjs'), folder, out, '--size', o.size, '--positions', o.positions.join(','), '--wait', '2500', ...(o.page ? ['--hash', o.page] : [])]);
        const names = readdirSync(out);
        const pngs = o.positions.flatMap((p) => (names.includes(`chromium-${p}.png`) ? [readFileSync(join(out, `chromium-${p}.png`))] : []));
        if (!pngs.length) throw new Error(log || 'No picture was taken.');
        // the files are gone when the answer arrives: their names are left out
        return { pngs, log: log.split('\n').filter((l) => l.startsWith('position') || l.startsWith('No live') || l.includes('[page]')).map((l) => l.replace(/, [^,]*chromium-[\d.]+\.png/, '')).join('\n') };
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
  };
}
