/**
 * "Make depth maps" on a Media Switcher: the wiring half of the one-step action (the pictures are made by ui/lib/depth-maps.ts).
 * A second switcher ("Depth maps") holds one map per picture, in the same order and stepped by the same Index, and feeds the depth
 * input of every node that shows one of the first switcher's pictures:
 *
 *   Media Switcher  Picture ──► Depth Flight Picture         Depth maps  Picture ──► Depth Flight Depth map
 *                   Next    ──► Second picture                           Next    ──► Second depth
 *
 * Its hidden `mapsOf` setting says which source picture each map is of, so a later run makes only what is missing. Pure; one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect, connectError } from '../graph';
import { defOf } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { inlineProjects } from './project-list-inline';
import { LIST_PORT } from './project-list-port';

export const DEPTH_MAPS_TITLE = 'Depth maps';

/** Which depth input belongs to a picture input of a node. */
const DEPTH_OF: Record<string, string> = { image: 'depth', picture: 'depth', source: 'depth', input: 'depth', second: 'secondDepth' };
const DEPTH_PORTS = new Set(Object.values(DEPTH_OF));

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const listWired = (g: GraphDoc, id: string) => g.edges.some((e) => e.to.node === id && e.to.port === LIST_PORT);
const intoPort = (g: GraphDoc, id: string, port: string) => g.edges.find((e) => e.to.node === id && e.to.port === port);

/** The pictures a switcher really steps through: its own, or what the Project List wired into it gives. */
export function switcherPictures(g: GraphDoc, registry: Registry, id: string): string[] {
  const wired = listWired(g, id);
  const seen = wired ? inlineProjects(g, registry) : g;
  // a list that cannot be read from here (it comes from outside the group): nothing is known
  if (wired && listWired(seen, id)) return [];
  return strings(seen.nodes.find((n) => n.id === id)?.params.assets);
}

/** A switcher that holds depth maps itself: nothing to make for it. */
export function isDepthSwitcher(g: GraphDoc, node: NodeInstance): boolean {
  if (strings(node.params.mapsOf).length) return true;
  if (node.params.blank === 'depth' && !strings(node.params.assets).length && !listWired(g, node.id)) return true;
  const out = g.edges.filter((e) => e.from.node === node.id);
  return out.length > 0 && out.every((e) => DEPTH_PORTS.has(e.to.port));
}

/** Files the user put into the depth switcher (no `mapsOf`): they belong to the pictures in order, and are never thrown away. */
const ownMaps = (n: NodeInstance | undefined): string[] => (n && !strings(n.params.mapsOf).length ? strings(n.params.assets) : []);

interface Pair { node: string; depth: string; out: string }

/** Where the switcher's pictures go into a node that also has a depth input. */
function depthInputs(g: GraphDoc, registry: Registry, id: string): Pair[] {
  const pairs: Pair[] = [];
  for (const e of g.edges) {
    const depth = e.from.node === id ? DEPTH_OF[e.to.port] : undefined;
    if (!depth) continue;
    const def = defOf(registry, g.nodes.find((n) => n.id === e.to.node));
    const inputs = def?.inputs as Record<string, { type: string }> | undefined;
    if (inputs?.[e.to.port]?.type !== 'image' || inputs[depth]?.type !== 'image') continue;
    pairs.push({ node: e.to.node, depth, out: e.from.port });
  }
  return pairs;
}

/** The switcher that holds (or is meant to hold) the maps of this one. */
function depthSwitcher(g: GraphDoc, id: string, pairs: readonly Pair[], sources: readonly string[]): NodeInstance | undefined {
  const usable = (n: NodeInstance | undefined): n is NodeInstance => !!n && n.id !== id && n.type === 'media-pick' && !listWired(g, n.id);
  for (const p of pairs) {
    const from = intoPort(g, p.node, p.depth)?.from.node;
    const n = g.nodes.find((x) => x.id === from);
    if (usable(n)) return n;
  }
  // not wired (any more): the one that says it holds maps of these pictures
  const shared = (n: NodeInstance) => strings(n.params.mapsOf).filter((s) => sources.includes(s)).length;
  return g.nodes.filter((n) => usable(n) && shared(n) > 0).sort((a, b) => shared(b) - shared(a))[0];
}

