/**
 * Project List: the projects of a website, written once. The node keeps them as `items` (words, tags as text, how many pictures),
 * `pictures` (every picture, one project after the other) and `subjects` (where the main person is in each picture). Here: reading
 * those (project files are untrusted: capped like the Page's blocks), what each node wired to the list takes from it
 * (`NodeDef.projects`), and the edits of the list. Pure.
 */
import { MAX_SECTIONS, isColor, newSection, parseSections, safeHref, type SectionItem } from './page-blocks';
import { formatPoints, parsePoints, type Point } from './subject-points';

export const MAX_PICTURES = 48;
export const MAX_TAGS = 12;
export const MAX_TAG = 40;
const MAX_TAGS_TEXT = MAX_TAGS * (MAX_TAG + 2);

/** A project as the node keeps it: tags as typed, its own pictures and their subjects (one each, null = not set). */
export type ProjectDraft = SectionItem & { tags: string; pictures: string[]; subjects: (Point | null)[] };
/** A project on the wire. */
export type ProjectItem = SectionItem & { tags: string[]; pictures: string[]; subjects: (Point | null)[] };
/** The three settings of the node. */
export interface ProjectParams { items: unknown[]; pictures: string[]; subjects: string }

const demo = (title: string, line: string, tags: string): ProjectDraft => ({ ...newSection(1), title, line, text: 'A made-up project. Write what it is, what you did and who you did it with.', tags, pictures: [], subjects: [] });

/** What the node gives while nothing is written. */
export const demoProjects = (): ProjectDraft[] => [
  demo('Paper Lanterns', 'Music video, 2025', 'Video, Music'),
  demo('Slow Tide', 'Short film, 2024', 'Film, Edit'),
  demo('Night Market', 'Installation, 2023', 'Stage, Lights'),
  demo('Salt and Wire', 'Short film, 2023', 'Film, Colour'),
  demo('Glass Orchard', 'Music video, 2024', 'Video, Lights'),
];

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** The projects of a node's settings. Pictures past the last project's count belong to the last project. */
export function readDrafts(items: unknown, pictures: unknown, subjects: unknown): ProjectDraft[] {
  const raw = (Array.isArray(items) ? items.slice(0, MAX_SECTIONS * 2) : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object').slice(0, MAX_SECTIONS);
  const ids = strings(pictures);
  const points = parsePoints(subjects);
  const list: { words: ProjectDraft; count: number }[] = raw.length
    ? raw.map((r) => ({ words: { ...parseSections([r])[0], tags: typeof r.tags === 'string' ? r.tags.slice(0, MAX_TAGS_TEXT) : strings(r.tags).join(', ').slice(0, MAX_TAGS_TEXT), pictures: [], subjects: [] }, count: Math.max(0, Math.round(Number(r.count)) || 0) }))
    : demoProjects().map((words) => ({ words, count: 0 }));
  let at = 0;
  return list.map(({ words, count }, i) => {
    const n = Math.min(MAX_PICTURES, i === list.length - 1 ? ids.length - at : count, ids.length - at);
    const own = ids.slice(at, at + n);
    const where = own.map((_, k) => points[at + k] ?? null);
    at += own.length;
    return { ...words, pictures: own, subjects: where };
  });
}

export function writeDrafts(drafts: readonly ProjectDraft[]): ProjectParams {
  const all = drafts.flatMap((d) => d.pictures.map((_, k) => d.subjects[k] ?? null));
  return {
    items: drafts.map(({ pictures, subjects: _, ...words }) => ({ ...words, count: pictures.length })),
    pictures: drafts.flatMap((d) => d.pictures),
    subjects: all.some(Boolean) ? formatPoints(all) : '',
  };
}

export const tagsOf = (text: string): string[] => [...new Set(text.split(',').map((t) => t.trim().slice(0, MAX_TAG)).filter(Boolean))].slice(0, MAX_TAGS);

/** The list on the wire: parsed, capped, unsafe links and colours left out. */
export function parseProjectList(items: unknown, pictures: unknown, subjects: unknown): ProjectItem[] {
  return readDrafts(items, pictures, subjects).map((d) => ({
    ...d,
    links: d.links.filter((l) => safeHref(l.link) !== null),
    ...(d.videos ? { videos: d.videos.filter((v) => safeHref(v.link) !== null) } : {}),
    tags: tagsOf(d.tags),
  }));
}

/* ------------------------------ what each node takes ------------------------------ */

const one = (s: string): string => s.replace(/\s*[|\r\n]+\s*/g, ' ').trim();
const titleOf = (p: ProjectItem, i: number): string => one(p.title) || `Project ${i + 1}`;
/** A list without any picture leaves every picture setting alone. */
export const hasPictures = (items: readonly ProjectItem[]): boolean => items.some((p) => p.pictures.length > 0);
const all = (items: readonly ProjectItem[]) => items.flatMap((p) => p.pictures);
const counts = (items: readonly ProjectItem[]) => items.map((p) => p.pictures.length).join(' ');
const subjectText = (list: readonly (Point | null)[]): string => (list.some(Boolean) ? formatPoints(list) : '');
const allSubjects = (items: readonly ProjectItem[]) => items.flatMap((p) => p.pictures.map((_, k) => p.subjects[k] ?? null));

/** One picture for each project: its first; a project without any borrows the one before (else after), so the numbers stay in step. */
export function firstPictures(items: readonly ProjectItem[]): { id: string; at: Point | null }[] {
  const own = items.map((p) => (p.pictures.length ? { id: p.pictures[0], at: p.subjects[0] ?? null } : null));
  let last = own.find((x) => x !== null) ?? null;
  return own.map((x) => (last = x ?? last)!).filter(Boolean);
}

export function roadProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  // (a sign has room for the first line under the title)
  const names = items.map((p, i) => [titleOf(p, i), one(p.line.split('\n')[0])].filter(Boolean).join('|')).join('\n');
  return { names, ...(hasPictures(items) ? { pictures: all(items), counts: counts(items) } : {}) };
}

