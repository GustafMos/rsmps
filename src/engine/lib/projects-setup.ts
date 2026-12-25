/**
 * "Make a project list": the one-step setup of a Page whose projects are written in its Sections block. A Project List is added to
 * the left with those projects, filled with the pictures and subjects of the page world wired into Media 1, and wired into
 *
 *   Project List  Projects ──► the Page, that world, and the Page Input that feeds them
 *
 * The world's settings read back into the list (the reverse of the maps in project-list.ts), so the site and the picture stay as
 * they were. Pure function on one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect, upstream } from '../graph';
import { defaultParams } from '../engine';
import type { GraphDoc, NodeInstance } from '../types';
import { parseProjects, projectsOf, countsOf } from './flower-net/graph';
import { stillCounts, stillStart } from './gallery/layout';
import { inlineParts } from './part-inline';
import { PAGE_TYPE, STILLS_PORT, mediaPort, parseBlocks, type SectionItem } from './page-blocks';
import { MAX_PICTURES, writeDrafts, type ProjectDraft } from './project-list';
import { LIST_PORT, PROJECT_LIST_TYPE } from './project-list-port';
import { parsePoints, type Point } from './subject-points';

const sectionsOf = (node: NodeInstance): SectionItem[] => parseBlocks(node.params.blocks).flatMap((b) => (b.type === 'sections' ? b.items : []));
const listFree = (g: GraphDoc, id: string): boolean => !g.edges.some((e) => e.to.node === id && e.to.port === LIST_PORT);
const takesList = (registry: Registry, n: NodeInstance): boolean => !!registry.get(n.type)?.projects;

/** A Page with written projects and no Projects wire yet. */
export function canMakeProjectList(g: GraphDoc, node: NodeInstance | undefined, registry: Registry): boolean {
  return node?.type === PAGE_TYPE && listFree(g, node.id) && sectionsOf(node).length > 0 && !!registry.get(PROJECT_LIST_TYPE);
}

interface Own { pictures: string[]; at: (Point | null)[] }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** Which pictures (and subjects) each project of a world has now; index = project. */
function worldPictures(world: NodeInstance, p: Record<string, unknown>, projects: number): Own[] {
  const points = parsePoints(world.type === 'subject-point' ? p.points : p.focus);
  const own = (ids: readonly string[], from: number, n: number): Own => ({ pictures: ids.slice(from, from + n), at: ids.slice(from, from + n).map((_, k) => points[from + k] ?? null) });
  const inRows = (ids: readonly string[], counts: readonly number[]): Own[] => {
    let at = 0;
    return counts.map((n) => {
      const got = own(ids, at, n);
      at += n;
      return got;
    });
  };
  if (world.type === 'media-pick') {
    const ids = strings(p.assets);
    return ids.map((id) => ({ pictures: [id], at: [null] }));
  }
  const ids = strings(p.pictures);
  if (!ids.length) return [];
  if (world.type === 'disc-gallery') {
    const stills = strings(p.stills);
    const counts = stillCounts(ids.length, stills.length, String(p.stillCounts), Number(p.stillsPer) || 0);
    return ids.map((id, i) => {
      const from = stillStart(counts, i);
      const mine = stills.slice(from, from + counts[i]);
      return { pictures: [id, ...mine], at: [points[i] ?? null, ...mine.map((_, k) => points[ids.length + from + k] ?? null)] };
    });
  }
  if (world.type === 'flower-net') return inRows(ids, countsOf(String(p.perItem), projectsOf(String(p.projects), ids.length).length, ids.length));
  // endless-road, free-fall, tv-wall: "3 2 4", one number for all, or one each
  const given = String(p.counts).split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, Math.round(Number(v)) || 0));
  const each = given.length === 1 && given[0] > 0 ? given[0] : 1;
  return inRows(ids, given.length > 1 ? given : Array.from({ length: Math.max(projects, Math.ceil(ids.length / each)) }, () => each));
}

