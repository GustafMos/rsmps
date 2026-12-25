/**
 * The tools of the RSMPS MCP server, as PURE functions (no SDK, no files, no network), so they can be tested directly.
 * src/mcp/server.ts wires them to the Model Context Protocol.
 *
 * An AI assistant describes a graph in a small "spec" (nodes with short readable ids, wires as "a.image -> b.image"). `compile`
 * checks everything and collects ALL the problems at once; when there are none it lays the nodes out left to right and returns a link
 * (the same `#g=` link the app's "Share this look" makes) that opens the wired-up graph in the web app.
 *
 * Rule "Wires are the only connections": the tools only create real, visible wires between the nodes named in the spec. Nothing is
 * wired implicitly and nothing is global.
 */
import { nearest } from './scene-request';
import { PAGE_TYPE, parseBlocks } from '../engine/lib/page-blocks';
import { withCurrentEdition } from '../io/project-upgrade';
import type { Registry } from '../engine/define';
import { paramSocketPorts } from '../engine/define';
import { defaultParams } from '../engine/engine';
import { connectError, createGraph } from '../engine/graph';
import { partsOf } from '../engine/lib/part';
import { GROUP_TYPE, groupData, groupDefOf } from '../engine/group';
import { findPreset, listPresets, PRESET_KINDS, presetGroup, presetMark, presetValues, searchPresets, type NodePresetDef } from '../engine/presets';
import { DEFAULT_PROJECT, type AnyNodeDef, type AssetsParam, type Edge, type InputDef, type OutputDef, type GraphDoc, type NodeInstance, type ParamDef, type ProjectSettings, type SocketType } from '../engine/types';
import { decodeShareLink, SHARE_LIMITS, encodeShareLink, parseShareText, parseShared, readShareHash, shareFileText, ShareError, type ShareKind } from '../io/share';
import { NEEDS_TEXT, TEMPLATES, availableTemplates, templateGraph, type Template } from '../io/templates';

export const DEFAULT_APP_URL = 'https://gustafmos.github.io/rsmps/';
export const MAX_SPEC_NODES = 200;
/** make_scene's own graphs may be bigger: they are changed by sending the request again, not node by node. */
export const MAX_SCENE_NODES = 600;

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Types                                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface SpecNode {
  id: string;
  type: string;
  params?: Record<string, unknown>;
  label?: string;
}
export interface SpecProject {
  width?: number;
  height?: number;
  fps?: number;
  duration?: number;
  loop?: boolean;
  /** 'absolute' = lengths in real pixels (pixel-art work); 'relative' (default) = lengths scale with the picture size. */
  lengthMode?: 'relative' | 'absolute';
  /** How many times the clip plays (1 to 100). */
  loops?: number;
}
/** The compact graph format the AI reads and writes. */
export interface Spec {
  name?: string;
  /** 'game': opens with a Play button. */
  kind?: ShareKind;
  project?: SpecProject;
  nodes: SpecNode[];
  wires: string[];
}

export interface ToolCtx {
  registry: Registry;
  appUrl: string;
}

export interface MediaSlot {
  node: string;
  label: string;
  kind: string;
  what: string;
}

export interface BuildFailure {
  ok: false;
  errors: string[];
  warnings: string[];
}
export interface BuildSuccess {
  ok: true;
  name: string;
  link: string;
  /** Characters in the link's data part. */
  link_chars: number;
  nodes: { id: string; type: string; summary: string }[];
  media_to_drop: MediaSlot[];
  warnings: string[];
  spec: Spec;
  /** The finished graph (for saving a file). Not shown to the AI. */
  graph: GraphDoc;
}
export type BuildResult = BuildFailure | BuildSuccess;

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Small helpers                                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------------------------ */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const SPEC_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const fmt = (v: unknown): string => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** The few candidates that look most like `name` (substring or small edit distance). */
export function closest(name: string, candidates: string[], limit = 3): string[] {
  const n = norm(name);
  if (!n) return [];
  const scored: { c: string; s: number }[] = [];
  for (const c of candidates) {
    const cn = norm(c);
    if (!cn) continue;
    let s = editDistance(n, cn) / Math.max(n.length, cn.length);
    if (cn.includes(n) || n.includes(cn)) s = Math.min(s, 0.3);
    scored.push({ c, s });
  }
  return scored.filter((x) => x.s <= 0.45).sort((a, b) => a.s - b.s).slice(0, limit).map((x) => x.c);
}

const didYouMean = (name: string, candidates: string[]): string => {
  const c = closest(name, candidates);
  return c.length ? ` Did you mean ${c.map((x) => `"${x}"`).join(' or ')}?` : '';
};

/** "vhs_look" -> "Vhs look", "blur2" -> "Blur 2". */
export function humanize(id: string): string {
  const s = id.replace(/[_-]+/g, ' ').replace(/([A-Za-z])(\d+)$/, '$1 $2').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : id;
}

/** The label a node gets when the spec gives none: readable, but never a bare short id like "out" or a copy of the node's own name. */
function autoLabel(id: string, def: AnyNodeDef): string | undefined {
  if (def.id === 'media-in') return 'Drop your media here';
  const n = norm(id);
  if (n.length <= 3 || n === norm(def.id) || n === norm(def.title)) return undefined;
  return humanize(id);
}

const allDefs = (registry: Registry): AnyNodeDef[] => registry.list();

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* find_nodes / describe_node                                                                                                     */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** One line in plain words for each kind of wire. A full Record: adding a wire type without words fails typecheck. */
export const SOCKET_WORDS: Record<SocketType, string> = {
  image: 'a picture (one frame of a picture or video)',
  mask: 'a black and white picture that says where an effect applies (white = yes)',
  palette: 'a list of colors',
  number: 'a single number',
  color: 'one color',
  vector: 'three numbers (x, y, z), such as a position or a direction in 3D',
  motion: 'where a 3D object is and how it is turned (position, rotation, size)',
  regions: 'areas found in the picture (such as faces or objects), each with a box',
  camera: 'a 3D camera: the point of view, field of view and what it carries with it',
  material: 'what the surface of a 3D object looks like (color, shine, texture)',
  sdf: 'a solid 3D shape made from math (it can be combined and carved)',
  water: 'a water surface: its level, waves and tint',
  blast: 'an explosion: where and when it goes off, how big and how hard it pushes',
  surface: 'which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches',
  page: 'a web page, from a Page node (wire it into another Page to make it a sub page)',
  room: 'one room as settings, from a Room Set (wire it into Nested Rooms)',
  projects: 'the projects of a website (titles, words, tags, pictures), from a Project List, on one wire',
  part: 'some settings of one node type, from one of its part nodes, into that node\'s "parts" input',
  visitor: 'everything the visitor of a web page does, from Page Input (scroll, pointer, taps, open projects), on one wire',
  plane: 'where a flat surface (a screen, a wall) is in a video frame, from Planar Track',
  audio: 'sound',
  midi: 'musical notes (MIDI)',
  body: 'body poses found in the picture (where the head, arms and legs are)',
  face: 'faces found in the picture, with their expressions',
  model: 'a real 3D model made of meshes',
  terrain: 'a landscape height map',
  track: 'a closed race road (its center line and width)',
  ragdoll: 'when a 3D character goes limp and how hard it is knocked',
  path: 'a curve or route through space (drawn on the picture or a 3D path) that things can follow',
  blocks: 'a 2D block world you can dig and build in',
  crowd: 'a crowd of moving things, such as enemies (their places and health)',
  sky: 'a sky and its light',
  animal: 'animal poses found in the picture (where the head, legs and tail are), for a 3D Animal to copy',
  curve: 'a curve (the shape a Curves setting uses); Curve Keyframes makes one that changes over the loop',
  letters: 'effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another',
  points: 'a list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points',
};