export interface DepthMapsState {
  /** The pictures, in the switcher's order (one may come twice from a project list). */
  sources: string[];
  /** The maps that are there: source picture -> map. */
  have: Map<string, string>;
  /** Pictures without a map, each once. */
  missing: string[];
  target: NodeInstance | undefined;
  /** A node shows these pictures and has a depth input. */
  consumer: boolean;
  /** Nothing to make and nothing to rewire. */
  upToDate: boolean;
}

/** Null: not a switcher with pictures of its own. `exists`: is this file still in the project? */
export function depthMapsState(g: GraphDoc, registry: Registry, id: string, exists: (assetId: string) => boolean): DepthMapsState | null {
  const node = g.nodes.find((n) => n.id === id);
  if (node?.type !== 'media-pick' || isDepthSwitcher(g, node)) return null;
  const sources = switcherPictures(g, registry, id);
  if (!sources.length) return null;
  const pairs = depthInputs(g, registry, id);
  const target = depthSwitcher(g, id, pairs, sources);
  const have = new Map<string, string>();
  const maps = strings(target?.params.assets);
  (ownMaps(target).length ? sources : strings(target?.params.mapsOf)).forEach((s, i) => {
    if (!have.has(s) && maps[i] && exists(maps[i])) have.set(s, maps[i]);
  });
  const missing = [...new Set(sources.filter((s) => !have.has(s)))];
  const upToDate = !missing.length && !!target && depthMapsSetup(g, registry, id, have) === g;
  return { sources, have, missing, target, consumer: pairs.length > 0, upToDate };
}

/**
 * The maps put into the depth switcher (added if there is none) and wired. `maps` must have every source picture. Returns `g` itself
 * when nothing needs to change. No wire is ever removed; a depth input that is already wired stays as it is.
 */
export function depthMapsSetup(g: GraphDoc, registry: Registry, id: string, maps: ReadonlyMap<string, string>): GraphDoc {
  const node = g.nodes.find((n) => n.id === id);
  if (!node) return g;
  const sources = switcherPictures(g, registry, id);
  if (!sources.length || !sources.every((s) => maps.has(s))) return g;
  const pairs = depthInputs(g, registry, id);
  const assets = sources.map((s) => maps.get(s)!);
  let graph = g;
  let target = depthSwitcher(g, id, pairs, sources);
  const fresh = !target;
  if (!target) {
    const made = addNode(graph, registry, 'media-pick', { x: node.x, y: node.y + 420 }, { blank: 'depth' });
    target = { ...made.node, label: DEPTH_MAPS_TITLE, ...(node.frame ? { frame: node.frame } : {}) };
    graph = { ...made.graph, nodes: made.graph.nodes.map((n) => (n.id === made.node.id ? target! : n)) };
  }
  const to = target.id;
  const params: Record<string, unknown> = {};
  // the user's own maps, one for every picture: left alone
  const complete = ownMaps(target).length >= sources.length && sources.every((s) => ownMaps(target).includes(maps.get(s)!));
  if (!complete && !same(strings(target.params.assets), assets)) params.assets = assets;
  if (!complete && !same(strings(target.params.mapsOf), sources)) params.mapsOf = sources;
  // in step with the pictures: the same wires (Index and any other setting's), else the same Index value
  const wires: Edge[] = graph.edges.filter((e) => e.to.node === id && e.to.port !== LIST_PORT);
  for (const e of wires) if (!intoPort(graph, to, e.to.port)) graph = connect(graph, registry, e.from, { node: to, port: e.to.port });
  if (!intoPort(graph, to, 'index') && node.params.index !== undefined && target.params.index !== node.params.index) params.index = node.params.index;
  if (fresh && node.params.fullRes !== undefined) params.fullRes = node.params.fullRes;
  if (Object.keys(params).length) graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === to ? { ...n, params: { ...n.params, ...params } } : n)) };
  for (const p of pairs) {
    const from = { node: to, port: p.out };
    const at = { node: p.node, port: p.depth };
    if (!intoPort(graph, p.node, p.depth) && !connectError(graph, registry, from, at)) graph = connect(graph, registry, from, at);
  }
  return graph;
}
