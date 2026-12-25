/**
 * The media a graph may name on the server. In a project the id of a media file can be a file path (`rsmps render` reads it), and
 * a graph from an assistant or from somebody else must never make the server read one: every id that did not come through `media`,
 * `pictures` or a `.rsmps.zip` is taken out here, before a graph is drawn, exported or packed. Pure.
 */
import type { Registry } from '../engine/define';
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../engine/group';
import { readDrafts, writeDrafts } from '../engine/lib/project-list';
import { PROJECT_LIST_TYPE } from '../engine/lib/project-list-port';
import type { GraphDoc, NodeInstance } from '../engine/types';
import { exposedTarget } from '../io/share';

const DEPTH = 12;

/** The graph with every media id replaced by what `to` answers; null takes it out. A Project List keeps each project's own. */
export function keepMedia(graph: GraphDoc, registry: Pick<Registry, 'get'>, to: (id: string) => string | null): GraphDoc {
  const id = (v: unknown): string[] => {
    const n = typeof v === 'string' && v ? to(v) : null;
    return n === null ? [] : [n];
  };
  const value = (v: unknown, depth: number): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (depth > DEPTH) return null;
    if (Array.isArray(v)) return v.map((x) => value(x, depth + 1));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'asset' && typeof x === 'string' ? (id(x)[0] ?? '') : value(x, depth + 1)]));
  };
  const nodes = (list: readonly NodeInstance[], depth: number): NodeInstance[] =>
    list.map((n) => {
      const def = registry.get(n.type);
      const group = n.type === GROUP_TYPE;
      const params: Record<string, unknown> = {};
      let from = n.params ?? {};
      if (n.type === PROJECT_LIST_TYPE && Array.isArray(from.pictures) && from.pictures.some((x) => !id(x).length)) {
        const drafts = readDrafts(from.items, from.pictures, from.subjects).map((d) => {
          const keep = d.pictures.map((x) => id(x).length > 0);
          return { ...d, pictures: d.pictures.filter((_, k) => keep[k]), subjects: d.subjects.filter((_, k) => keep[k]) };
        });
        from = { ...from, ...writeDrafts(drafts) };
      }
      for (const [key, v] of Object.entries(from)) {
        const assets = key === 'assets' || (def?.params[key] as { type?: string } | undefined)?.type === 'assets' || (group && exposedTarget(n.params, key, registry)?.def.type === 'assets');
        if (group && key === 'nodes') {
          let inner: NodeInstance[] = [];
          try {
            if (depth < GROUP_MAX_DEPTH) inner = nodes(groupData(n).nodes, depth + 1);
          } catch {
            /* a damaged group has nothing to read */
          }
          params[key] = inner;
        } else if (assets) params[key] = Array.isArray(v) ? v.flatMap(id) : [];
        else params[key] = value(v, 0);
      }
      return { ...n, params };
    });
  const media = graph.media;
  return {
    ...graph,
    nodes: nodes(graph.nodes, 0),
    ...(media
      ? { media: { ...media, assign: Object.fromEntries(Object.entries(media.assign ?? {}).flatMap(([k, bin]) => id(k).map((x) => [x, bin]))), ...(Array.isArray(media.project) ? { project: media.project.flatMap(id) } : {}) } }
      : {}),
  };
}

/** Every media id the graph names. */
export function mediaIds(graph: GraphDoc, registry: Pick<Registry, 'get'>): Set<string> {
  const ids = new Set<string>();
  keepMedia(graph, registry, (x) => (ids.add(x), x));
  return ids;
}
