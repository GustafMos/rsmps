/**
 * The `edit_projects` tool: one project of a website changed, added, removed or moved without sending the whole list. Pure
 * (files are resolved by the caller). Pictures and subject points are kept with their project (engine/lib/project-list.ts).
 */
import type { Registry } from '../engine/define';
import { MAX_SECTIONS, MAX_SECTION_LINKS, isColor, newSection, parseSections, safeHref } from '../engine/lib/page-blocks';
import { MAX_PICTURES, MAX_TAGS, readDrafts, setSubject, patchProject, tagsOf, writeDrafts, type ProjectDraft } from '../engine/lib/project-list';
import { PROJECT_LIST_TYPE } from '../engine/lib/project-list-port';
import { canMakeProjectList, makeProjectList } from '../engine/lib/projects-setup';
import type { Point } from '../engine/lib/subject-points';
import type { GraphDoc, NodeInstance } from '../engine/types';
import { closest } from './tools';

type Fields = Record<string, unknown>;
type Ref = string | number;

export interface ProjectEdits {
  list?: string;
  change?: Record<string, Fields>;
  add?: Fields[];
  remove?: Ref[];
  order?: Ref[];
}

export type ProjectsResult = { ok: true; graph: GraphDoc; changes: string[]; titles: string[] } | { ok: false; errors: string[] };

const FIELDS = ['title', 'line', 'text', 'links', 'video', 'tags', 'color', 'subject', 'pictures'];
const NO_LIST = 'There is no Project List in this graph, and no Page with projects written in its Sections block to make one from. For a website look use get_look (group "Web pages").';

const titleOf = (d: ProjectDraft, i: number) => d.title.trim() || `Project ${i + 1}`;
const isObj = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 1);
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The Project List to edit; one is made from a Page's Sections block when there is none. */
function findList(graph: GraphDoc, registry: Registry, ref: string | undefined): { graph: GraphDoc; node: NodeInstance; made?: string } | { error: string } {
  const lists = graph.nodes.filter((n) => n.type === PROJECT_LIST_TYPE);
  const is = (n: NodeInstance) => n.id === ref || n.label?.toLowerCase() === ref?.toLowerCase();
  const named = () => lists.map((n) => `"${n.id}" (first project "${titleOf(readDrafts(n.params.items, n.params.pictures, n.params.subjects)[0], 0)}")`).join(', ');
  if (lists.length) {
    if (ref !== undefined) {
      const node = lists.find(is);
      return node ? { graph, node } : { error: `There is no Project List "${ref}". Project Lists here: ${named()}.` };
    }
    return lists.length === 1 ? { graph, node: lists[0] } : { error: `There are ${lists.length} Project Lists: say which with "list". ${named()}.` };
  }
  let pages = graph.nodes.filter((n) => canMakeProjectList(graph, n, registry));
  if (ref !== undefined && pages.some(is)) pages = pages.filter(is);
  if (!pages.length) return { error: NO_LIST };
  if (pages.length > 1) return { error: `There are ${pages.length} Pages with projects: say which with "list": ${pages.map((n) => `"${n.id}"`).join(', ')}.` };
  const made = makeProjectList(graph, registry, pages[0].id);
  // a short id the assistant can use afterwards
  let id = 'projects';
  for (let i = 2; made.graph.nodes.some((n) => n.id === id); i++) id = `projects${i}`;
  const swap = (x: string) => (x === made.nodeId ? id : x);
  const next: GraphDoc = {
    ...made.graph,
    nodes: made.graph.nodes.map((n) => (n.id === made.nodeId ? { ...n, id } : n)),
    edges: made.graph.edges.map((e) => ({ ...e, from: { ...e.from, node: swap(e.from.node) }, to: { ...e.to, node: swap(e.to.node) } })),
  };
  return { graph: next, node: next.nodes.find((n) => n.id === id)!, made: `Made a Project List "${id}" from the projects in the Sections block of "${pages[0].id}" and wired it in.` };
}

