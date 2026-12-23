import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { TEMPLATES } from '../io/templates';
import type { GraphDoc } from '../engine/types';
import { buildHandbook } from './handbook';
import { buildWiki, changelogDates, checkGuides, GUIDE_PAGES, REPO_URL, safeName, UNRELEASED, versionsFromLog, type PathKind, type WikiInput } from './wiki';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n');
const stat = (p: string): PathKind => (existsSync(join(root, p)) ? (statSync(join(root, p)).isDirectory() ? 'dir' : 'file') : null);
const mdIn = (dir: string) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.md')) : []);
const presets = Object.values(import.meta.glob('../io/presets/*.json', { eager: true, import: 'default' })) as GraphDoc[];

const defs = createRegistry().list();
const input: WikiInput = {
  defs,
  handbook: buildHandbook({ list: () => defs }, TEMPLATES),
  templates: TEMPLATES,
  presets,
  pages: Object.fromEntries(mdIn('docs/wiki').map((f) => [f.slice(0, -3), read(`docs/wiki/${f}`)])),
  guides: Object.fromEntries(Object.keys(GUIDE_PAGES).map((f) => [f, read(f)])),
  versions: new Map([['pixelate', { added: '0.4.0', updated: UNRELEASED }]]),
  releases: { dates: new Map([['0.4.0', '2026-01-02']]), tags: new Set(['v0.4.0']) },
  stat,
};
const { files } = buildWiki(input);
const WIKI = `${REPO_URL}/wiki`;

describe('wiki', () => {
  it('knows every guide in docs/', () => {
    expect(() => checkGuides(mdIn('docs').map((f) => `docs/${f}`))).not.toThrow();
    expect(() => checkGuides(['docs/NEW_THING.md'])).toThrow(/NEW_THING/);
  });

  it('has a page per node, with names that are unique whatever the case', () => {
    const names = Object.keys(files).map((f) => f.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(defs.length + Object.keys(GUIDE_PAGES).length);
    for (const f of Object.keys(files)) expect(f).toMatch(/^[A-Za-z0-9_-]+\.md$/);
    expect(safeName('Flip & Rotate 90°')).toBe('Flip-and-Rotate-90');
  });

  it('every link goes to a generated page or to a file in the repo', () => {
    const inRepo = new RegExp(`^(?:${REPO_URL}/(?:blob|tree)/main|https://raw\\.githubusercontent\\.com/GustafMos/rsmps/main)/([^#]*)`);
    for (const [file, text] of Object.entries(files)) {
      // code is not link syntax
      const prose = text.replace(/^[ \t]*```[\s\S]*?^[ \t]*```/gm, '').replace(/`[^`\n]*`/g, '');
      for (const [, url] of prose.matchAll(/\]\(([^)\s]+)/g)) {
        expect(url, file).toMatch(/^(https?:|#|mailto:)/);
        const repo = inRepo.exec(url);
        if (repo) expect(stat(repo[1]), `${file}: ${url}`).not.toBeNull();
        if (url.startsWith(`${WIKI}/`)) expect(files[`${url.slice(WIKI.length + 1).split('#')[0]}.md`], `${file}: ${url}`).toBeDefined();
      }
    }
  });

  it('writes a node page: table, limitations, then the handbook sections', () => {
    const md = files['Pixelate.md'];
    expect(md).toContain(`| Added in | [0.4.0](${REPO_URL}/releases/tag/v0.4.0) (2026-01-02) |`);
    expect(md).toContain('| Last updated | next beta |');
    expect(md).toMatch(/\| Used in \| (\d+ built-in|No built-in)/);
    expect(md.indexOf('## Known limitations')).toBeLessThan(md.indexOf('## Settings'));
    expect(md).not.toContain('# Pixelate');
    expect(files['Nodes.md']).toMatch(/<summary>.+<\/summary>\n\n\| Node \|/);
  });

  it('resolves the link forms of docs/wiki pages and guides, and fails on unknown ones', () => {
    const withPage = (text: string) => buildWiki({ ...input, pages: { Try: text } }).files['Try.md'];
    expect(withPage('[a](wiki:Nodes) [b](node:pixelate#settings) [c](repo:docs/CLI.md) `[d](node:nope)`')).toBe(
      `[a](${WIKI}/Nodes) [b](${WIKI}/Pixelate#settings) [c](${REPO_URL}/blob/main/docs/CLI.md) \`[d](node:nope)\``,
    );
    for (const bad of ['[a](wiki:Nope)', '[a](node:nope)', '[a](repo:nope.md)', '[a](CLI.md)']) expect(() => withPage(bad), bad).toThrow();
    const guide = buildWiki({ ...input, pages: {}, guides: { 'docs/CLI.md': '# T\n\n[m](MCP.md#x) [n](handbook/nodes/pixelate.md) [l](../LICENSE) [s](../src)' } }).files['Command-line.md'];
    expect(guide).toContain(`[m](${WIKI}/AI-assistants#x) [n](${WIKI}/Pixelate) [l](${REPO_URL}/blob/main/LICENSE) [s](${REPO_URL}/tree/main/src)`);
    expect(guide).toMatch(/^_From \[docs\/CLI\.md\]/);
  });

  it('reads versions from the history: added, updated, sweeps, renames, unreleased', () => {
    const f = (status: string, path: string, from?: string) => ({ status, path, from });
    const sweep = Array.from({ length: 31 }, (_, i) => f('M', i ? `n/x${i}` : 'n/a'));
    const v = versionsFromLog([
      { version: '1', files: [f('A', 'n/a'), f('A', 'n/b'), f('A', 'n/c')] },
      { files: [f('M', 'n/a')] }, // ships with the next bump
      { version: '2', files: [] },
      { files: sweep },
      { version: '3', files: [f('R100', 'm/b', 'n/b'), f('D', 'n/c'), f('A', 'm/c')] },
      { version: '3', files: [f('A', 'n/d')] }, // same version again: not a bump
    ]);
    expect(v.get('n/a')).toEqual({ added: '1', updated: '2' });
    expect(v.get('m/b')).toEqual({ added: '1', updated: '1' });
    expect(v.get('m/c')).toEqual({ added: '1', updated: '3' });
    expect(v.get('n/d')).toEqual({ added: UNRELEASED, updated: UNRELEASED });
    expect(changelogDates('## [Unreleased]\n## [2] - 2026-02-03\n').get('2')).toBe('2026-02-03');
  });
});