const stem = (w: string): string => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

export interface FoundNode {
  type: string;
  title: string;
  category: string;
  description: string;
}

export function findNodes(ctx: ToolCtx, args: { query: string; category?: string; limit?: number }): { results: FoundNode[]; note?: string; wire_types?: string[] } | { error: string } {
  const words = args.query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
  const defs = allDefs(ctx.registry).filter((d) => !d.hidden);
  const cats = [...new Set(defs.map((d) => d.category))].sort();
  let pool = defs;
  if (args.category) {
    const c = args.category.toLowerCase();
    if (!cats.includes(c as never)) return { error: `Unknown category "${args.category}". Categories: ${cats.join(', ')}.` };
    pool = defs.filter((d) => d.category === c);
  }
  if (!words.length) {
    const wire_types = Object.entries(SOCKET_WORDS).map(([t, w]) => `${t}: ${w}`);
    return { results: pool.slice(0, args.limit ?? 15).map(brief), note: `Give a few words to search for. Categories: ${cats.join(', ')}. Wires only join the same type (an output of type X goes into an input of type X).`, wire_types };
  }
  const scored = pool.map((d) => {
    const id = d.id.toLowerCase();
    const title = d.title.toLowerCase();
    const desc = d.description.toLowerCase();
    const kw = (d.keywords ?? []).join(' ').toLowerCase();
    const guide = d.guide ? [d.guide.does, ...d.guide.steps].join(' ').toLowerCase() : '';
    let s = 0;
    for (const w of words) {
      let ws = 0;
      if (id === w || title === w) ws = 100;
      else if (id.startsWith(w) || title.startsWith(w)) ws = 60;
      else if (id.includes(w) || title.includes(w)) ws = 45;
      if (kw.split(/[^a-z0-9]+/).map(stem).includes(w)) ws = Math.max(ws, 40);
      else if (kw.includes(w)) ws = Math.max(ws, 25);
      if (desc.includes(w)) ws = Math.max(ws, 20);
      if (guide.includes(w)) ws = Math.max(ws, 8);
      s += ws;
    }
    return { d, s };
  });
  const hits = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.d.id.localeCompare(b.d.id));
  const top = hits.slice(0, args.limit ?? 15).map((x) => brief(x.d));
  if (!top.length) return { results: [], note: `Nothing matches "${args.query}". Try other words (what the effect looks like, or what it is called in a video editor).` };
  return { results: top };
}

const brief = (d: AnyNodeDef): FoundNode => ({ type: d.id, title: d.title, category: d.category, description: clip(d.description, 160) });

const CURVE_FORMAT = '{"keys": [{"t": 0, "v": 0, "interp": "smooth"}, {"t": 1, "v": 1, "interp": "linear"}]}: t is the position in the loop (0..1), v the value, interp is linear, hold, smooth or bezier (bezier may add "in" and "out" handles as [dt, dv]). At least one key.';

function describeParam(key: string, p: ParamDef, socket: string | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { type: p.type };
  if (p.label) out.label = p.label;
  if (p.advanced) out.advanced = true;
  if (p.group) out.group = p.group;
  switch (p.type) {
    case 'number':
      out.default = p.default;
      if (p.min !== undefined) out.min = p.min;
      if (p.max !== undefined) out.max = p.max;
      if (p.integer) out.integer = true;
      if (p.unit) out.unit = p.unit;
      break;
    case 'vec2':
      out.default = p.default;
      if (p.min !== undefined) out.min = p.min;
      if (p.max !== undefined) out.max = p.max;
      if (p.unit) out.unit = p.unit;
      break;
    case 'bool':
    case 'string':
    case 'device':
      out.default = p.default;
      break;
    case 'enum':
      out.default = p.default;
      out.options = p.options.map((o) => (o.label && o.label !== o.value ? `${o.value} (${o.label})` : o.value));
      break;
    case 'color':
      out.default = p.default;
      out.format = '[r, g, b, a] each 0..1, or a "#rrggbb" string';
      break;
    case 'palette':
      out.default = p.default;
      out.format = 'list of [r, g, b] (0..1) or "#rrggbb" strings';
      break;
    case 'assets':
      out.note = 'The person drops media in the app; this cannot be set here.';
      return out;
    case 'curve':
      out.format = CURVE_FORMAT;
      if (p.min !== undefined) out.min = p.min;
      if (p.max !== undefined) out.max = p.max;
      break;
    case 'json':
      break;
    default: {
      const _never: never = p;
      void _never;
    }
  }
  if (p.hint) out.hint = clip(p.hint, 140);
  if (socket) out.can_be_wired = `${socket} (use "${key}" as the port name)`;
  return out;
}

/** The `blocks` setting of a Page node in words: a "json" setting says nothing by itself. */
const BLOCKS_FORMAT = [
  '"blocks" is a list, top to bottom. Each has an "id" and a "type":',
  '{"id":"b1","type":"heading","text":"Name"}, {"id":"b2","type":"text","text":"..."},',
  '{"id":"b3","type":"media","slot":1} (shows what is wired into media1; on a live page this is the moving picture),',
  '{"id":"b4","type":"button","label":"E-mail","link":"mailto:a@example.com"} (http, https, mailto or "#about"), {"id":"b5","type":"music"},',
  '{"id":"b6","type":"sections","items":[{"title":"","line":"Artist, 2025","text":"","links":[{"label":"","link":""}],"video":"YouTube or video file address","still":0}]}',
  '(one item for each project, in the order of the pictures; set Page Input "sections" to their number).',
  'An About page is a second Page node with params {"title":"About","subLook":"about"}, its "page" output wired into the first one\'s pages1.',
].join(' ');

/** The `items` setting of a Project List in words. */
const ITEMS_FORMAT = [
  '"items" is a list, one per project, in order: {"title":"","line":"Artist, 2025","text":"","links":[{"label":"","link":"https://..."}],"video":"YouTube or video file address","tags":"Film, Edit","color":"#aede3c","count":0}.',
  'Without items the node gives five made-up projects. "count" is how many of its pictures the project has; the person adds pictures in the app.',
  'Wire its "projects" output into the "list" input of Page Input, the page world and the Page: the number of sections, names, words and pictures then come from here.',
].join(' ');

