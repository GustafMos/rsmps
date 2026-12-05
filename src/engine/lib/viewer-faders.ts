/**
 * Faders on the viewer: a number setting can be shown as a slider along the bottom of the viewer, so it can be moved while live without
 * opening the inspector. A fader is only a shortcut to a setting that already exists: it changes no rendering and adds no connection.
 * The list lives in the project (`GraphDoc.faders`), so it is saved and undone with everything else.
 */
import type { Registry } from '../define';
import { addNode, connect, connectError, uid } from '../graph';
import { defOf } from '../group';
import type { GraphDoc, NodeInstance, ParamDef } from '../types';

export interface ViewerFader {
  id: string;
  /** Node id (in the level that is open). */
  node: string;
  /** Setting key. */
  param: string;
}

/** Validate a stored list (project files can hold anything): bad entries and repeats are dropped. */
export function parseFaders(raw: unknown): ViewerFader[] {
  if (!Array.isArray(raw)) return [];
  const out: ViewerFader[] = [];
  const seen = new Set<string>();
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const f = x as Partial<ViewerFader>;
    if (typeof f.id !== 'string' || typeof f.node !== 'string' || typeof f.param !== 'string') continue;
    if (seen.has(f.id) || out.some((o) => o.node === f.node && o.param === f.param)) continue;
    seen.add(f.id);
    out.push({ id: f.id, node: f.node, param: f.param });
  }
  return out;
}

function withFaders(g: GraphDoc, list: ViewerFader[]): GraphDoc {
  const doc: GraphDoc = { ...g };
  if (list.length) doc.faders = list;
  else delete doc.faders;
  return doc;
}

export function hasFader(g: GraphDoc, node: string, param: string): boolean {
  return !!g.faders?.some((f) => f.node === node && f.param === param);
}

/** Show a setting as a fader (nothing changes when it already is one). */
export function addFader(g: GraphDoc, node: string, param: string): GraphDoc {
  if (hasFader(g, node, param)) return g;
  return withFaders(g, [...(g.faders ?? []), { id: uid('f'), node, param }]);
}

export function removeFader(g: GraphDoc, id: string): GraphDoc {
  if (!g.faders?.some((f) => f.id === id)) return g;
  return withFaders(g, g.faders.filter((f) => f.id !== id));
}

export function removeFaderOf(g: GraphDoc, node: string, param: string): GraphDoc {
  if (!hasFader(g, node, param)) return g;
  return withFaders(g, g.faders!.filter((f) => !(f.node === node && f.param === param)));
}

/** Drop faders of nodes that are gone (anywhere in the project, groups included, by node id). */
export function pruneFaders(g: GraphDoc, exists: (nodeId: string) => boolean): GraphDoc {
  if (!g.faders?.length) return g;
  const keep = g.faders.filter((f) => exists(f.node));
  return keep.length === g.faders.length ? g : withFaders(g, keep);
}

/** A fader that can be drawn: its node is in `level`, and the setting is a number with a range. */
export interface FaderView {
  fader: ViewerFader;
  node: NodeInstance;
  def: Extract<ParamDef, { type: 'number' }>;
  label: string;
  value: number;
  wired: boolean;
}

export function faderViews(root: GraphDoc, level: GraphDoc, registry: Registry): FaderView[] {
  const out: FaderView[] = [];
  for (const f of root.faders ?? []) {
    const node = level.nodes.find((n) => n.id === f.node);
    const nd = node ? defOf(registry, node) : null;
    const def = nd ? ((nd.params as Record<string, ParamDef>)[f.param] as ParamDef | undefined) : undefined;
    if (!node || !nd || !def || def.type !== 'number' || def.min === undefined || def.max === undefined) continue;
    const raw = node.params[f.param];
    out.push({
      fader: f,
      node,
      def,
      label: `${node.label || nd.title} · ${def.label ?? f.param}`,
      value: typeof raw === 'number' ? raw : def.default,
      wired: level.edges.some((e) => e.to.node === node.id && e.to.port === f.param),
    });
  }
  return out;
}

/** The slider range of a number setting: its soft range when it has one (a huge hard range is no use on a slider). */
export function faderRange(def: { min?: number; max?: number; softMin?: number; softMax?: number }): [number, number] {
  const lo = def.softMin ?? def.min ?? 0;
  const hi = def.softMax ?? def.max ?? 1;
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

/**
 * "Fade between sources with a fader" on a Switch: adds a Morph / Transition (plain Crossfade, Progress 0 = the first source), wires the
 * Switch's first two pictures into A and B, moves every wire that left the Switch over to the Transition and shows Progress as a fader.
 * The Switch itself is left where it is, with its own wires, so nothing the user made is deleted (undo puts everything back).
 * Returns null when the Switch has fewer than two pictures wired in.
 */
export function fadeBetweenSources(g: GraphDoc, registry: Registry, switchId: string, root: GraphDoc = g): { level: GraphDoc; root: GraphDoc; node: string } | null {
  const sw = g.nodes.find((n) => n.id === switchId);
  if (!sw || sw.type !== 'switch' || !registry.get('transition')) return null;
  const sources = g.edges.filter((e) => e.to.node === switchId && e.to.port === 'images');
  if (sources.length < 2) return null;
  const { graph: g1, node } = addNode(g, registry, 'transition', { x: sw.x + 300, y: sw.y }, { mode: 'crossfade', progress: 0 });
  let next = g1;
  next = connect(next, registry, sources[0].from, { node: node.id, port: 'a' });
  next = connect(next, registry, sources[1].from, { node: node.id, port: 'b' });
  const moved = g.edges.filter((e) => e.from.node === switchId);
  next = { ...next, edges: next.edges.map((e) => (e.from.node === switchId ? { ...e, from: { node: node.id, port: 'image' } } : e)) };
  for (const e of moved) if (connectError({ ...next, edges: next.edges.filter((x) => x.id !== e.id) }, registry, { node: node.id, port: 'image' }, e.to)) return null;
  return { level: next, root: addFader(root, node.id, 'progress'), node: node.id };
}
