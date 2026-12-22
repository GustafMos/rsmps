/**
 * Presets that are node setups. A preset is plain data (nodes and wires in the short spec form the MCP server reads), and placing it
 * makes an ordinary closed group with a few of the inner settings on its face; opening it shows the real nodes. Nothing here knows about
 * materials: `kind` says what a preset makes, and each kind registers its own list (material/index.ts). PURE, usable headless.
 *
 * How to add one: docs/ENGINE.md, "Presets".
 */
import type { Registry } from '../define';
import { defaultParams } from '../engine';
import { GROUP_OUT, GROUP_TYPE, editExposed, exposeParam, groupData } from '../group';
import type { Category, Edge, GraphDoc, NodeInstance, ParamDef, SocketType } from '../types';
import { MATERIAL_PRESETS } from './material';

export interface PresetNode {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  label?: string;
}

/** One inner setting shown on the placed node. */
export interface PresetShow {
  node: string;
  param: string;
  label: string;
  /** Narrower slider than the inner setting's own. */
  min?: number;
  max?: number;
  hint?: string;
  /** Behind "Advanced settings". */
  advanced?: boolean;
}

export interface NodePresetDef {
  /** Never changes. Unique within its kind. */
  id: string;
  /** What it makes: a key of PRESET_KINDS. */
  kind: string;
  title: string;
  keywords: string[];
  description: string;
  nodes: PresetNode[];
  /** "a.out -> b.in" */
  wires: string[];
  /** "node.output" that leaves the group. */
  output: string;
  show: PresetShow[];
  /** Thumbnail hint: how big the pictured object is, in scene units (small for fine grain). */
  thumb?: number;
  /** Thumbnail hint: a striped wall behind, so that a clear surface has something to bend. */
  backdrop?: boolean;
}

export interface PresetKind {
  /** The socket the output must have. */
  output: SocketType;
  /** Title of the add menu entry. */
  menu: string;
  category: Category;
  /** The node whose "Presets" button offers this kind, and the input that takes it. */
  nodeType: string;
}

export const PRESET_KINDS: Record<string, PresetKind> = {
  material: { output: 'material', menu: 'Material presets', category: 'generate', nodeType: 'material' },
};

const ALL: NodePresetDef[] = [...MATERIAL_PRESETS];

export const listPresets = (kind?: string): NodePresetDef[] => (kind ? ALL.filter((p) => p.kind === kind) : [...ALL]);

export const findPreset = (kind: string, id: string): NodePresetDef | undefined => ALL.find((p) => p.kind === kind && p.id === id);

const fold = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word typed must be in the title, the keywords or the description; title matches come first. */
export function searchPresets(query: string, kind?: string): NodePresetDef[] {
  const words = fold(query).split(' ').filter(Boolean);
  const list = listPresets(kind);
  if (!words.length) return list;
  return list
    .map((p) => {
      const title = fold(p.title);
      const rest = fold([p.id, ...p.keywords, p.description].join(' '));
      const score = words.reduce((s, w) => (s < 0 ? s : title.includes(w) ? s + (title.startsWith(w) ? 3 : 2) : rest.includes(w) ? s + 1 : -1), 0);
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title))
    .map((x) => x.p);
}

/** The preset a node was placed from, while it still carries the mark. */
export function presetMark(node: Pick<NodeInstance, 'type' | 'params'> | undefined | null): { kind: string; id: string } | null {
  if (!node || node.type !== GROUP_TYPE) return null;
  const m = node.params.preset as { kind?: unknown; id?: unknown } | undefined;
  return m && typeof m.kind === 'string' && typeof m.id === 'string' ? { kind: m.kind, id: m.id } : null;
}

/** The kind of preset a node offers ("Presets" on it): a placed preset, or the node the kind belongs to. */
export function presetKindOf(node: Pick<NodeInstance, 'type' | 'params'> | undefined | null): string | null {
  return presetMark(node)?.kind ?? Object.keys(PRESET_KINDS).find((k) => PRESET_KINDS[k].nodeType === node?.type) ?? null;
}

const COL = 260;
const ROW = 300;

export const splitRef = (ref: string): [string, string] => {
  const i = ref.indexOf('.');
  return [ref.slice(0, i), ref.slice(i + 1)];
};