/** The list's drafts: the page's projects with the world's pictures, and Flower Net's tags. Pictures past the last project go to it. */
function draftsFor(items: readonly SectionItem[], world: NodeInstance | undefined, registry: Registry): ProjectDraft[] {
  const drafts: ProjectDraft[] = items.map((s) => ({ ...s, tags: '', pictures: [], subjects: [] }));
  if (!world) return drafts;
  const p = { ...defaultParams(registry.get(world.type)!), ...world.params };
  worldPictures(world, p, drafts.length).forEach((own, i) => {
    const d = drafts[Math.min(i, drafts.length - 1)];
    d.pictures = [...d.pictures, ...own.pictures].slice(0, MAX_PICTURES);
    d.subjects = [...d.subjects, ...own.at].slice(0, MAX_PICTURES);
  });
  if (world.type === 'flower-net') {
    const written = String(p.projects).split('\n').filter((l) => l.trim());
    parseProjects(String(p.projects)).forEach((q, i) => {
      const d = drafts[i];
      if (!d) return;
      d.tags = q.tags.join(', ');
      // a colour written in the net's line, where the page has none for this project
      if (!d.color && /\|[^|]*\|\s*#?[0-9a-f]{6}/i.test(written[i] ?? '')) d.color = q.color;
    });
  }
  return drafts;
}

/** The page's own long list of stills (one Media Switcher, cut up by Stills per project), when that is what its Stills wire brings. */
function pageStills(g: GraphDoc, page: NodeInstance, projects: number): { wire: string; node: NodeInstance; own: Own[] } | null {
  const wires = g.edges.filter((e) => e.to.node === page.id && e.to.port === STILLS_PORT);
  const node = wires.length === 1 ? g.nodes.find((n) => n.id === wires[0].from.node) : undefined;
  const counts = String(page.params.stillCounts ?? '').split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, Math.round(Number(v)) || 0));
  if (node?.type !== 'media-pick' || counts.length !== projects || !listFree(g, node.id)) return null;
  const ids = strings(node.params.assets);
  if (!ids.length || counts.reduce((a, b) => a + b, 0) !== ids.length || counts.some((n) => n > MAX_PICTURES)) return null;
  const focus = parsePoints(page.params.pictureFocus);
  const tiles = String(page.params.tileStills ?? '').split(/[\s,;]+/).filter(Boolean);
  let at = 0;
  const own = counts.map((n, i) => {
    const pictures = ids.slice(at, (at += n));
    const tile = Math.max(0, (Number(tiles[i]) || 1) - 1);
    return { pictures, at: pictures.map((_, k) => (k === tile ? (focus[i] ?? null) : null)) };
  });
  return { wire: wires[0].id, node, own };
}

export function makeProjectList(g: GraphDoc, registry: Registry, pageId: string): { graph: GraphDoc; nodeId: string } {
  const page = g.nodes.find((n) => n.id === pageId);
  if (!canMakeProjectList(g, page, registry)) throw new Error('Select a Page with projects whose Projects input is not wired yet.');
  const from = g.edges.find((e) => e.to.node === pageId && e.to.port === mediaPort(1));
  const feeding = g.nodes.find((n) => n.id === from?.from.node);
  const world = feeding && takesList(registry, feeding) && feeding.type !== 'page-input' && listFree(g, feeding.id) ? feeding : undefined;
  // Flower Net lines with their own thread or size say more than a list can: that net keeps its text, and the list its pictures
  const keeps = world?.type === 'flower-net' && String(world.params.projects ?? '').split('\n').some((l) => l.split('|').length > 3);
  const items = sectionsOf(page!);
  let drafts = draftsFor(items, world, registry);
  // (Tile stills may sit in a part of the page)
  const stills = pageStills(g, inlineParts(g, registry).nodes.find((n) => n.id === pageId)!, items.length);
  // a picture without the `projects` input (or without pictures): the list takes the page's stills
  if (stills && !drafts.some((d) => d.pictures.length)) drafts = drafts.map((d, i) => ({ ...d, pictures: stills.own[i].pictures, subjects: stills.own[i].at }));
  // the list brings the very same stills: their switcher has nothing left to do
  const same = !!stills && drafts.every((d, i) => d.pictures.join('\n') === stills.own[i].pictures.join('\n'));
  const left = Math.min(...g.nodes.map((n) => n.x));
  const made = addNode(g, registry, PROJECT_LIST_TYPE, { x: left - 340, y: page!.y }, writeDrafts(drafts) as unknown as Record<string, unknown>);
  let graph: GraphDoc = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === made.node.id ? { ...n, label: 'Your projects' } : n)) };
  if (same && stills) {
    const edges = graph.edges.filter((e) => e.id !== stills.wire);
    const idle = !edges.some((e) => e.from.node === stills.node.id);
    graph = { ...graph, edges: idle ? edges.filter((e) => e.to.node !== stills.node.id) : edges, nodes: idle ? graph.nodes.filter((n) => n.id !== stills.node.id) : graph.nodes };
  }
  // a Page Input with another number of sections (a wall that turns every row) keeps it
  const sections = (n: NodeInstance): number => Number(n.params.sections ?? registry.get(n.type)!.params.sections.default);
  const up = upstream(g, world?.id ?? pageId);
  const inputs = g.nodes.filter((n) => n.type === 'page-input' && up.has(n.id) && listFree(g, n.id) && sections(n) === items.length && !g.edges.some((e) => e.to.node === n.id && e.to.port === 'sections'));
  for (const to of [page!, ...(world && !keeps ? [world] : []), ...inputs]) graph = connect(graph, registry, { node: made.node.id, port: 'projects' }, { node: to.id, port: LIST_PORT });
  return { graph, nodeId: made.node.id };
}
