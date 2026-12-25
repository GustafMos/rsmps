/** Graph loading and command-line overrides (inputs, --set, --size, ...). Pure functions over GraphDoc. */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Registry } from '../engine/define';
import { setParam, withEffectiveDuration } from '../engine/graph';
import { GROUP_TYPE, groupData } from '../engine/group';
import { DEFAULT_PROJECT, type AssetsParam, type GraphDoc, type NodeInstance, type ParamDef } from '../engine/types';
import { EDITION_MAX, MADE_WITH_RE, currentEdition } from '../io/project-upgrade';
import { expandInputs } from './media';
import { parseMidiMap } from '../engine/lib/midi-map';
import { parseFaders } from '../engine/lib/viewer-faders';

/** Parse and normalise a graph document (same rules as the app's project loader, without its browser imports). */
export function parseGraph(raw: unknown): GraphDoc {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not an RSMPS project.');
  const doc = raw as Partial<GraphDoc>;
  if (doc.schema !== 'rsmps/graph') throw new Error('This file is not an RSMPS project (missing "rsmps/graph" schema).');
  if (doc.version !== 2) throw new Error(`Unsupported project version ${String(doc.version)}; this tool reads version 2.`);
  if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error('The project file is damaged (nodes or wires missing).');
  const edition = typeof doc.edition === 'number' && Number.isInteger(doc.edition) && doc.edition >= 1 && doc.edition <= EDITION_MAX ? doc.edition : undefined;
  const madeWith = typeof doc.madeWith === 'string' && MADE_WITH_RE.test(doc.madeWith) ? doc.madeWith : undefined;
  if (edition !== undefined && edition > currentEdition()) throw new Error(`This project was made in a newer version of RSMPS (${madeWith ?? 'unknown'}). Update the tool to read it.`);
  return {
    schema: 'rsmps/graph',
    version: 2,
    ...(edition !== undefined ? { edition } : {}),
    ...(madeWith !== undefined ? { madeWith } : {}),
    name: typeof doc.name === 'string' ? doc.name : 'Untitled',
    project: { ...DEFAULT_PROJECT, ...(doc.project ?? {}) },
    nodes: doc.nodes,
    edges: doc.edges,
    frames: Array.isArray(doc.frames) ? doc.frames : [],
    ...(doc.media && typeof doc.media === 'object' && Array.isArray(doc.media.bins) ? { media: doc.media } : {}),
    ...(parseMidiMap(doc.midiMap)?.mappings.length ? { midiMap: parseMidiMap(doc.midiMap)! } : {}),
    ...(parseFaders(doc.faders).length ? { faders: parseFaders(doc.faders) } : {}),
  };
}

export function loadGraph(file: string): GraphDoc {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`Cannot read graph file: ${file}`);
  }
  try {
    return parseGraph(JSON.parse(text.replace(/^﻿/, '')));
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(`${file} is not valid JSON: ${err.message}`);
    throw err;
  }
}

/** Find a node by id, then by label (case-insensitive), then by unique type id. */
export function findNode(graph: GraphDoc, ref: string): NodeInstance {
  const byId = graph.nodes.find((n) => n.id === ref);
  if (byId) return byId;
  const lower = ref.toLowerCase();
  const byLabel = graph.nodes.filter((n) => (n.label ?? '').toLowerCase() === lower);
  if (byLabel.length === 1) return byLabel[0];
  if (byLabel.length > 1) throw new Error(`Node label "${ref}" is ambiguous (${byLabel.map((n) => n.id).join(', ')}): use the id.`);
  const byType = graph.nodes.filter((n) => n.type.toLowerCase() === lower);
  if (byType.length === 1) return byType[0];
  if (byType.length > 1) throw new Error(`Several "${ref}" nodes exist (${byType.map((n) => n.id).join(', ')}): use the id or give them labels.`);
  throw new Error(`No node matches "${ref}". Nodes: ${graph.nodes.map((n) => n.label || n.id).join(', ')}`);
}

export interface GraphOverrides {
  size?: string;
  fps?: number;
  duration?: number;
  loop?: boolean;
  sets?: string[];
}