export function describeNode(ctx: ToolCtx, args: { type: string }): Record<string, unknown> | { error: string } {
  const def = ctx.registry.get(args.type);
  if (!def) return { error: `There is no node type "${args.type}".${didYouMean(args.type, allDefs(ctx.registry).flatMap((d) => [d.id, d.title]).filter(Boolean))} Use find_nodes to search.` };
  const sockets = new Map(paramSocketPorts(def).map((s) => [s.port, s.type as string]));
  const params: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(def.params as Record<string, ParamDef>)) params[k] = describeParam(k, p, sockets.get(k));
  const out: Record<string, unknown> = {
    type: def.id,
    title: def.title,
    category: def.category,
    description: def.description,
    inputs: Object.fromEntries(
      Object.entries(def.inputs as Record<string, InputDef>).map(([k, v]) => [k, { type: v.type, means: SOCKET_WORDS[v.type], ...(v.required ? { required: true } : {}), ...(v.multi ? { several_wires: true } : {}), ...(v.label && v.label !== k ? { label: v.label } : {}) }]),
    ),
    outputs: Object.fromEntries(Object.entries(def.outputs as Record<string, OutputDef>).map(([k, v]) => [k, { type: v.type, means: SOCKET_WORDS[v.type], ...(v.label && v.label !== k ? { label: v.label } : {}) }])),
    params,
  };
  if (Object.values(def.params as Record<string, ParamDef>).some((p) => p.advanced)) {
    out.note = 'Settings marked advanced are hidden in the app until the node\'s Advanced settings box is ticked; the server ticks it for you when you set one.';
  }
  if (def.partOf) out.goes_into = `"${def.partOf}": wire "part" into its "parts" input. While wired, these settings replace that node's own.`;
  const parts = partsOf(ctx.registry, def.id);
  if (parts.length) out.parts = parts.map((p) => ({ type: p.id, title: p.title, settings: Object.keys(p.params) }));
  if (def.id === PAGE_TYPE) out.blocks_format = BLOCKS_FORMAT;
  if (def.id === 'project-list') out.items_format = ITEMS_FORMAT;
  if (def.guide) {
    out.how_to_use = {
      does: def.guide.does,
      steps: def.guide.steps,
      ...(def.guide.needs?.length ? { must_wire: def.guide.needs.map((n) => `${n.input}: ${n.hint}`) } : {}),
      ...(def.guide.seeAlso?.length ? { see_also: def.guide.seeAlso } : {}),
    };
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Looks (templates)                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** Looks this server can work with: those whose nodes all exist, and that hold no group node (groups cannot be written in a spec). */
const usableLooks = (registry: Registry): Template[] => availableTemplates(registry).filter((t) => !t.graph.nodes.some((n) => n.type === GROUP_TYPE));

export function listLooks(ctx: ToolCtx): {
  looks: { id: string; title: string; group: string; needs: string; description: string; kind?: 'game' }[];
  not_available_here: { id: string; title: string; why: string }[];
} {
  const usable = usableLooks(ctx.registry);
  const ok = new Set(usable.map((t) => t.id));
  const have = new Set(availableTemplates(ctx.registry).map((t) => t.id));
  return {
    looks: usable.map((t) => ({
      id: t.id,
      title: t.title,
      group: t.group,
      needs: t.needs ? NEEDS_TEXT[t.needs] : 'Needs no media',
      description: t.description,
      ...(t.kind === 'game' ? { kind: 'game' as const } : {}),
    })),
    not_available_here: TEMPLATES.filter((t) => !ok.has(t.id)).map((t) => ({
      id: t.id,
      title: t.title,
      why: have.has(t.id) ? 'It uses a group node, which cannot be written here. Open it from the app\'s Templates instead.' : 'It needs effects this app does not have.',
    })),
  };
}

export function getLook(ctx: ToolCtx, args: { id: string }): { id: string; title: string; description: string; needs: string; spec: Spec } | { error: string } {
  const list = usableLooks(ctx.registry);
  const t: Template | undefined = list.find((x) => x.id === args.id) ?? list.find((x) => norm(x.title) === norm(args.id));
  if (!t) return { error: `There is no look "${args.id}".${didYouMean(args.id, list.flatMap((x) => [x.id, x.title]))} Use list_looks to see them all.` };
  return { id: t.id, title: t.title, description: t.description, needs: t.needs ? NEEDS_TEXT[t.needs] : 'Needs no media', spec: graphToSpec(templateGraph(t), ctx.registry, t.kind === 'game' ? 'game' : undefined) };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Graph <-> spec                                                                                                                 */
/* ------------------------------------------------------------------------------------------------------------------------------ */

const jsonEq = (a: unknown, b: unknown): boolean => fmt(a) === fmt(b);

/** The compact spec of a graph: non-default settings only, readable ids, labels only when they say something. */
export function graphToSpec(graph: GraphDoc, registry: Registry, kind?: ShareKind): Spec {
  const used = new Set<string>();
  const ids = new Map<string, string>();
  const readable = (n: NodeInstance): { id: string; renamed: boolean } => {
    const clean = /^[A-Za-z0-9_-]{1,40}$/.test(n.id) && !/^n_[a-z0-9]{6,}$/.test(n.id);
    if (clean && !used.has(n.id)) return { id: n.id, renamed: false };
    const base = (n.label ? n.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) : '') || n.type.replace(/[^A-Za-z0-9]+/g, '_');
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}${i}`;
    return { id, renamed: true };
  };
  for (const n of graph.nodes) {
    const r = readable(n);
    used.add(r.id);
    ids.set(n.id, r.id);
  }
  const nodes: SpecNode[] = graph.nodes.map((n) => {
    const mark = presetMark(n);
    const preset = mark && findPreset(mark.kind, mark.id);
    if (preset) return presetSpec(n, ids.get(n.id)!, preset, registry);
    const def = registry.get(n.type);
    const id = ids.get(n.id)!;
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.params ?? {})) {
      const p = def?.params[k] as ParamDef | undefined;
      if (k.startsWith('__') || p?.type === 'assets' || (def && !p)) continue; // results, media, and settings the node no longer has
      if (p && jsonEq(v, p.default)) continue;
      params[k] = v;
    }
    const sn: SpecNode = { id, type: n.type };
    if (Object.keys(params).length) sn.params = params;
    if (n.label && (!def || n.label !== autoLabel(id, def))) sn.label = n.label;
    return sn;
  });
  const outName = (node: string, port: string): string => {
    const mark = presetMark(graph.nodes.find((n) => n.id === node));
    return mark && port === 'out1' ? (PRESET_KINDS[mark.kind]?.output ?? port) : port;
  };
  const wires = graph.edges.map((e) => `${ids.get(e.from.node) ?? e.from.node}.${outName(e.from.node, e.from.port)} -> ${ids.get(e.to.node) ?? e.to.node}.${e.to.port}`);
  const spec: Spec = { name: graph.name, ...(kind === 'game' ? { kind } : {}), nodes, wires };
  const project: SpecProject = {};
  const p = graph.project;
  if (p) {
    if (p.width !== DEFAULT_PROJECT.width) project.width = p.width;
    if (p.height !== DEFAULT_PROJECT.height) project.height = p.height;
    if (p.fps !== DEFAULT_PROJECT.fps) project.fps = p.fps;
    if (p.duration !== DEFAULT_PROJECT.duration) project.duration = p.duration;
    if (p.loop !== DEFAULT_PROJECT.loop) project.loop = p.loop;
    if (p.lengthMode && p.lengthMode !== DEFAULT_PROJECT.lengthMode) project.lengthMode = p.lengthMode;
    if (p.loops !== undefined && p.loops > 1) project.loops = p.loops;
  }
  if (Object.keys(project).length) spec.project = project;
  return spec;
}

/** Turn what the person pasted (a link, a payload, file text, a spec) into a spec. */
export function parseGraphInput(input: unknown, registry: Registry): { spec: Spec } | { error: string } {
  try {
    if (isObj(input)) {
      if (input.schema === 'rsmps/graph') {
        const r = parseShared(input, registry);
        return { spec: graphToSpec(r.graph, registry, r.kind) };
      }
      return asSpec(input);
    }
    if (typeof input !== 'string' || !input.trim()) return { error: 'Give the graph as a link, a #g= payload, the text of a .rsmps.json file, or a spec ({nodes, wires}).' };
    const text = input.trim();
    if (text.startsWith('{')) {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return { error: 'The graph text is not valid JSON.' };
      }
      if (isObj(raw) && raw.schema === 'rsmps/graph') {
        const r = parseShareText(text, registry);
        return { spec: graphToSpec(r.graph, registry, r.kind) };
      }
      return asSpec(raw);
    }
    const hashAt = text.indexOf('#');
    let payload: string | null = null;
    if (hashAt >= 0) payload = readShareHash(text.slice(hashAt));
    else if (text.startsWith('g=')) payload = text.slice(2);
    else if (/^[A-Za-z0-9_-]{16,}$/.test(text)) payload = text;
    if (!payload) return { error: 'That is not a link made by RSMPS (it has no #g= part).' };
    const r = decodeShareLink(payload, registry);
    return { spec: graphToSpec(r.graph, registry, r.kind) };
  } catch (err) {
    if (err instanceof ShareError) return { error: err.message };
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function asSpec(raw: unknown): { spec: Spec } | { error: string } {
  if (!isObj(raw) || !Array.isArray(raw.nodes)) return { error: 'A spec needs a "nodes" list (and a "wires" list).' };
  return { spec: raw as unknown as Spec };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Validation                                                                                                                     */
/* ------------------------------------------------------------------------------------------------------------------------------ */

function hexToColor(s: string): [number, number, number, number] | null {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, m[2] ? parseInt(m[2], 16) / 255 : 1].map((x) => Math.round(x * 1000) / 1000) as [number, number, number, number];
}

/** Check one setting against its definition. Returns the value to store, or an error text. */
function checkParam(p: ParamDef, v: unknown, warn: (m: string) => void): { value: unknown } | { error: string } {
  switch (p.type) {
    case 'number': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return { error: `must be a number, not ${fmt(v)}` };
      let x = v;
      if (p.integer && !Number.isInteger(x)) {
        x = Math.round(x);
        warn(`was rounded to ${x} (whole numbers only)`);
      }
      if ((p.min !== undefined && x < p.min) || (p.max !== undefined && x > p.max)) return { error: `${x} is outside the allowed range ${p.min ?? '-∞'} to ${p.max ?? '∞'}` };
      if (p.softMax !== undefined && x > p.softMax) warn(`${x} is very high (normal use stops at ${p.softMax}) and may be slow`);
      return { value: x };
    }
    case 'bool':
      return typeof v === 'boolean' ? { value: v } : { error: `must be true or false, not ${fmt(v)}` };
    case 'enum': {
      const values = p.options.map((o) => o.value);
      if (typeof v === 'string' && values.includes(v)) return { value: v };
      const byLabel = typeof v === 'string' ? p.options.find((o) => norm(o.label) === norm(v)) : undefined;
      if (byLabel) return { value: byLabel.value };
      return { error: `${fmt(v)} is not one of: ${values.join(', ')}` };
    }
    case 'string':
      return typeof v === 'string' ? { value: v } : { error: `must be text, not ${fmt(v)}` };
    case 'color': {
      if (typeof v === 'string') {
        const c = hexToColor(v);
        return c ? { value: c } : { error: `${fmt(v)} is not a color; use "#rrggbb" or [r, g, b, a] with numbers 0..1` };
      }
      if (Array.isArray(v) && (v.length === 3 || v.length === 4) && v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1)) return { value: v.length === 3 ? [...v, 1] : v };
      return { error: 'a color is "#rrggbb" or [r, g, b, a] with numbers 0..1' };
    }
    case 'vec2': {
      if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return { error: 'must be two numbers, like [0, 1]' };
      if ((p.min !== undefined && v.some((x) => x < p.min!)) || (p.max !== undefined && v.some((x) => x > p.max!))) return { error: `both numbers must be between ${p.min ?? '-∞'} and ${p.max ?? '∞'}` };
      return { value: v };
    }
    case 'palette': {
      if (!Array.isArray(v) || !v.length) return { error: 'must be a list of colors, like ["#000000", "#ffffff"]' };
      const out: [number, number, number][] = [];
      for (const c of v) {
        if (typeof c === 'string') {
          const h = hexToColor(c);
          if (!h) return { error: `${fmt(c)} is not a color` };
          out.push([h[0], h[1], h[2]]);
        } else if (Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every((x) => typeof x === 'number' && x >= 0 && x <= 1)) out.push([c[0], c[1], c[2]]);
        else return { error: `${fmt(c)} is not a color` };
      }
      return { value: out };
    }
    case 'assets':
      return { error: 'media cannot be set here: the person drops their own file on the node in the app' };
    case 'device':
      return { error: 'a device (camera, microphone) is chosen in the app' };
    case 'curve':
      return checkCurve(v);
    case 'json':
      return { value: structuredClone(v) };
    default: {
      const _never: never = p;
      return _never;
    }
  }
}

const CURVE_INTERPS = ['linear', 'hold', 'smooth', 'bezier'];

function checkCurve(v: unknown): { value: unknown } | { error: string } {
  const hint = 'a curve looks like {"keys": [{"t": 0, "v": 0, "interp": "smooth"}, {"t": 1, "v": 1, "interp": "linear"}]}';
  if (!isObj(v) || !Array.isArray(v.keys) || v.keys.length === 0) return { error: `${hint} (at least one key)` };
  const pair = (x: unknown): boolean => Array.isArray(x) && x.length === 2 && x.every((n) => typeof n === 'number' && Number.isFinite(n));
  const keys: Record<string, unknown>[] = [];
  for (const [i, k] of v.keys.entries()) {
    if (!isObj(k)) return { error: `key ${i + 1} must be an object; ${hint}` };
    if (typeof k.t !== 'number' || !Number.isFinite(k.t) || k.t < 0 || k.t > 1) return { error: `key ${i + 1}: "t" must be a number from 0 to 1` };
    if (typeof k.v !== 'number' || !Number.isFinite(k.v)) return { error: `key ${i + 1}: "v" must be a number` };
    if (typeof k.interp !== 'string' || !CURVE_INTERPS.includes(k.interp)) return { error: `key ${i + 1}: "interp" must be one of ${CURVE_INTERPS.join(', ')}` };
    for (const h of ['in', 'out']) if (k[h] !== undefined && !pair(k[h])) return { error: `key ${i + 1}: "${h}" must be two numbers like [0.1, 0]` };
    keys.push({ t: k.t, v: k.v, interp: k.interp, ...(k.in !== undefined ? { in: k.in } : {}), ...(k.out !== undefined ? { out: k.out } : {}) });
  }
  return { value: { keys } };
}

interface ParsedWire {
  text: string;
  from: { node: string; port?: string };
  to: { node: string; port?: string };
}

function parseWire(text: unknown): ParsedWire | string {
  if (typeof text !== 'string') return `a wire must be text like "blur.image -> out.image", not ${fmt(text)}`;
  const parts = text.split(/->|→/);
  if (parts.length !== 2) return `"${text}" is not a wire. Write it as "from_id.output -> to_id.input" (for example "blur.image -> out.image").`;
  const side = (s: string): { node: string; port?: string } | null => {
    const t = s.trim();
    if (!t) return null;
    const dot = t.indexOf('.');
    return dot < 0 ? { node: t } : { node: t.slice(0, dot).trim(), port: t.slice(dot + 1).trim() };
  };
  const from = side(parts[0]);
  const to = side(parts[1]);
  if (!from || !to || !from.node || !to.node) return `"${text}" is not a wire. Write it as "from_id.output -> to_id.input".`;
  return { text: text.trim(), from, to };
}

const CLOCK_KEYS = ['width', 'height', 'fps', 'duration'] as const;

function checkProject(p: unknown, errors: string[]): Partial<ProjectSettings> {
  if (p === undefined) return {};
  if (!isObj(p)) {
    errors.push('project must be an object like {"width": 1280, "height": 720, "fps": 24, "duration": 4, "loop": true}.');
    return {};
  }
  const out: Partial<ProjectSettings> = {};
  const ranges: Record<string, [number, number]> = { width: [1, 16384], height: [1, 16384], fps: [1, 240], duration: [0.01, 36000] };
  for (const k of Object.keys(p)) {
    if (k === 'loop') {
      if (typeof p.loop === 'boolean') out.loop = p.loop;
      else errors.push('project.loop must be true or false.');
    } else if (k === 'lengthMode') {
      if (p.lengthMode === 'relative' || p.lengthMode === 'absolute') out.lengthMode = p.lengthMode;
      else errors.push('project.lengthMode must be "relative" (lengths scale with the picture) or "absolute" (real pixels, for pixel art).');
    } else if (k === 'loops') {
      if (typeof p.loops === 'number' && Number.isInteger(p.loops) && p.loops >= 1 && p.loops <= 100) out.loops = p.loops;
      else errors.push('project.loops must be a whole number from 1 to 100.');
    } else if ((CLOCK_KEYS as readonly string[]).includes(k)) {
      const v = p[k];
      const [lo, hi] = ranges[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) errors.push(`project.${k} must be a number from ${lo} to ${hi}.`);
      else (out as Record<string, number>)[k] = k === 'width' || k === 'height' ? Math.round(v) : v;
    } else errors.push(`project has no setting "${k}". Allowed: width, height, fps, duration, loop, lengthMode, loops.`);
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Layout                                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------------------ */

const COL_W = 300;
const ROW_GAP = 50;

function nodeHeight(def: AnyNodeDef): number {
  const rows = Math.max(Object.keys(def.inputs).length, Object.keys(def.outputs).length, 1);
  return 90 + rows * 28;
}

/** Left to right by depth (longest path from a source); inside a column the nodes sit near the middle of what feeds them and never overlap. */
export function layout(graph: GraphDoc, registry: Registry): GraphDoc {
  const depth = new Map<string, number>();
  const parents = new Map<string, string[]>();
  for (const n of graph.nodes) parents.set(n.id, []);
  for (const e of graph.edges) parents.get(e.to.node)?.push(e.from.node);
  const dep = (id: string, stack = new Set<string>()): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (stack.has(id)) return 0;
    stack.add(id);
    const d = Math.max(-1, ...(parents.get(id) ?? []).map((p) => dep(p, stack))) + 1;
    stack.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const n of graph.nodes) dep(n.id);
  const cols = new Map<number, NodeInstance[]>();
  for (const n of graph.nodes) {
    const d = depth.get(n.id)!;
    cols.set(d, [...(cols.get(d) ?? []), n]);
  }
  const pos = new Map<string, { x: number; y: number }>();
  const heights = new Map(graph.nodes.map((n) => [n.id, nodeHeight(registry.get(n.type) as AnyNodeDef)]));
  for (const d of [...cols.keys()].sort((a, b) => a - b)) {
    const list = cols.get(d)!;
    const wanted = new Map<string, number>();
    list.forEach((n, i) => {
      const ps = (parents.get(n.id) ?? []).map((p) => pos.get(p)).filter((p): p is { x: number; y: number } => !!p);
      wanted.set(n.id, ps.length ? ps.reduce((s, p) => s + p.y, 0) / ps.length : i * 200);
    });
    const sorted = [...list].sort((a, b) => wanted.get(a.id)! - wanted.get(b.id)!);
    let nextFree = -Infinity;
    for (const n of sorted) {
      const y = Math.max(wanted.get(n.id)!, nextFree);
      pos.set(n.id, { x: d * COL_W, y: Math.round(y) });
      nextFree = y + heights.get(n.id)! + ROW_GAP;
    }
  }
  return { ...graph, nodes: graph.nodes.map((n) => ({ ...n, ...pos.get(n.id)! })) };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* compile: spec -> checked graph -> link                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** Plain words for each kind of media a node can take. A full Record: a new media kind without words fails typecheck. */
export const ACCEPT_WORDS: Record<AssetsParam['accept'], string> = {
  'image-video': 'a picture or video clip',
  audio: 'a sound file',
  midi: 'a MIDI file',
  model: 'a 3D model',
  lut: 'a color lookup (LUT) file',
  splat: 'a 3D splat file',
  subtitles: 'a subtitles file',
  font: 'font files',
  any: 'a file',
};

function wireSummaryNames(graph: GraphDoc, nodeId: string): Set<string> {
  return new Set(graph.edges.filter((e) => e.to.node === nodeId).map((e) => e.to.port));
}

function summarize(def: AnyNodeDef, params: Record<string, unknown>, wired: Set<string>): string {
  try {
    const s = def.summary?.(params as never, wired);
    if (s) return clip(String(s), 120);
  } catch {
    /* fall through */
  }
  return clip(def.description, 100);
}

function normalizeUrl(appUrl: string): string {
  const base = appUrl.split('#')[0].trim() || DEFAULT_APP_URL;
  return base;
}

/** After "there is no setting": the 3 nearest, and each node type's whole list at most once in the answer. */
function noSetting(word: string, type: string, names: string[], listed: Set<string>): string {
  if (!names.length) return ' It has no settings.';
  const near = ` Nearest: ${nearest(word, names).join(', ')}.`;
  if (listed.has(type) || names.length <= 3) return near;
  listed.add(type);
  return `${near} All of ${type}: ${names.join(', ')}.`;
}

export function compile(ctx: ToolCtx, spec: Spec, maxNodes = MAX_SPEC_NODES, opts: CompileOptions = {}): BuildResult {
  const { registry } = ctx;
  const errors: string[] = [];
  /** Node types whose settings this answer has listed already. */
  const listed = new Set<string>();
  const warnings: string[] = [];
  if (!isObj(spec) || !Array.isArray(spec.nodes)) return { ok: false, errors: ['The graph needs a "nodes" list.'], warnings };
  if (spec.kind !== undefined && spec.kind !== 'game') return { ok: false, errors: ['"kind" can only be "game" (leave it out for a normal graph).'], warnings };
  const kind: ShareKind | undefined = spec.kind === 'game' ? 'game' : undefined;
  const wires = spec.wires === undefined ? [] : spec.wires;
  if (!Array.isArray(wires)) return { ok: false, errors: ['"wires" must be a list of texts like "blur.image -> out.image".'], warnings };
  if (spec.nodes.length === 0) return { ok: false, errors: ['The graph has no nodes. Add at least a Media In (or a generator) and an Output node.'], warnings };
  if (spec.nodes.length > maxNodes) return { ok: false, errors: [`Too many nodes (${spec.nodes.length}). Keep it under ${maxNodes}; small graphs are easier to edit.`], warnings };
  const projectPatch = checkProject(spec.project, errors);

  const typeNames = allDefs(registry).flatMap((d) => [d.id]);
  const nodes: NodeInstance[] = [];
  const defs = new Map<string, AnyNodeDef>();
  const ids = new Set<string>();

  spec.nodes.forEach((raw, i) => {
    const at = isObj(raw) && typeof raw.id === 'string' ? `Node "${raw.id}"` : `Node #${i + 1}`;
    if (!isObj(raw)) {
      errors.push(`${at}: must be an object like {"id": "blur", "type": "blur"}.`);
      return;
    }
    if (typeof raw.id !== 'string' || !SPEC_ID_RE.test(raw.id)) {
      errors.push(`${at}: "id" must be a short name using letters, numbers, "_" or "-" (no spaces or dots), for example "vhs_look".`);
      return;
    }
    if (ids.has(raw.id)) {
      errors.push(`${at}: the id is used twice. Every node needs its own id.`);
      return;
    }
    ids.add(raw.id);
    if (typeof raw.type !== 'string' || !raw.type) {
      errors.push(`${at}: "type" is missing. Use find_nodes to look one up.`);
      return;
    }
    if (raw.type.startsWith(PRESET_TYPE)) {
      const made = presetNode(raw, at, registry, errors, warnings, listed);
      if (made) {
        defs.set(raw.id, groupDefOf(made));
        nodes.push(made);
      }
      return;
    }
    if (raw.type === GROUP_TYPE) {
      errors.push(`${at}: group nodes cannot be made or edited here. Replace the group with the nodes inside it.`);
      return;
    }
    const def = registry.get(raw.type);
    if (!def) {
      errors.push(`${at}: there is no node type "${raw.type}".${didYouMean(raw.type, typeNames)} Use find_nodes to search.`);
      return;
    }
    defs.set(raw.id, def);
    const params: Record<string, unknown> = defaultParams(def);
    let touchedAdvanced = false;
    if (raw.params !== undefined && !isObj(raw.params)) errors.push(`${at}: "params" must be an object of setting names and values.`);
    else {
      const names = Object.keys(def.params);
      for (const [k, v] of Object.entries(raw.params ?? {})) {
        const p = def.params[k] as ParamDef | undefined;
        if (!p) {
          errors.push(`${at} (${def.id}): there is no setting "${k}".${noSetting(k, def.id, names, listed)}`);
          continue;
        }
        // a speed counted per second may be a fraction (the engine does not round it either)
        const perSecond = (raw.params as Record<string, unknown>)[`${k}Rate`] === 'second';
        const r = checkParam(perSecond && p.type === 'number' ? { ...p, integer: false } : p, v, (m) => warnings.push(`${at} setting "${k}" ${m}.`));
        if ('error' in r) errors.push(`${at} setting "${k}": ${r.error}.`);
        else {
          params[k] = r.value;
          if (p.advanced && !jsonEq(r.value, p.default)) touchedAdvanced = true;
        }
      }
    }
    if (def.id === PAGE_TYPE && Array.isArray(params.blocks) && parseBlocks(params.blocks).length < params.blocks.length) {
      warnings.push(`${at}: ${params.blocks.length - parseBlocks(params.blocks).length} of its blocks are not understood and will not show. describe_node "page" gives the format.`);
    }
    const node: NodeInstance = { id: raw.id, type: raw.type, x: 0, y: 0, params };
    const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 60) : autoLabel(raw.id, def);
    if (raw.label !== undefined && typeof raw.label !== 'string') errors.push(`${at}: "label" must be text.`);
    if (label) node.label = label;
    if (touchedAdvanced) node.showAdvanced = true; // the person can see what was changed
    nodes.push(node);
  });

  // Wires
  let graph: GraphDoc = { ...withCurrentEdition(createGraph(typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 80) : 'Made with an AI assistant')), nodes };
  const edges: Edge[] = [];
  const seenWires = new Set<string>();
  wires.forEach((w) => {
    const pw = parseWire(w);
    if (typeof pw === 'string') {
      errors.push(pw);
      return;
    }
    const bad = (n: { node: string }): boolean => {
      if (ids.has(n.node)) return false;
      errors.push(`Wire "${pw.text}": there is no node with id "${n.node}".${didYouMean(n.node, [...ids])} Node ids: ${[...ids].join(', ')}.`);
      return true;
    };
    const b1 = bad(pw.from);
    const b2 = bad(pw.to);
    if (b1 || b2) return;
    const fdef = defs.get(pw.from.node);
    const tdef = defs.get(pw.to.node);
    if (!fdef || !tdef) return; // that node already reported its own problem
    const outs = Object.keys(fdef.outputs);
    const tgt = [...Object.keys(tdef.inputs), ...paramSocketPorts(tdef).map((s) => s.port)];
    let fport = pw.from.port;
    let tport = pw.to.port;
    if (!fport) {
      fport = outs.length === 1 ? outs[0] : outs.includes('image') ? 'image' : undefined;
      if (!fport) {
        errors.push(`Wire "${pw.text}": say which output of "${pw.from.node}" to use. Its outputs: ${outs.join(', ') || 'none'}.`);
        return;
      }
    }
    if (!tport) {
      tport = tgt.includes('image') ? 'image' : Object.keys(tdef.inputs).length === 1 ? Object.keys(tdef.inputs)[0] : undefined;
      if (!tport) {
        errors.push(`Wire "${pw.text}": say which input of "${pw.to.node}" to use. Its inputs: ${tgt.join(', ') || 'none'}.`);
        return;
      }
    }
    // a preset's output also answers to the name of what it makes
    const mark = presetMark(nodes.find((n) => n.id === pw.from.node));
    if (mark && (fport === 'out' || fport === PRESET_KINDS[mark.kind]?.output)) fport = 'out1';
    if (!outs.includes(fport)) {
      errors.push(`Wire "${pw.text}": "${pw.from.node}" (${fdef.id}) has no output "${fport}".${didYouMean(fport, outs)} Its outputs: ${outs.join(', ') || 'none'}.`);
      return;
    }
    if (!tgt.includes(tport)) {
      errors.push(`Wire "${pw.text}": "${pw.to.node}" (${tdef.id}) has no input "${tport}".${didYouMean(tport, tgt)} Its inputs: ${tgt.join(', ') || 'none'}.`);
      return;
    }
    const from = { node: pw.from.node, port: fport };
    const to = { node: pw.to.node, port: tport };
    const key = `${from.node}.${from.port}>${to.node}.${to.port}`;
    if (seenWires.has(key)) {
      warnings.push(`Wire "${pw.text}" was listed twice; one was kept.`);
      return;
    }
    const why = connectError({ ...graph, edges }, registry, from, to);
    if (why) {
      errors.push(`Wire "${pw.text}": ${why}.${why.startsWith('Cannot connect') ? ` ${from.node}.${fport} gives ${fdef.outputs[fport].type}.` : ''}`);
      return;
    }
    const multi = !!tdef.inputs[tport]?.multi;
    if (!multi && edges.some((e) => e.to.node === to.node && e.to.port === to.port)) {
      const other = edges.find((e) => e.to.node === to.node && e.to.port === to.port)!;
      errors.push(`Wire "${pw.text}": "${to.node}.${tport}" already has a wire from "${other.from.node}.${other.from.port}" and takes only one. Use another input or a node that combines pictures (find_nodes "mix" or "stack").`);
      return;
    }
    seenWires.add(key);
    edges.push({ id: `e${edges.length + 1}`, from, to });
  });
  graph = { ...graph, edges };

  // Whole-graph checks (only meaningful for nodes that were valid)
  for (const n of nodes) {
    const def = defs.get(n.id);
    if (!def) continue;
    const wired = wireSummaryNames(graph, n.id);
    for (const [k, inp] of Object.entries(def.inputs as Record<string, InputDef>)) {
      if (inp.required && !wired.has(k)) errors.push(`Node "${n.id}" (${def.id}) needs something wired into its "${k}" input (${inp.type}) but nothing is.`);
    }
    for (const need of def.guide?.needs ?? []) {
      if (!wired.has(need.input) && !def.inputs[need.input]?.required) warnings.push(`Node "${n.id}" does little until "${need.input}" is wired: ${need.hint}`);
    }
  }
  const outputs = nodes.filter((n) => defs.get(n.id)?.category === 'output');
  if (nodes.length && !outputs.length && defs.size === nodes.length) errors.push('There is no Output node. Add one (for example type "image-out") and wire the last effect into it; otherwise nothing can be saved.');
  for (const o of outputs) {
    if (!edges.some((e) => e.to.node === o.id)) errors.push(`Output node "${o.id}" has nothing wired into it.`);
  }
  if (errors.length) return { ok: false, errors, warnings };

  // Warnings that are not errors
  const feeding = new Set<string>();
  // a Page node that no other page takes in is an end too: it is what Export website writes
  const stack = [...outputs, ...nodes.filter((n) => n.type === PAGE_TYPE && edges.some((e) => e.to.node === n.id) && !edges.some((e) => e.from.node === n.id))].map((o) => o.id);
  while (stack.length) {
    const id = stack.pop()!;
    if (feeding.has(id)) continue;
    feeding.add(id);
    for (const e of edges) if (e.to.node === id) stack.push(e.from.node);
  }
  for (const n of nodes) {
    if (!feeding.has(n.id)) warnings.push(`Node "${n.id}" does not feed any Output node, so it does nothing. Wire it in or remove it.`);
  }

  const project: ProjectSettings = { ...DEFAULT_PROJECT, ...projectPatch };
  graph = layout({ ...graph, project }, registry);

  let link: string;
  let chars: number;
  try {
    const enc = encodeShareLink(graph, registry, kind ? { kind } : {});
    chars = enc.chars;
    if (enc.size === 'too-large') {
      // a file has no such limit: the caller that writes one gets the graph, without a link
      if (!opts.linkOptional) return { ok: false, errors: [tooLongForLink(chars, graph.nodes.map((n) => [n.id, JSON.stringify(n.params).length]))], warnings };
      link = '';
    } else {
      if (enc.size === 'warn') warnings.push('The link is long; some chat apps may cut it. The graph is also returned as a spec you can send again.');
      link = `${normalizeUrl(ctx.appUrl)}${enc.fragment}`;
    }
  } catch (err) {
    return { ok: false, errors: [`Could not make the link: ${err instanceof Error ? err.message : String(err)}`], warnings };
  }

  const media: MediaSlot[] = [];
  const summaries = nodes.map((n) => {
    const def = defs.get(n.id)!;
    for (const [k, p] of Object.entries(def.params as Record<string, ParamDef>)) {
      if (p.type === 'assets' && (n.params[k] as unknown[] | undefined)?.length === 0 && def.category === 'input') {
        media.push({ node: n.id, label: n.label ?? def.title, kind: p.accept, what: `Drop ${ACCEPT_WORDS[p.accept] ?? 'a file'} on the "${n.label ?? def.title}" node` });
      }
    }
    return { id: n.id, type: n.type, summary: summarize(def, n.params, wireSummaryNames(graph, n.id)) };
  });

  return { ok: true, name: graph.name, link, link_chars: chars, nodes: summaries, media_to_drop: media, warnings, spec: graphToSpec(graph, registry, kind), graph };
}

