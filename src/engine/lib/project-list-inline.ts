/**
 * `inlineProjects`: the graph with every Project List wire replaced by its settings on the nodes it feeds. Everything that reads a
 * graph without running it (the site builder, the live export, the page previews) goes through here, so it sees the list the same
 * way the engine does. Pure; the same object comes back when there is no such wire; groups included.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { inlineGroups, isWired, sourceNode, type Level, type LevelResult } from './inline-levels';
import { MEDIA_SLOTS, PAGE_TYPE, STILLS_PORT, freshBlockId, parseBlocks, type PageBlock } from './page-blocks';
import { hasPictures, parseProjectList, sectionOf, type ProjectItem } from './project-list';
import { LIST_PORT, PROJECT_LIST_TYPE } from './project-list-port';
import { formatPoints } from './subject-points';

/** The Media Switcher a Page gets on its Stills input, for all the pictures of the list. */
export const stillsNodeId = (page: string): string => `${page}~stills`;

/** The Page with the list in its Sections block and, with pictures, a switcher on its Stills input. */
function pageWith(level: Level, page: NodeInstance, items: readonly ProjectItem[], fed: ReadonlySet<string>): { params: Record<string, unknown>; stills: { drop: Set<Edge>; node: NodeInstance; edge: Edge } | null } {
  const blocks = parseBlocks(page.params.blocks);
  const sections = items.map(sectionOf);
  const next: PageBlock[] = blocks.some((b) => b.type === 'sections')
    ? blocks.map((b) => (b.type === 'sections' ? { ...b, items: sections } : b))
    : [...blocks, { id: freshBlockId(blocks), type: 'sections', items: sections }];
  const params: Record<string, unknown> = { ...page.params, blocks: next };
  const wires = level.edges.filter((e) => e.to.node === page.id && e.to.port === STILLS_PORT);
  // stills that come from a switcher the same list feeds hold one picture per project only: the whole list replaces them
  if (!hasPictures(items) || !wires.every((e) => fed.has(e.from.node))) return { params, stills: null };
  params.stillCounts = items.map((p) => p.pictures.length).join(' ');
  const focus = items.map((p, i) => p.subjects[Math.max(0, (Number(String(page.params.tileStills ?? '').split(/[\s,;]+/).filter(Boolean)[i]) || 1) - 1)] ?? null);
  params.pictureFocus = focus.some(Boolean) ? formatPoints(focus) : '';
  const id = stillsNodeId(page.id);
  const node: NodeInstance = { id, type: 'media-pick', x: page.x - MEDIA_SLOTS * 30, y: page.y, params: { assets: items.flatMap((p) => p.pictures), index: 0, blank: 'pictures', fullRes: false } };
  return { params, stills: { drop: new Set(wires), node, edge: { id: `${id}:out`, from: { node: id, port: 'image' }, to: { node: page.id, port: STILLS_PORT } } } };
}

function inlineLevel(level: Level, registry: Registry | undefined, depth: number): LevelResult {
  // the inside of each group first
  let { nodes, edges, changed } = inlineGroups(level, depth, (inner, d) => inlineLevel(inner, registry, d));
  const used = new Set<string>();
  /** node id -> settings written here, so a group above drops its own stored values for them */
  const set = new Map<string, string[]>();

  // nodes that take settings from the list first: a Page asks which of its stills wires are fed by it
  const fed = new Set<string>();
  const wired = level.edges.filter((e) => e.to.port === LIST_PORT);
  const isPage = (e: Edge) => level.nodes.find((n) => n.id === e.to.node)?.type === PAGE_TYPE;
  for (const e of [...wired.filter((x) => !isPage(x)), ...wired.filter(isPage)]) {
    const node = nodes.find((n) => n.id === e.to.node);
    if (!node) continue;
    const def = registry && node.type !== PAGE_TYPE ? defOf(registry, node) : undefined;
    // without a registry only Pages are rewritten; the others still count as fed by the list
    if (node.type !== PAGE_TYPE && !registry) fed.add(node.id);
    if (node.type !== PAGE_TYPE && (def?.inputs as Record<string, { type: string }> | undefined)?.[LIST_PORT]?.type !== 'projects') continue;
    const list = sourceNode(level, e.from, (n) => n.type === PROJECT_LIST_TYPE)?.node;
    if (!list) continue;
    changed = true;
    used.add(e.from.node);
    edges = edges.filter((x) => x !== e);
    if (list.bypass) continue;
    const items = parseProjectList(list.params.items, list.params.pictures, list.params.subjects);
    let params: Record<string, unknown>;
    if (node.type === PAGE_TYPE) {
      const made = pageWith({ ...level, edges }, node, items, fed);
      params = made.params;
      if (made.stills) {
        edges = [...edges.filter((x) => !made.stills!.drop.has(x)), made.stills.edge];
        nodes = [...nodes, made.stills.node];
      }
    } else if (def?.projects) {
      fed.add(node.id);
      // a setting's own wire wins
      const own = new Set(edges.filter((x) => x.to.node === node.id && isWired(level, x)).map((x) => x.to.port));
      const given = Object.entries(def.projects(items)).filter(([k, v]) => v !== undefined && !own.has(k));
      params = { ...node.params, ...Object.fromEntries(given) };
      set.set(node.id, given.map(([k]) => k));
    } else continue;
    nodes = nodes.map((n) => (n.id === node.id ? { ...n, params } : n));
  }

  // lists that now feed nothing go; one with other uses stays
  const gone = new Set([...used].filter((id) => nodes.some((n) => n.id === id && n.type === PROJECT_LIST_TYPE) && !edges.some((e) => e.from.node === id)));
  if (gone.size) nodes = nodes.filter((n) => !gone.has(n.id));
  return { nodes, edges, changed, set };
}

/** Without a registry only the Pages get the list (all `buildSite` needs). */
export function inlineProjects(graph: GraphDoc, registry?: Registry): GraphDoc {
  const r = inlineLevel({ nodes: graph.nodes, edges: graph.edges }, registry, 0);
  if (!r.changed) return graph;
  // a list that was only used inside groups is left on its level without a wire: it goes too
  const unused = (n: NodeInstance) => n.type === PROJECT_LIST_TYPE && graph.edges.some((e) => e.from.node === n.id) && !r.edges.some((e) => e.from.node === n.id);
  return { ...graph, nodes: r.nodes.filter((n) => !unused(n)), edges: r.edges };
}