export function parseSize(s: string): { width: number; height: number } {
  const m = /^(\d+)\s*[xX*]\s*(\d+)$/.exec(s.trim());
  if (!m || Number(m[1]) < 1 || Number(m[2]) < 1) throw new Error(`Bad --size "${s}": expected WIDTHxHEIGHT, e.g. 1920x1080.`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

/** Parse a --set value: JSON when it parses, otherwise the raw string (so `--set out.name={name}_x` works). */
function parseValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function applyOverrides(graph: GraphDoc, registry: Registry, o: GraphOverrides): GraphDoc {
  // A node that sets the project length (Media Timeline) does so first; an explicit --duration below still wins.
  let g = withEffectiveDuration(graph, registry);
  const project = { ...g.project };
  if (o.size) Object.assign(project, parseSize(o.size));
  if (o.fps !== undefined) project.fps = o.fps;
  if (o.duration !== undefined) project.duration = o.duration;
  if (o.loop !== undefined) project.loop = o.loop;
  g = { ...g, project };
  for (const s of o.sets ?? []) {
    const eq = s.indexOf('=');
    if (eq < 1) throw new Error(`Bad --set "${s}": expected <node>.<param>=<json>.`);
    const target = s.slice(0, eq);
    const dot = target.lastIndexOf('.');
    if (dot < 1) throw new Error(`Bad --set "${s}": expected <node>.<param>=<json>.`);
    const node = findNode(g, target.slice(0, dot));
    const param = target.slice(dot + 1);
    const def = registry.get(node.type);
    if (def && !(param in def.params)) {
      throw new Error(`Node "${node.label || node.id}" (${node.type}) has no param "${param}". Params: ${Object.keys(def.params).join(', ')}`);
    }
    g = setParam(g, node.id, param, parseValue(s.slice(eq + 1)));
  }
  return g;
}

export interface InputAssignment {
  /** Positional inputs: go to the first Media In node. */
  positional: string[];
  /** `--input node=path` entries. */
  targeted: { node: string; paths: string[] }[];
  recursive?: boolean;
  sequence?: boolean;
  /** Turns paths into ids instead of `expandInputs`. */
  expand?: typeof expandInputs;
}

const PICTURES = 'pictures, video, sound and MIDI files';
const TAKES: Record<AssetsParam['accept'], string> = {
  'image-video': PICTURES,
  audio: PICTURES,
  midi: PICTURES,
  model: '3D models (.glb, .gltf, .vrm, .obj)',
  lut: 'LUTs (.cube)',
  splat: 'splats (.ply, .splat)',
  subtitles: 'subtitles (.srt, .vtt)',
  font: 'font files',
  any: 'media and data files',
};

/** `--input` flags as written: `<node>=<path>`, and further paths for the same node. */
export function inputFlags(values: readonly string[] | undefined): InputAssignment['targeted'] {
  const out: InputAssignment['targeted'] = [];
  for (const v of values ?? []) {
    const eq = v.indexOf('=');
    if (eq > 0 && !/^[a-zA-Z]:[\\/]/.test(v.slice(0, eq + 1))) out.push({ node: v.slice(0, eq), paths: [v.slice(eq + 1)] });
    else if (out.length) out[out.length - 1].paths.push(v);
    else throw new Error(`Bad --input "${v}": expected <node>=<path>.`);
  }
  return out;
}

/** Every file the nodes' settings name, whatever the setting is called, groups' insides included. Bypassed nodes read nothing. */
export function nodeFiles(nodes: readonly NodeInstance[], registry: Registry): Set<string> {
  const files = new Set<string>();
  for (const n of nodes) {
    if (n.bypass) continue;
    if (n.type === GROUP_TYPE) for (const file of nodeFiles(groupData(n).nodes, registry)) files.add(file);
    const def = registry.get(n.type);
    if (!def) continue;
    for (const [key, p] of Object.entries(def.params)) {
      const list = (p as ParamDef).type === 'assets' ? n.params[key] : undefined;
      if (Array.isArray(list)) for (const id of list) if (typeof id === 'string') files.add(id);
    }
  }
  return files;
}

export interface Assigned {
  node: string;
  count: number;
  /** Named files the node cannot take. */
  skipped: string[];
}

/** Fill `assets` params from command-line inputs. Returns the new graph and a description per node. */
export function assignInputs(graph: GraphDoc, registry: Registry, a: InputAssignment): { graph: GraphDoc; assigned: Assigned[] } {
  let g = graph;
  const assigned: Assigned[] = [];
  const assetsParam = (node: NodeInstance): { key: string; accept: AssetsParam['accept'] } => {
    const def = registry.get(node.type);
    const found = def && Object.entries(def.params).find(([, p]) => (p as ParamDef).type === 'assets');
    if (!found) throw new Error(`Node "${node.label || node.id}" (${node.type}) has no media/assets param.`);
    return { key: found[0], accept: (found[1] as AssetsParam).accept };
  };
  const assign = (node: NodeInstance, paths: string[]) => {
    const { key, accept } = assetsParam(node);
    const name = node.label || node.id;
    const skipped: string[] = [];
    const ids = (a.expand ?? expandInputs)(paths, { recursive: a.recursive, sequence: a.sequence, accept, skipped });
    if (!ids.length && skipped.length) throw new Error(`${name} takes ${TAKES[accept]}, not ${skipped.map((f) => basename(f)).join(', ')}.`);
    g = setParam(g, node.id, key, ids);
    assigned.push({ node: name, count: ids.length, skipped });
  };
  if (a.positional.length) {
    const first = g.nodes.find((n) => n.type === 'media-in');
    if (!first) throw new Error('The graph has no Media In node to receive the input files. Use --input <node>=<path> to target another node.');
    assign(first, a.positional);
  }
  for (const t of a.targeted) assign(findNode(g, t.node), t.paths);
  return { graph: g, assigned };
}

/** "1-3,7,10-" (1-based, inclusive) → 0-based indices below `count`. */
export function parseItemRange(spec: string, count: number): number[] {
  const out = new Set<number>();
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d*)(?:\s*-\s*(\d*))?$/.exec(part);
    if (!m || (m[1] === '' && !m[2])) throw new Error(`Bad --items "${spec}": use numbers and ranges like 1-5,8,10-.`);
    const a = m[1] === '' ? 1 : Number(m[1]);
    const b = m[2] === undefined ? a : m[2] === '' ? count : Number(m[2]);
    if (a < 1 || b < a) throw new Error(`Bad --items range "${part}".`);
    for (let i = a; i <= Math.min(b, count); i++) out.add(i - 1);
  }
  if (out.size === 0) throw new Error(`--items "${spec}" selects nothing (the batch has ${count} items).`);
  return [...out].sort((x, y) => x - y);
}