export interface CompileOptions {
  /** The graph is written to a file: one too long for a link is still built, with `link` empty. */
  linkOptional?: boolean;
}

/** Why there is no link: the limit, how far over, and the five biggest parts (`sizes`: name and how much text each holds). */
export function tooLongForLink(chars: number, sizes: readonly (readonly [string, number])[]): string {
  const total = sizes.reduce((s, [, n]) => s + n, 0) || 1;
  const top = [...sizes].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = SHARE_LIMITS.maxFragmentChars;
  return `The graph is too big for a link: ${chars} characters, ${chars - max} over the limit of ${max}. Biggest parts (share of the graph): ${top.map(([name, n]) => `${name} ${Math.round((100 * n) / total)}%`).join(', ')}. Use save_to to write a file instead (no link is needed then), or make these smaller.`;
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Node presets                                                                                                                   */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** A preset written as a node type in a spec: {"id": "m", "type": "preset:oak", "params": {"Color": "#aa7744", "Size": 1}}. */
const PRESET_TYPE = 'preset:';
const presetIds = (): string[] => listPresets().map((p) => p.id);

function presetNode(raw: SpecNode, at: string, registry: Registry, errors: string[], warnings: string[], listed: Set<string>): NodeInstance | null {
  const id = raw.type.slice(PRESET_TYPE.length);
  const preset = listPresets().find((p) => p.id === id);
  if (!preset) {
    errors.push(`${at}: there is no preset "${id}".${didYouMean(id, presetIds())} Use list_presets.`);
    return null;
  }
  const group = presetGroup(preset, registry);
  const given = isObj(raw.params) ? raw.params : {};
  const values = presetValues(group, given);
  for (const k of values.unknown) errors.push(`${at} (${raw.type}): there is no setting "${k}".${noSetting(k, raw.type, values.labels, listed)}`);
  const def = groupDefOf(group);
  const params: Record<string, unknown> = { ...group.params };
  for (const [k, v] of Object.entries(values.params)) {
    const label = def.params[k]?.label ?? k;
    const r = checkParam(def.params[k] as ParamDef, v, (m) => warnings.push(`${at} setting "${label}" ${m}.`));
    if ('error' in r) errors.push(`${at} setting "${label}": ${r.error}.`);
    else params[k] = r.value;
  }
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 60) : undefined;
  return { id: raw.id, type: GROUP_TYPE, x: 0, y: 0, params, ...(label ? { label } : {}) };
}

