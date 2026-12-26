/**
 * The GitHub wiki, built from the repo so that nothing is kept twice: the hand-written pages in docs/wiki, the guides in docs/,
 * one page per node and per wire type (from the handbook) and an index. Pure functions only (no files, no git): the caller
 * (scripts/gen-wiki.mjs, and wiki.test.ts) reads the files and the history and passes them in.
 *
 * The output is a flat folder of Markdown files; on a GitHub wiki the file name is the page name (`-` is shown as a space).
 */
import { CATEGORIES, type AnyNodeDef } from '../engine/types';
import type { Template } from '../io/templates';
import { typesUsed } from '../io/plugin-host';
import { LIMITS_HEADING, limitsOf, pageIdForNode, pageIdForWire, pageToMarkdown, type Handbook, type HbPage } from './handbook';

export const REPO_URL = 'https://github.com/GustafMos/rsmps';
const RAW_URL = 'https://raw.githubusercontent.com/GustafMos/rsmps/main';
const WIKI_URL = `${REPO_URL}/wiki`;
const ISSUES_URL = `${REPO_URL}/issues/new/choose`;
/** Hidden because the app places them itself (grouping, the viewer, Export LUT, SDF scenes, loop groups). Other hidden nodes are retired. */
const APP_PLACED = new Set(['group', 'group-input', 'group-output', 'work-camera', 'lut-identity', 'sdf-render', 'own-loop']);
const RETIRED_NOTE = 'Older node: opens in old projects, no longer in the Add menu.';
const APP_PLACED_NOTE = 'Behind-the-scenes node: the app places it for you, so it is not in the Add menu.';

/** Guides mirrored into the wiki: repo path -> page name. A new docs/*.md must be listed here or in GUIDE_EXCLUDED. */
export const GUIDE_PAGES: Readonly<Record<string, string>> = {
  'docs/ANDROID.md': 'Android',
  'docs/CAMERA_TRACK.md': 'Camera-tracking',
  'docs/CHARACTERS.md': '3D-characters',
  'docs/CLI.md': 'Command-line',
  'docs/CLOTH.md': 'Cloth-guide',
  'docs/ENGINE.md': 'Engine',
  'docs/FIRE_SMOKE.md': 'Fire-and-smoke',
  'docs/FORMATS.md': 'Output-formats',
  'docs/GAME_ASSETS.md': 'Game-assets',
  'docs/GOLDEN.md': 'Golden-projects',
  'docs/LIVE_INPUT.md': 'Live-inputs',
  'docs/MATERIALS.md': 'Material-solver',
  'docs/MCP.md': 'AI-assistants',
  'docs/MOCAP.md': 'Motion-capture',
  'docs/MODELS_3D.md': '3D-models-together',
  'docs/PLUGINS.md': 'Plugins',
  'docs/PRINT_AND_SCAN.md': 'Print-and-scan',
  'docs/RAYTRACING.md': 'Raytracing',
  'docs/RECIPES.md': 'Recipes',
  'docs/RUST.md': 'Rust-core',
  'docs/SPEED.md': 'Speed',
  'docs/SPLATS.md': 'Splats-from-video',
  'docs/UI_RULES.md': 'UI-rules',
  'crowd-relay/README.md': 'Crowd-relay',
  'src/engine/audio/README.md': 'Audio-and-MIDI',
};
// WALLPAPER.md: the unreleased prototype's design notes; move it to GUIDE_PAGES when the wallpaper ships.
export const GUIDE_EXCLUDED: readonly string[] = ['docs/AGENT_RULES.md', 'docs/WALLPAPER.md'];

