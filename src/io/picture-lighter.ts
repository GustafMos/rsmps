/**
 * What a headless picture can leave out when it would not fit in its time (src/io/picture-core.ts). PURE: a copy of the graph is changed for
 * the picture only. First the 3D Scene's Antialiasing and Reflections; then, for graphs whose material presets take too long to make,
 * a plain Material of each preset's own colour.
 */
import type { Registry } from '../engine/define';
import { groupData } from '../engine/group';
import { presetMark } from '../engine/presets';
import type { GraphDoc, NodeInstance } from '../engine/types';

/** Under this many nodes a graph is drawn as asked at once: trying it light first would only cost time. */
export const HEAVY_NODES = 40;

export interface Lighter {
  graph: GraphDoc;
  /** What was left out, in words. */
  left: string[];
  /** About how many times longer the 3D Scene takes as asked. */
  factor: number;
}

/** The 3D Scene without its costly extras, or null when a big enough graph has none to leave out. */
export function lighterScene(graph: GraphDoc): Lighter | null {
  if (graph.nodes.length < HEAVY_NODES) return null;
  let smooth = 1;
  let mirrors = 1;
  const nodes = graph.nodes.map((n) => {
    // a raytraced scene keeps its own time
    if (n.type !== 'scene-3d' || n.bypass || n.params.raytraced === true) return n;
    const params = { ...n.params };
    const aa = params.antialiasing ?? 'fast';
    if (aa !== 'fast') (smooth = Math.max(smooth, aa === 'best' ? 8 : 3)), (params.antialiasing = 'fast');
    if (params.reflections === 'floor') (mirrors = 1.3), (params.reflections = 'off');
    return { ...n, params };
  });
  const left = [...(smooth > 1 ? ['antialiasing is Fast'] : []), ...(mirrors > 1 ? ['no reflections'] : [])];
  return left.length ? { graph: { ...graph, nodes }, left, factor: smooth * mirrors } : null;
}

export const hasPresetLooks = (graph: GraphDoc): boolean => graph.nodes.some((n) => presetMark(n)?.kind === 'material');

/** One colour for a material preset: its "Color", else the middle of its palette, else its Material's base colour. */
function plainOf(node: NodeInstance): Record<string, unknown> {
  const data = groupData(node);
  const inner = data.nodes.find((n) => n.type === 'material');
  const shown = (test: (label: string, param: string) => boolean) => {
    const x = data.exposed.find((e) => test(e.label, e.param));
    return x && (node.params[x.id] ?? data.nodes.find((n) => n.id === x.node)?.params[x.param]);
  };
  const palette = shown((_, param) => param === 'palette') as number[][] | undefined;
  const mean = palette?.length ? [0, 1, 2].map((i) => palette.reduce((s, c) => s + c[i], 0) / palette.length).concat(1) : undefined;
  const color = shown((label) => label === 'Color') ?? mean ?? shown((_, param) => param === 'baseColor') ?? shown((label) => / color$/i.test(label)) ?? inner?.params.baseColor;
  const roughness = shown((_, param) => param === 'roughness') ?? inner?.params.roughness;
  return { model: inner?.params.model === 'metal' ? 'metal' : 'plastic', ...(color !== undefined ? { baseColor: color } : {}), ...(typeof roughness === 'number' ? { roughness } : {}) };
}

/** Every material preset as a plain Material of its colour. */
export function plainLooks(graph: GraphDoc, registry: Registry): GraphDoc {
  const def = registry.get('material')!;
  const usual = Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, (p as { default: unknown }).default]));
  const ids = new Set(graph.nodes.filter((n) => presetMark(n)?.kind === 'material').map((n) => n.id));
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (ids.has(n.id) ? { id: n.id, type: 'material', x: n.x, y: n.y, params: { ...usual, ...plainOf(n) } } : n)),
    edges: graph.edges.filter((e) => !ids.has(e.to.node)).map((e) => (ids.has(e.from.node) ? { ...e, from: { node: e.from.node, port: 'material' } } : e)),
  };
}