function presetSpec(node: NodeInstance, id: string, preset: NodePresetDef, registry: Registry): SpecNode {
  const usual = presetGroup(preset, registry).params;
  const params = Object.fromEntries(groupData(node).exposed.filter((x) => x.id in node.params && !jsonEq(node.params[x.id], usual[x.id])).map((x) => [x.label, node.params[x.id]]));
  return { id, type: PRESET_TYPE + preset.id, ...(Object.keys(params).length ? { params } : {}), ...(node.label ? { label: node.label } : {}) };
}

export function listPresetsText(ctx: ToolCtx, args: { kind?: string; search?: string }): string {
  if (args.kind && !PRESET_KINDS[args.kind]) return `There is no kind "${args.kind}". Kinds: ${Object.keys(PRESET_KINDS).join(', ')}.`;
  const found = searchPresets(args.search ?? '', args.kind);
  if (!found.length) return `No preset matches "${args.search}". All: ${presetIds().join(', ')}.`;
  return [
    'Use one as a node: {"id": "m", "type": "preset:<id>", "params": {"<setting>": value}}, then wire "m.material -> obj.material".',
    ...found.map((p) => `- ${p.id} (${p.kind}): ${p.description} Settings: ${groupData(presetGroup(p, ctx.registry)).exposed.map((x) => x.label).join(', ')}.`),
  ].join('\n');
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* build_graph / edit_graph / check_graph                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export function buildGraph(ctx: ToolCtx, args: { name?: string; kind?: ShareKind; project?: SpecProject; nodes: SpecNode[]; wires?: string[] }, maxNodes?: number, opts?: CompileOptions): BuildResult {
  return compile(ctx, { name: args.name, ...(args.kind ? { kind: args.kind } : {}), project: args.project, nodes: args.nodes, wires: args.wires ?? [] }, maxNodes, opts);
}

export interface Changes {
  add_nodes?: SpecNode[];
  remove_nodes?: string[];
  /** node id -> settings to set (a value of null puts the setting back to its default). */
  set_params?: Record<string, Record<string, unknown>>;
  add_wires?: string[];
  remove_wires?: string[];
  set_label?: Record<string, string>;
  name?: string;
  kind?: ShareKind;
  project?: SpecProject;
}

/** Apply `changes` to a spec. Problems are returned in plain words (and nothing is half-applied). */
export function applyChanges(spec: Spec, changes: Changes, registry: Registry): { spec: Spec; errors: string[] } {
  const errors: string[] = [];
  const nodes: SpecNode[] = spec.nodes.map((n) => ({ ...n, ...(n.params ? { params: { ...n.params } } : {}) }));
  let wires = [...(spec.wires ?? [])];
  const have = () => nodes.map((n) => n.id);

  for (const id of changes.remove_nodes ?? []) {
    const i = nodes.findIndex((n) => n.id === id);
    if (i < 0) {
      errors.push(`remove_nodes: there is no node "${id}".${didYouMean(id, have())} Node ids: ${have().join(', ')}.`);
      continue;
    }
    nodes.splice(i, 1);
    // Wires only exist between real nodes: the ones that touched it go too. Nothing is reconnected behind the person's back.
    wires = wires.filter((w) => {
      const pw = parseWire(w);
      return typeof pw === 'string' || (pw.from.node !== id && pw.to.node !== id);
    });
  }
  for (const n of changes.add_nodes ?? []) {
    if (isObj(n) && typeof n.id === 'string' && nodes.some((x) => x.id === n.id)) errors.push(`add_nodes: a node "${n.id}" already exists. Pick another id, or use set_params.`);
    else nodes.push(n);
  }
  for (const [id, set] of Object.entries(changes.set_params ?? {})) {
    const n = nodes.find((x) => x.id === id);
    if (!n) {
      errors.push(`set_params: there is no node "${id}".${didYouMean(id, have())} Node ids: ${have().join(', ')}.`);
      continue;
    }
    const params = { ...(n.params ?? {}) };
    for (const [k, v] of Object.entries(set)) {
      if (v === null) delete params[k];
      else params[k] = v;
    }
    n.params = params;
  }
  for (const [id, label] of Object.entries(changes.set_label ?? {})) {
    const n = nodes.find((x) => x.id === id);
    if (!n) errors.push(`set_label: there is no node "${id}".`);
    else n.label = label;
  }
  const keyOf = (pw: ParsedWire): string => `${pw.from.node}.${pw.from.port ?? ''}>${pw.to.node}.${pw.to.port ?? ''}`;
  for (const w of changes.remove_wires ?? []) {
    const pw = parseWire(w);
    if (typeof pw === 'string') {
      errors.push(`remove_wires: ${pw}`);
      continue;
    }
    // removing its node took the wire away already
    const removed = changes.remove_nodes ?? [];
    if (removed.includes(pw.from.node) || removed.includes(pw.to.node)) continue;
    // A wire written without ports matches any ports between those two nodes.
    const match = (other: ParsedWire): boolean =>
      other.from.node === pw.from.node && other.to.node === pw.to.node && (!pw.from.port || other.from.port === pw.from.port) && (!pw.to.port || other.to.port === pw.to.port);
    const before = wires.length;
    wires = wires.filter((x) => {
      const o = parseWire(x);
      return typeof o === 'string' || !match(o);
    });
    if (wires.length === before) errors.push(`remove_wires: there is no wire "${pw.text}". Current wires: ${wires.join('; ') || 'none'}.`);
    void keyOf;
  }
  wires.push(...(changes.add_wires ?? []));
  void registry;
  const out: Spec = { ...spec, nodes, wires };
  if (changes.name) out.name = changes.name;
  if (changes.kind) out.kind = changes.kind;
  if (changes.project) out.project = { ...(spec.project ?? {}), ...changes.project };
  return { spec: out, errors };
}

export function editGraph(ctx: ToolCtx, args: { graph: unknown; changes: Changes }, opts?: CompileOptions): BuildResult {
  const parsed = parseGraphInput(args.graph, ctx.registry);
  if ('error' in parsed) return { ok: false, errors: [parsed.error], warnings: [] };
  if (!isObj(args.changes)) return { ok: false, errors: ['"changes" must be an object with any of: add_nodes, remove_nodes, set_params, add_wires, remove_wires.'], warnings: [] };
  const applied = applyChanges(parsed.spec, args.changes, ctx.registry);
  const res = compile(ctx, applied.spec, undefined, opts);
  if (applied.errors.length) return { ok: false, errors: [...applied.errors, ...(res.ok ? [] : res.errors)], warnings: res.warnings };
  return res;
}

export function checkGraph(ctx: ToolCtx, args: { graph: unknown }): BuildResult {
  const parsed = parseGraphInput(args.graph, ctx.registry);
  if ('error' in parsed) return { ok: false, errors: [parsed.error], warnings: [] };
  return compile(ctx, parsed.spec);
}

/** The text of a `.rsmps.json` file for a finished build (for `save_to`). */
export function fileTextOf(result: BuildSuccess, registry: Registry): string {
  return shareFileText(result.graph, registry, result.spec.kind === 'game' ? { kind: 'game' } : {}).text;
}

/** Text the AI reads after a build/edit/check. */
export function formatResult(r: BuildResult, opts: { spec?: boolean } = {}): string {
  const lines: string[] = [];
  if (!r.ok) {
    lines.push(`NOT BUILT. ${r.errors.length} problem${r.errors.length === 1 ? '' : 's'} to fix (no link was made):`);
    r.errors.forEach((e, i) => lines.push(`${i + 1}. ${e}`));
    if (r.warnings.length) lines.push('', 'Notes:', ...r.warnings.map((w) => `- ${w}`));
    return lines.join('\n');
  }
  if (r.link) lines.push(`OK: "${r.name}" is ready. Give the person this link (it opens the wired-up graph in the RSMPS app):`, r.link, '');
  else lines.push(`OK: "${r.name}" is ready. It is too long for a link (${r.link_chars} characters): give the person the saved file.`, '');
  lines.push('What each node does:');
  for (const n of r.nodes) lines.push(`- ${n.id} (${n.type}): ${n.summary}`);
  lines.push('');
  if (r.media_to_drop.length) {
    lines.push('Media the person must add:');
    for (const m of r.media_to_drop) lines.push(`- ${m.what}`);
  } else lines.push('No media is needed: the graph makes its own picture.');
  if (r.warnings.length) lines.push('', 'Warnings:', ...r.warnings.map((w) => `- ${w}`));
  if (opts.spec !== false) lines.push('', 'Spec (send it back to edit_graph, with changes, to adjust):', JSON.stringify(r.spec));
  return lines.join('\n');
}

export { TEMPLATES };