/** Fails on a docs/*.md that is neither mirrored nor excluded. */
export function checkGuides(docFiles: readonly string[]): void {
  const unknown = docFiles.filter((f) => !GUIDE_PAGES[f] && !GUIDE_EXCLUDED.includes(f));
  if (unknown.length) throw new Error(`Not in the wiki: ${unknown.join(', ')}. Add it to GUIDE_PAGES or GUIDE_EXCLUDED in src/help/wiki.ts.`);
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Versions                                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export const UNRELEASED = 'next beta';
/** A merge that touches more node files than this is a sweeping edit: it does not count as an update of each node. */
const SWEEP = 30;

export interface LogCommit {
  /** The package.json version at this commit, when the commit touched the version line. */
  version?: string;
  /** Node files the commit changed against its first parent. */
  files: { status: string; path: string; from?: string }[];
}
export interface FileVersions {
  added: string;
  updated: string;
}

/**
 * `commits` oldest first, along the first parent. Changes collect until the next commit that changes the version: that is the version
 * they shipped in (what is left over is `next beta`). Returns added / updated per file path, following renames.
 */
export function versionsFromLog(commits: readonly LogCommit[]): Map<string, FileVersions> {
  type H = { added: string; updated?: string };
  const live = new Map<string, H>();
  const gone = new Map<string, H>(); // deleted files by file name, in case one comes back elsewhere
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  let current: string | undefined;
  let pending: LogCommit['files'][] = [];
  const flush = (version: string) => {
    for (const files of pending) {
      const counts = files.length <= SWEEP;
      // deletions first, so a move that git saw as delete + add keeps its history
      for (const f of [...files].sort((a, b) => Number(b.status[0] === 'D') - Number(a.status[0] === 'D'))) {
        if (f.status[0] === 'D') {
          const h = live.get(f.path);
          if (h) gone.set(base(f.path), h);
          live.delete(f.path);
          continue;
        }
        let h = live.get(f.path);
        let isNew = false;
        if (f.status[0] === 'R' && f.from) {
          h = live.get(f.from);
          live.delete(f.from);
        } else if (!h) {
          h = gone.get(base(f.path));
          isNew = !h;
        }
        h ??= { added: version };
        live.set(f.path, h);
        // a pure rename (R100) is not a change to the node
        if (!isNew && f.status !== 'R100' && counts) h.updated = version;
      }
    }
    pending = [];
  };
  for (const c of commits) {
    if (c.files.length) pending.push(c.files);
    if (c.version && c.version !== current) {
      current = c.version;
      flush(current);
    }
  }
  flush(UNRELEASED);
  return new Map([...live].map(([p, h]) => [p, { added: h.added, updated: h.updated ?? h.added }]));
}

/** `## [x] - date` headings of CHANGELOG.md. */
export function changelogDates(changelog: string): Map<string, string> {
  return new Map([...changelog.matchAll(/^## \[([^\]]+)\] - (\d{4}-\d{2}-\d{2})/gm)].map((m) => [m[1], m[2]]));
}

export interface Releases {
  dates: ReadonlyMap<string, string>;
  tags: ReadonlySet<string>;
}
function versionText(v: string | undefined, rel: Releases, withDate: boolean): string {
  if (!v) return 'Unknown';
  if (v === UNRELEASED) return v;
  const href = rel.tags.has(`v${v}`) ? `${REPO_URL}/releases/tag/v${v}` : `${REPO_URL}/blob/main/CHANGELOG.md`;
  const date = rel.dates.get(v);
  return `[${v}](${href})${withDate && date ? ` (${date})` : ''}`;
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Names and links                                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** A title as a wiki page name: only letters, digits and hyphens. */
export const safeName = (title: string): string =>
  title.replace(/&/g, ' and ').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export const wikiUrl = (page: string): string => (page === 'Home' ? WIKI_URL : `${WIKI_URL}/${page}`);

/** Applies `fn` to the Markdown outside fenced blocks and inline code. */
export function outsideCode(md: string, fn: (text: string) => string): string {
  return md
    .split(/(^[ \t]*(?:```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*(?:```|~~~)[ \t]*$|(?![\s\S])))/m)
    .map((part, i) => (i % 2 ? part : part.split(/(``[^\n]+?``|`[^`\n]+`)/).map((s, j) => (j % 2 ? s : fn(s))).join('')))
    .join('');
}

/** `<thing>` in plain text would be swallowed as an HTML tag. */
const escapeHtml = (md: string) => outsideCode(md, (t) => t.replace(/</g, '&lt;'));
const cell = (s: string) => escapeHtml(s.replace(/\s+/g, ' ')).replace(/\|/g, '\\|');

/** Rewrites every `](target)` outside code. */
const mapLinks = (md: string, fn: (target: string) => string) =>
  outsideCode(md, (t) => t.replace(/\]\(\s*([^()\s]+(?:\([^()\s]*\))?)((?:\s+"[^"]*")?)\s*\)/g, (_m, target: string, title: string) => `](${fn(target)}${title})`));

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
export type PathKind = 'file' | 'dir' | null;

interface Names {
  nodes: ReadonlyMap<string, string>;
  wires: ReadonlyMap<string, string>;
  /** Every page name that will be written. */
  all: ReadonlySet<string>;
  stat: (repoPath: string) => PathKind;
}

function repoLink(path: string, hash: string, names: Names, from: string): string {
  const kind = names.stat(path);
  if (!kind) throw new Error(`${from}: link to "${path}", which does not exist`);
  if (kind === 'file' && IMAGE.test(path)) return `${RAW_URL}/${path}`;
  return `${REPO_URL}/${kind === 'dir' ? 'tree' : 'blob'}/main/${path}${hash}`;
}

const splitHash = (s: string): [string, string] => {
  const i = s.indexOf('#');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i)];
};
const isAbsoluteLink = (s: string) => /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//') || s.startsWith('#');

/** The link forms of docs/wiki pages: `wiki:Page-Name`, `node:<id>`, `repo:path`. Web links and `#anchors` pass through. */
function pageLink(target: string, names: Names, from: string): string {
  const [head, hash] = splitHash(target);
  if (head.startsWith('wiki:')) {
    const page = head.slice(5);
    if (!names.all.has(page)) throw new Error(`${from}: unknown wiki page "${target}"`);
    return wikiUrl(page) + hash;
  }
  if (head.startsWith('node:')) {
    const page = names.nodes.get(head.slice(5));
    if (!page) throw new Error(`${from}: unknown node "${target}"`);
    return wikiUrl(page) + hash;
  }
  if (head.startsWith('repo:')) return repoLink(head.slice(5).replace(/^\/|\/$/g, ''), hash, names, from);
  if (isAbsoluteLink(target)) return target;
  throw new Error(`${from}: relative link "${target}"; use wiki:, node: or repo:`);
}

/** A relative link in a mirrored guide, as it reads in the repo. */
function guideLink(target: string, names: Names, from: string): string {
  if (isAbsoluteLink(target)) return target;
  const [rel, hash] = splitHash(target);
  const parts = rel.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg !== '..') parts.push(seg);
    else if (!parts.pop()) throw new Error(`${from}: link "${target}" leaves the repository`);
  }
  const path = parts.join('/');
  if (GUIDE_PAGES[path]) return wikiUrl(GUIDE_PAGES[path]) + hash;
  const own = /^docs\/wiki\/([^/]+)\.md$/.exec(path)?.[1];
  if (own && names.all.has(own)) return wikiUrl(own) + hash;
  const hb = /^docs\/handbook(?:\/(.*))?$/.exec(path);
  if (hb) {
    const rest = hb[1] ?? '';
    if (rest === '' || rest === 'index.md' || rest === 'nodes') return wikiUrl('Nodes') + hash;
    if (rest === 'wires' || rest === 'wires/index.md') return wikiUrl('Wire-types') + hash;
    const m = /^(nodes|wires)\/(.+)\.md$/.exec(rest);
    const page = m && (m[1] === 'nodes' ? names.nodes : names.wires).get(m[2].replace(/__/g, '/'));
    if (!page) throw new Error(`${from}: link to "${path}", which does not exist`);
    return wikiUrl(page) + hash;
  }
  return repoLink(path, hash, names, from);
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Pages                                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** In how many built-in graphs each node type appears (once per graph, nodes inside groups included). */
export function templateUse(templates: readonly Template[], presets: readonly Template['graph'][]): Map<string, number> {
  // a preset that a template is built from is the same graph: count it once
  const key = (g: Template['graph']) => g.nodes.map((n) => `${n.id}:${n.type}`).sort().join();
  const seen = new Set(templates.map((t) => key(t.graph)));
  const count = new Map<string, number>();
  for (const g of [...templates.map((t) => t.graph), ...presets.filter((p) => !seen.has(key(p)))]) {
    for (const type of typesUsed(g.nodes)) count.set(type, (count.get(type) ?? 0) + 1);
  }
  return count;
}

export interface WikiInput {
  defs: readonly AnyNodeDef[];
  handbook: Handbook;
  templates: readonly Template[];
  presets: readonly Template['graph'][];
  /** docs/wiki/*.md: page name -> text. */
  pages: Readonly<Record<string, string>>;
  /** The mirrored guides: repo path (a key of GUIDE_PAGES) -> text. */
  guides: Readonly<Record<string, string>>;
  /** Node id -> versions; a node that is missing shows "Unknown". */
  versions: ReadonlyMap<string, FileVersions>;
  releases: Releases;
  /** What a path in the repo is. */
  stat: (repoPath: string) => PathKind;
}
export interface Wiki {
  /** File name -> Markdown. */
  files: Record<string, string>;
  /** Names that had to be changed because another page had them. */
  collisions: string[];
}

export function buildWiki(input: WikiInput): Wiki {
  const { handbook: hb, releases } = input;
  const taken = new Map<string, string>(); // lower-case name -> who
  const collisions: string[] = [];
  const claim = (name: string, who: string) => {
    const other = taken.get(name.toLowerCase());
    if (other) throw new Error(`Two wiki pages are called "${name}": ${other} and ${who}`);
    taken.set(name.toLowerCase(), who);
  };
  for (const name of Object.keys(input.pages)) claim(name, `docs/wiki/${name}.md`);
  for (const path of Object.keys(input.guides)) claim(GUIDE_PAGES[path], path);
  claim('Nodes', 'the node index');
  claim('Wire-types', 'the wire index');

  const pick = (who: string, candidates: string[]) => {
    const name = candidates.find((c) => c && !taken.has(c.toLowerCase()));
    if (!name) throw new Error(`No free wiki page name for ${who}`);
    if (name !== candidates[0]) collisions.push(`${who}: "${candidates[0]}" is ${taken.get(candidates[0].toLowerCase())}, so it is "${name}"`);
    claim(name, who);
    return name;
  };
  const wireNames = new Map<string, string>(hb.wireTypes.map((t) => [t, pick(`wire ${t}`, [safeName(hb.get(pageIdForWire(t))!.title.replace(/ wire$/, '')) + '-wire', `${safeName(t)}-wire`])]));
  const family = (d: AnyNodeDef) => (CATEGORIES as Record<string, { title: string }>)[d.category]?.title ?? d.category;
  const nodeNames = new Map<string, string>();
  for (const d of [...input.defs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const t = safeName(d.title) || safeName(d.id);
    nodeNames.set(d.id, pick(`node ${d.id}`, [t, `${t}-${safeName(family(d))}`, `${t}-${safeName(d.id)}`]));
  }

  const names: Names = {
    nodes: nodeNames,
    wires: wireNames,
    stat: input.stat,
    all: new Set([...Object.keys(input.pages), ...Object.keys(input.guides).map((p) => GUIDE_PAGES[p]), 'Nodes', 'Wire-types', ...wireNames.values(), ...nodeNames.values()]),
  };
  const linkTo = (id: string): string => {
    if (id === 'index') return wikiUrl('Nodes');
    if (id === 'wires') return wikiUrl('Wire-types');
    const [kind, ...rest] = id.split('/');
    const page = (kind === 'node' ? nodeNames : wireNames).get(rest.join('/'));
    if (!page) throw new Error(`Handbook link to an unknown page: ${id}`);
    return wikiUrl(page);
  };
  /** A handbook page without its title, family line and summary. */
  const sectionsOf = (p: HbPage) => {
    const md = pageToMarkdown(hb, p, linkTo);
    const at = md.indexOf('\n## ');
    return at < 0 ? '' : md.slice(at + 1);
  };

  const files: Record<string, string> = {};
  for (const [name, text] of Object.entries(input.pages)) files[`${name}.md`] = mapLinks(text, (t) => pageLink(t, names, `docs/wiki/${name}.md`));
  for (const [path, text] of Object.entries(input.guides)) {
    const body = mapLinks(text.replace(/^\uFEFF?\s*# [^\n]*\n+/, ''), (t) => guideLink(t, names, path));
    files[`${GUIDE_PAGES[path]}.md`] = `_From [${path}](${REPO_URL}/blob/main/${path}). Edit it there._\n\n${body}`;
  }

  const use = templateUse(input.templates, input.presets);
  for (const d of input.defs) {
    const page = hb.get(pageIdForNode(d.id))!;
    const v = input.versions.get(d.id);
    const n = use.get(d.id) ?? 0;
    const limits = limitsOf(d);
    const out = [
      escapeHtml(page.summary),
      '',
      ...(d.hidden ? [`_${APP_PLACED.has(d.id) ? APP_PLACED_NOTE : RETIRED_NOTE}_`, ''] : []),
      '| | |',
      '| --- | --- |',
      `| Family | ${cell(family(d))} |`,
      `| Added in | ${versionText(v?.added, releases, true)} |`,
      `| Last updated | ${versionText(v?.updated, releases, true)} |`,
      `| Used in | ${n ? `${n} built-in ${n === 1 ? 'template or preset' : 'templates and presets'}` : 'No built-in template yet'} |`,
      '',
      `## ${LIMITS_HEADING}`,
      '',
      ...(limits.length ? limits.map((l) => `- ${escapeHtml(l)}`) : [`None recorded. Found one? [Report it](${ISSUES_URL}).`]),
      '',
      escapeHtml(sectionsOf({ ...page, sections: page.sections.filter((s) => s.heading !== LIMITS_HEADING) })),
    ];
    files[`${nodeNames.get(d.id)}.md`] = `${out.join('\n').trimEnd()}\n`;
  }

  for (const t of hb.wireTypes) {
    const page = hb.get(pageIdForWire(t))!;
    files[`${wireNames.get(t)}.md`] = escapeHtml(`${page.summary}\n\n${sectionsOf(page)}`);
  }
  const wires = hb.get('wires')!;
  files['Wire-types.md'] = escapeHtml(`${wires.summary}\n\n${sectionsOf(wires)}`);

  const families = hb.get('index')!.sections.filter((s) => s.items);
  files['Nodes.md'] = `${[
    '**Added** is the version a node first appeared in; **Updated** is the newest version that changed the node itself (changes that swept many nodes at once are not counted).',
    '',
    ...families.flatMap((s) => [
      '<details>',
      `<summary>${s.heading.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</summary>`,
      '',
      '| Node | What it does | Added | Updated |',
      '| --- | --- | --- | --- |',
      ...s.items!.map((it) => {
        const id = it.link!.slice('node/'.length);
        const v = input.versions.get(id);
        return `| [${cell(it.name)}](${linkTo(it.link!)}) | ${cell(it.text)} | ${versionText(v?.added, releases, false)} | ${versionText(v?.updated, releases, false)} |`;
      }),
      '',
      '</details>',
      '',
    ]),
  ].join('\n').trimEnd()}\n`;
  return { files, collisions };
}