/** Left to right: a node sits one column after the last node that feeds it; sources move up next to what they feed. */
function layout(nodes: PresetNode[], wires: [string, string][]): Map<string, { x: number; y: number }> {
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) for (const [a, b] of wires) depth.set(b, Math.max(depth.get(b)!, depth.get(a)! + 1));
  for (const n of nodes) {
    if (wires.some(([, b]) => b === n.id)) continue;
    const next = wires.filter(([a]) => a === n.id).map(([, b]) => depth.get(b)!);
    if (next.length) depth.set(n.id, Math.min(...next) - 1);
  }
  const used = new Map<number, number>();
  return new Map(
    nodes.map((n) => {
      const d = depth.get(n.id)!;
      const row = used.get(d) ?? 0;
      used.set(d, row + 1);
      return [n.id, { x: d * COL, y: row * ROW }];
    }),
  );
}

/** A preset as a normal closed group node (id and position are the caller's to set). Throws when the data names something missing. */
export function presetGroup(def: NodePresetDef, registry: Pick<Registry, 'get'>): NodeInstance {
  const wires = def.wires.map((w) => w.split('->').map((s) => s.trim()) as [string, string]);
  const at = layout(def.nodes, wires.map(([a, b]) => [splitRef(a)[0], splitRef(b)[0]]));
  const nodes: NodeInstance[] = def.nodes.map((n) => {
    const nodeDef = registry.get(n.type);
    if (!nodeDef) throw new Error(`Preset ${def.id}: unknown node type "${n.type}"`);
    return { id: n.id, type: n.type, ...at.get(n.id)!, params: { ...defaultParams(nodeDef), ...structuredClone(n.params ?? {}) }, ...(n.label ? { label: n.label } : {}) };
  });
  const edges: Edge[] = wires.map(([a, b], i) => {
    const [fn, fp] = splitRef(a);
    const [tn, tp] = splitRef(b);
    return { id: `p${i}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
  });
  const kind = PRESET_KINDS[def.kind];
  const [outNode, outPort] = splitRef(def.output);
  edges.push({ id: 'pout', from: { node: outNode, port: outPort }, to: { node: GROUP_OUT, port: 'out1' } });
  const right = Math.max(...nodes.map((n) => n.x)) + COL;
  const gid = 'preset';
  let graph = {
    nodes: [
      {
        id: gid,
        type: GROUP_TYPE,
        x: 0,
        y: 0,
        params: {
          kind: 'group',
          title: def.title,
          color: kind.category,
          icon: 'palette',
          description: def.description,
          guide: { does: def.description, steps: ['Wire its output into the Material input of a 3D Object.', 'Set the few settings here, or swap it with Presets.', 'Place on node graph opens the nodes it is made of.'] },
          nodes,
          edges,
          inputs: [],
          outputs: [{ id: 'out1', name: kind.menu === 'Material presets' ? 'Material' : 'Output', type: kind.output }],
          exposed: [],
          preset: { kind: def.kind, id: def.id },
          ui: { in: { x: 0, y: -140 }, out: { x: right, y: 0 } },
        },
      },
    ],
    edges: [],
  } as unknown as GraphDoc;
  for (const s of def.show) graph = exposeParam(graph, gid, s.node, s.param, registry, s.label);
  const exposed = groupData(graph.nodes[0]).exposed.map((x, i) => {
    const s = def.show[i];
    const d = { ...x.def } as ParamDef & { min?: number; max?: number; softMin?: number; softMax?: number; hint?: string; advanced?: boolean };
    delete d.advanced;
    // the preset's value is this setting's usual one: nothing reads as changed, and reset goes back to it
    (d as { default?: unknown }).default = structuredClone(graph.nodes[0].params[x.id]);
    if (s.min !== undefined) (d.min = s.min), delete d.softMin;
    if (s.max !== undefined) (d.max = s.max), delete d.softMax;
    if (s.hint) d.hint = s.hint;
    return { ...x, def: d as ParamDef };
  });
  graph = { ...graph, nodes: [{ ...graph.nodes[0], params: { ...graph.nodes[0].params, exposed } }] };
  const advanced = Object.fromEntries(exposed.filter((_, i) => def.show[i].advanced).map((x) => [x.id, true]));
  if (Object.keys(advanced).length) graph = editExposed(graph, gid, { advanced });
  return graph.nodes[0];
}

/** Exposed values of a placed preset given by label ("Color", "wear"), as the group's own params. */
export function presetValues(group: NodeInstance, values: Record<string, unknown>): { params: Record<string, unknown>; unknown: string[]; labels: string[] } {
  const exposed = groupData(group).exposed;
  const params: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    const x = exposed.find((e) => e.id === key) ?? exposed.find((e) => fold(e.label) === fold(key));
    if (x) params[x.id] = value;
    else unknown.push(key);
  }
  return { params, unknown, labels: exposed.map((x) => x.label) };
}