export function fallProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  return { names: items.map(titleOf).join('\n'), ...(hasPictures(items) ? { pictures: all(items), counts: counts(items) } : {}) };
}

export function tvProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  return { names: items.map(titleOf).join('\n'), ...(hasPictures(items) ? { pictures: all(items), counts: counts(items), focus: subjectText(allSubjects(items)) } : {}) };
}

export function galleryProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  if (!hasPictures(items)) return {};
  const first = firstPictures(items);
  return {
    pictures: first.map((f) => f.id),
    stills: items.flatMap((p) => p.pictures.slice(1)),
    stillCounts: items.map((p) => Math.max(0, p.pictures.length - 1)).join(' '),
    // the pictures' subjects first, then the stills'
    focus: subjectText([...first.map((f) => f.at), ...items.flatMap((p) => p.pictures.slice(1).map((_, k) => p.subjects[k + 1] ?? null))]),
  };
}

const colour6 = (c: string): string => (c.length === 4 ? `#${[...c.slice(1)].map((x) => x + x).join('')}` : c);

export function netProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  const text = items
    .map((p, i) => {
      const tags = p.tags.map((t) => one(t)).filter(Boolean).join(', ');
      const color = isColor(p.color) ? colour6(p.color) : '';
      return [titleOf(p, i), ...(tags || color ? [tags] : []), ...(color ? [color] : [])].join(' | ');
    })
    .join('\n');
  return { projects: text, ...(hasPictures(items) ? { pictures: all(items), perItem: counts(items), focus: subjectText(allSubjects(items)) } : {}) };
}

export function pickProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  return hasPictures(items) ? { assets: firstPictures(items).map((f) => f.id) } : {};
}

export function pointProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  return hasPictures(items) ? { points: formatPoints(firstPictures(items).map((f) => f.at)) } : {};
}

export function sectionProjects(items: readonly ProjectItem[]): Record<string, unknown> {
  return { sections: items.length };
}

/** A project as a Page's Sections block holds it. */
export function sectionOf(p: ProjectItem): SectionItem {
  const { tags: _t, pictures: _p, subjects: _s, ...words } = p;
  return words;
}

/* ------------------------------ edits of the list ------------------------------ */

export const patchProject = (list: readonly ProjectDraft[], i: number, p: Partial<ProjectDraft>): ProjectDraft[] => list.map((d, k) => (k === i ? { ...d, ...p } : d));

export const addProject = (list: readonly ProjectDraft[]): ProjectDraft[] => (list.length >= MAX_SECTIONS ? [...list] : [...list, { ...newSection(list.length + 1), tags: '', pictures: [], subjects: [] }]);

export function duplicateProject(list: readonly ProjectDraft[], i: number): ProjectDraft[] {
  const d = list[i];
  return !d || list.length >= MAX_SECTIONS ? [...list] : [...list.slice(0, i + 1), structuredClone(d), ...list.slice(i + 1)];
}

const moved = <T>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

export const moveProject = (list: readonly ProjectDraft[], i: number, by: number): ProjectDraft[] => moved(list, i, i + by);
/** The last project stays (an empty list would show the made-up ones again). */
export const removeProject = (list: readonly ProjectDraft[], i: number): ProjectDraft[] => (list.length > 1 ? list.filter((_, k) => k !== i) : [...list]);

export function addPictures(list: readonly ProjectDraft[], i: number, ids: readonly string[]): ProjectDraft[] {
  const d = list[i];
  if (!d) return [...list];
  const pictures = [...d.pictures, ...ids].slice(0, MAX_PICTURES);
  return patchProject(list, i, { pictures, subjects: pictures.map((_, k) => d.subjects[k] ?? null) });
}

export function removePicture(list: readonly ProjectDraft[], i: number, k: number): ProjectDraft[] {
  const d = list[i];
  return d ? patchProject(list, i, { pictures: d.pictures.filter((_, n) => n !== k), subjects: d.pictures.map((_, n) => d.subjects[n] ?? null).filter((_, n) => n !== k) }) : [...list];
}

export function movePicture(list: readonly ProjectDraft[], i: number, k: number, by: number): ProjectDraft[] {
  const d = list[i];
  return d ? patchProject(list, i, { pictures: moved(d.pictures, k, k + by), subjects: moved(d.pictures.map((_, n) => d.subjects[n] ?? null), k, k + by) }) : [...list];
}

/** Where the subject of picture `k` is; null = not set. */
export function setSubject(list: readonly ProjectDraft[], i: number, k: number, at: Point | null): ProjectDraft[] {
  const d = list[i];
  return d ? patchProject(list, i, { subjects: d.pictures.map((_, n) => (n === k ? at : (d.subjects[n] ?? null))) }) : [...list];
}