/** The index of a project given by title or number from 1, or null with the reason in `errors`. */
function indexOf(list: readonly ProjectDraft[], ref: Ref, where: string, errors: string[]): number | null {
  const titles = list.map(titleOf);
  if (typeof ref === 'string') {
    const want = ref.trim().toLowerCase();
    const hits = titles.flatMap((t, i) => (t.toLowerCase() === want ? [i] : []));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      errors.push(`${where}: the title "${ref}" occurs ${hits.length} times (numbers ${hits.map((i) => i + 1).join(', ')}): use the number.`);
      return null;
    }
    if (!/^\s*\d+\s*$/.test(ref)) {
      const near = closest(ref, titles, 1)[0];
      errors.push(`${where}: there is no project "${ref}".${near ? ` The closest is "${near}".` : ''} Projects: ${titles.map((t, i) => `${i + 1}. ${t}`).join(', ')}.`);
      return null;
    }
  }
  const n = Number(ref);
  if (Number.isInteger(n) && n >= 1 && n <= list.length) return n - 1;
  errors.push(`${where}: there is no project ${ref}: the list has ${list.length}.`);
  return null;
}

interface Patch {
  words: Partial<ProjectDraft>;
  pictures?: string[];
  subject?: unknown;
  said: string[];
}

/** The fields of one project, checked. */
function readFields(raw: unknown, where: string, adding: boolean, files: ((paths: string[]) => string[]) | undefined, errors: string[]): Patch {
  const out: Patch = { words: {}, said: [] };
  if (!isObj(raw)) {
    errors.push(`${where}: give the fields as an object, such as {"title": "..."}.`);
    return out;
  }
  const bad = (why: string) => errors.push(`${where}: ${why}`);
  const links = (v: unknown): v is { label: string; link: string }[] => Array.isArray(v) && v.every((l) => isObj(l) && typeof l.label === 'string' && typeof l.link === 'string');
  for (const [key, v] of Object.entries(raw)) {
    if (adding && key === 'at') continue;
    if (!FIELDS.includes(key)) {
      bad(`unknown field "${key}". Fields: ${FIELDS.filter((f) => f !== 'pictures' || files).join(', ')}${adding ? ', at' : ''}.`);
      continue;
    }
    out.said.push(key);
    if (key === 'title' || key === 'line' || key === 'text' || key === 'video') {
      if (typeof v !== 'string') bad(`"${key}" is text.`);
      else if (parseSections([{ [key]: v }])[0][key] !== v) bad(`"${key}" is too long.`);
      else if (key === 'video' && v && safeHref(v) === null) bad(`"video" is not a web address or file name that can be used.`);
      else out.words[key] = v;
    } else if (key === 'links') {
      if (!links(v) || v.length > MAX_SECTION_LINKS) bad(`"links" is a list of at most ${MAX_SECTION_LINKS} {"label", "link"}.`);
      else if (v.some((l) => safeHref(l.link) === null)) bad(`the link "${v.find((l) => safeHref(l.link) === null)!.link}" cannot be used (https://, mailto: or a page of the site).`);
      else out.words.links = v.map(({ label, link }) => ({ label, link }));
    } else if (key === 'tags') {
      const tags = typeof v === 'string' ? v : Array.isArray(v) && v.every((t) => typeof t === 'string') ? v.join(', ') : null;
      if (tags === null) bad('"tags" is a list of words or a text like "Film, Edit".');
      else if (tagsOf(tags).join(', ').length < tags.split(',').map((t) => t.trim()).filter(Boolean).join(', ').length) bad(`"tags": at most ${MAX_TAGS} short, different ones.`);
      else out.words.tags = tags;
    } else if (key === 'color') {
      if (v !== null && v !== '' && !isColor(v)) bad('"color" is like "#e8a33d".');
      else out.words.color = v ? (v as string) : undefined;
    } else if (key === 'subject') {
      if (v !== null && !isPoint(v) && !(Array.isArray(v) && v.every((p) => p === null || isPoint(p)))) bad('"subject" is [x, y] from 0 to 1 (from the left, from the top), a list with one of those or null for each picture, or null.');
      else out.subject = v;
    } else if (!files) bad('"pictures": this server does not read files from your computer; the person adds pictures in the app.');
    else if (!Array.isArray(v) || !v.every((p) => typeof p === 'string')) bad('"pictures" is a list of file paths.');
    else {
      try {
        out.pictures = v.length ? files(v) : [];
        if (out.pictures.length > MAX_PICTURES) bad(`a project holds ${MAX_PICTURES} pictures at most.`);
      } catch (err) {
        bad(`"pictures": ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return out;
}

/** `list[i]` with the patch: new pictures first, then where the subject is in them. */
function patched(list: ProjectDraft[], i: number, p: Patch, where: string, errors: string[]): ProjectDraft[] {
  let next = patchProject(list, i, { ...p.words, ...(p.pictures ? { pictures: p.pictures, subjects: p.pictures.map(() => null) } : {}) });
  if (p.subject === undefined) return next;
  const n = next[i].pictures.length;
  const each = Array.isArray(p.subject) && !isPoint(p.subject) ? (p.subject as (Point | null)[]) : null;
  if (p.subject !== null && !n) errors.push(`${where}: "subject" points into pictures, and this project has none.`);
  else if (each && each.length > n) errors.push(`${where}: "subject" has ${each.length} entries for ${count(n, 'picture')}.`);
  else for (let k = 0; k < n; k++) next = setSubject(next, i, k, each ? (each[k] ?? null) : (p.subject as Point | null));
  return next;
}

export function editProjects(graph: GraphDoc, registry: Registry, edits: ProjectEdits, files?: (paths: string[]) => string[]): ProjectsResult {
  const found = findList(graph, registry, edits.list);
  if ('error' in found) return { ok: false, errors: [found.error] };
  const { node } = found;
  const before = readDrafts(node.params.items, node.params.pictures, node.params.subjects);
  const errors: string[] = [];
  const changes: string[] = found.made ? [found.made] : [];

  // "change" and "remove" name the projects as they were before this call
  let list = [...before];
  const changed = new Set<number>();
  for (const [ref, raw] of Object.entries(edits.change ?? {})) {
    const where = `change "${ref}"`;
    const i = indexOf(before, ref, where, errors);
    const p = readFields(raw, where, false, files, errors);
    if (i === null) continue;
    if (changed.has(i)) errors.push(`${where}: project ${i + 1} is changed twice.`);
    changed.add(i);
    list = patched(list, i, p, where, errors);
    changes.push(`changed ${i + 1} "${titleOf(before[i], i)}": ${p.said.map((k) => (k === 'title' ? `title is now "${titleOf(list[i], i)}"` : k === 'pictures' ? count(list[i].pictures.length, 'picture') : k)).join(', ') || 'nothing'}`);
  }
  const gone = new Set<number>();
  for (const ref of edits.remove ?? []) {
    const i = indexOf(before, ref, 'remove', errors);
    if (i === null) continue;
    if (changed.has(i)) errors.push(`remove: project ${i + 1} is also in "change".`);
    if (!gone.has(i)) changes.push(`removed "${titleOf(before[i], i)}"`);
    gone.add(i);
  }
  list = list.filter((_, i) => !gone.has(i));
  (edits.add ?? []).forEach((raw, k) => {
    const where = `add #${k + 1}`;
    const p = readFields(raw, where, true, files, errors);
    const at = isObj(raw) && raw.at !== undefined ? Number(raw.at) : list.length + 1;
    if (!Number.isInteger(at) || at < 1 || at > list.length + 1) {
      errors.push(`${where}: "at" is a number from 1 to ${list.length + 1}.`);
      return;
    }
    list = [...list.slice(0, at - 1), { ...newSection(list.length + 1), tags: '', pictures: [], subjects: [] }, ...list.slice(at - 1)];
    list = patched(list, at - 1, p, where, errors);
    changes.push(`added "${titleOf(list[at - 1], at - 1)}" as number ${at}${list[at - 1].pictures.length ? ` with ${count(list[at - 1].pictures.length, 'picture')}` : ''}`);
  });
  if (edits.order?.length) {
    const first: number[] = [];
    for (const ref of edits.order) {
      const i = indexOf(list, ref, 'order', errors);
      if (i === null) continue;
      if (first.includes(i)) errors.push(`order: "${ref}" is named twice.`);
      else first.push(i);
    }
    list = [...first.map((i) => list[i]), ...list.filter((_, i) => !first.includes(i))];
    changes.push('new order');
  }
  if (!list.length) errors.push('At least one project has to stay.');
  if (list.length > MAX_SECTIONS) errors.push(`A list holds ${MAX_SECTIONS} projects at most.`);
  if (errors.length) return { ok: false, errors };

  const touched = changed.size || gone.size || edits.add?.length || edits.order?.length;
  const next = touched ? { ...found.graph, nodes: found.graph.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, ...writeDrafts(list) } } : n)) } : found.graph;
  const titles = list.map((d, i) => `${i + 1}. ${titleOf(d, i)}${d.pictures.length ? ` (${count(d.pictures.length, 'picture')})` : ''}`);
  return { ok: true, graph: next, changes, titles };
}
