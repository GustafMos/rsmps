/**
 * Sharing a look: a graph WITHOUT media, as a small `.rsmps.json` file or as a link whose URL FRAGMENT (`#g=...`) holds the same data
 * (deflate, then base64url). The fragment is never sent to a server.
 *
 * Everything that comes in is UNTRUSTED DATA and is never run:
 *  - the text is size-capped before parsing, the deflated payload is inflated in small steps and stopped at a cap (zip-bomb guard);
 *  - the JSON root must be a plain object; every value is copied by `safeClone` (own keys only, `__proto__` / `constructor` /
 *    `prototype` are dropped, depth / key / array / string budgets), so a payload cannot pollute prototypes or smuggle huge data;
 *  - node ids must be plain identifiers; params not declared by the node type are dropped (and counted in the report);
 *  - asset params become placeholders (name and kind only), saved results of process nodes are removed;
 *  - live catches of Freeze into Points (camera pictures of people, stored with the project) are never carried: the list is emptied and the report says so;
 *  - live sources that would make the app fetch from a remote host (URL / phone / camera sources, and text params flagged `remote`,
 *    such as the web address of a URL or Browser Source node) are dropped or blanked;
 *  - groups are checked with the same validator as saved group nodes (`validateGroupNode`);
 *  - plugin node types that are missing are LISTED (needs plugin X), never installed. A Custom Shader's WGSL is just a string param: it
 *    compiles on the GPU and cannot run JavaScript; the confirmation still says "contains a custom shader".
 * Pure: no DOM, no storage (base64 uses `btoa` / `atob`, available in browsers and Node).
 */
import { APP_VERSION, EDITION_MAX, MADE_WITH_RE, currentEdition } from './project-upgrade';
import { Inflate, deflateSync } from 'fflate';
import type { Registry } from '../engine/define';
import { CONVERSIONS } from '../engine/conversions';
import { withoutIllegalCycles } from '../engine/cycles';
import { catchesOf } from '../engine/lib/freeze-catch-list';
import { GROUP_KEYS, GROUP_MAX_DEPTH, GROUP_TYPE, defOf, validateGroupNode, type GroupExposed } from '../engine/group';
import { cleanLoopParams } from '../engine/lib/own-loop';
import { rateKey, rateParamDef, takesRate } from '../engine/lib/rate-clock';
import { DEFAULT_PROJECT, type Edge, type FrameBox, type GraphDoc, type NodeInstance, type ParamDef, type ProjectSettings } from '../engine/types';

export const SHARE_VERSION = 1;
export const SHARE_FILE_EXT = '.rsmps.json';
export const SHARE_HASH_KEY = 'g';

export const SHARE_LIMITS = {
  /** Text of a file / decompressed link payload, bytes (chars). */
  maxJsonChars: 2 * 1024 * 1024,
  /** Fragment (base64url) above this is refused as a link: offer the file. */
  maxFragmentChars: 60_000,
  /** Fragment above this gets a warning (long links break in chats and some mailers). */
  warnFragmentChars: 8_000,
  maxNodes: 1500,
  maxEdges: 6000,
  maxFrames: 200,
  maxDepth: 40,
  maxKeys: 400_000,
  maxString: 200_000,
  maxArray: 100_000,
  /** Compressed bytes fed to the inflater per step; with a 1032:1 ratio worst case, overshoot stays near 1 MB. */
  inflateStep: 1024,
} as const;

const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const PROCESS_KEY = '__process';
/** Params that belong to one person (a room, its operator key, a relay address, kept camera pictures): never carried, on the node or through a group around it. */
const PERSONAL_PARAMS: Record<string, readonly string[]> = {
  'crowd-cameras': ['session', 'pick', 'relay'],
  'screen-touch': ['room'],
  'screen-wall': ['session', 'relay'],
  'freeze-to-points': ['catches', 'catchTick'],
};

/**
 * What a setting shown on a group really is: the param of the inner node it stands for, however many groups deep, declared by the node
 * itself (the copy of the definition in the file is the sender's word). Undefined when it leads nowhere.
 */
export function exposedTarget(groupParams: Record<string, unknown>, id: string, registry: Pick<Reg, 'get'>, depth = 0): { type: string; param: string; def: ParamDef } | undefined {
  if (depth > GROUP_MAX_DEPTH || BANNED_KEYS.has(id) || GROUP_KEYS.includes(id) || !Array.isArray(groupParams.exposed) || !Array.isArray(groupParams.nodes)) return undefined;
  const x = (groupParams.exposed as GroupExposed[]).find((e) => isObj(e) && e.id === id);
  if (!x || typeof x.param !== 'string' || BANNED_KEYS.has(x.param)) return undefined;
  const inner = (groupParams.nodes as NodeInstance[]).find((n) => isObj(n) && n.id === x.node);
  if (!inner || !isObj(inner.params)) return undefined;
  if (inner.type === GROUP_TYPE && !GROUP_KEYS.includes(x.param)) return exposedTarget(inner.params, x.param, registry, depth + 1);
  const params = defOf(registry, inner)?.params as Record<string, ParamDef> | undefined;
  const def = params && Object.hasOwn(params, x.param) ? params[x.param] : undefined;
  return def ? { type: inner.type, param: x.param, def } : undefined;
}

export class ShareError extends Error {
  constructor(message: string, readonly code: 'format' | 'too-large' | 'corrupt' | 'unsupported' | 'empty' = 'format') {
    super(message);
    this.name = 'ShareError';
  }
}

/** One media slot that was emptied. */
export interface SharePlaceholder {
  node: string;
  param: string;
  /** Names of the media that was there (as far as the sender knew them). */
  names: string[];
  kind: string;
}

export interface ShareReport {
  nodeCount: number;
  /** Node type id -> how many. */
  nodeTypes: Record<string, number>;
  /** Node types this app does not have (a plugin is missing). */
  needsPlugins: string[];
  placeholders: SharePlaceholder[];
  /** Short notes about things that were removed (unknown fields, live sources, results...). */
  dropped: string[];
  hasShader: boolean;
}

/** What kind of project a shared look opens as. Only 'game' is stored (a plain look has no kind). */
export type ShareKind = 'game';
const readKind = (v: unknown): ShareKind | undefined => (v === 'game' ? 'game' : undefined);

export interface SharedDoc extends GraphDoc {
  kind?: ShareKind;
  share?: { v: number; placeholders: SharePlaceholder[] };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Safe copy                                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface Budget {
  keys: number;
  notes: string[];
  /** Bigger limits for a user's own file (File > Open). Absent = the strict share limits. */
  limits?: { maxDepth?: number; maxKeys?: number; maxString?: number; maxArray?: number };
}

/**
 * Deep copy of JSON data with own-property semantics: banned keys are skipped, functions / undefined / symbols are skipped, non-finite
 * numbers become null, and depth / key / string / array budgets are enforced (throws ShareError('too-large')).
 */
export function safeClone(value: unknown, budget: Budget = { keys: 0, notes: [] }, depth = 0): unknown {
  const L = { ...SHARE_LIMITS, ...budget.limits };
  if (depth > L.maxDepth) throw new ShareError('The shared data is nested too deeply.', 'too-large');
  if (value === null) return null;
  switch (typeof value) {
    case 'boolean':
      return value;
    case 'number':
      return Number.isFinite(value) ? value : null;
    case 'string':
      if (value.length > L.maxString) throw new ShareError('The shared data contains a text that is too long.', 'too-large');
      return value;
    case 'object': {
      if (Array.isArray(value)) {
        if (value.length > L.maxArray) throw new ShareError('The shared data contains a list that is too long.', 'too-large');
        budget.keys += value.length;
        if (budget.keys > L.maxKeys) throw new ShareError('The shared data is too large.', 'too-large');
        return value.map((v) => safeClone(v, budget, depth + 1));
      }
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value as object)) {
        if (BANNED_KEYS.has(key)) {
          budget.notes.push(`removed key "${key}"`);
          continue;
        }
        if (++budget.keys > L.maxKeys) throw new ShareError('The shared data is too large.', 'too-large');
        const v = (value as Record<string, unknown>)[key];
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') continue;
        Object.defineProperty(out, key, { value: safeClone(v, budget, depth + 1), enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    default:
      return undefined;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const safeId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v) && !BANNED_KEYS.has(v);
const jsonEq = (a: unknown, b: unknown): boolean => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/** A live source value (camera / URL / phone) that would make the app reach out. */
export const isLiveSource = (v: unknown): boolean => isObj(v) && (v.kind === 'url' || v.kind === 'phone' || v.kind === 'crowd' || v.kind === 'camera');

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Cleaning a graph                                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------------------ */

export interface CleanOptions {
  /** Drop params equal to the node's default (smaller links). */
  compact?: boolean;
  /** Names of media by asset id (for placeholders when SENDING). */
  assetInfo?: (id: string) => { name: string; kind: string } | undefined;
  /** When SENDING: the project is a game (it opens with a Play button). */
  kind?: ShareKind;
}

type Reg = Pick<Registry, 'get'>;

class Cleaner {
  report: ShareReport = { nodeCount: 0, nodeTypes: {}, needsPlugins: [], placeholders: [], dropped: [], hasShader: false };
  private budget: Budget = { keys: 0, notes: [] };
  private droppedKeys = 0;
  private liveDropped = 0;
  private catchesDropped = 0;
  constructor(private registry: Reg, private opts: CleanOptions) {}

  note(msg: string): void {
    if (this.report.dropped.length < 30 && !this.report.dropped.includes(msg)) this.report.dropped.push(msg);
  }

  finish(): ShareReport {
    if (this.droppedKeys) this.note(`${this.droppedKeys} unknown setting${this.droppedKeys === 1 ? '' : 's'} removed`);
    if (this.catchesDropped) this.note(`${this.catchesDropped} live freeze${this.catchesDropped === 1 ? '' : 's'} (kept camera pictures) not included: they stay in this project`);
    if (this.liveDropped) this.note(`${this.liveDropped} live source${this.liveDropped === 1 ? '' : 's'} (camera, web address or phone) removed`);
    const banned = this.budget.notes.length;
    if (banned) this.note(`${banned} unsafe key${banned === 1 ? '' : 's'} removed`);
    this.report.needsPlugins.sort();
    return this.report;
  }

  node(raw: unknown, depth: number, top: boolean): NodeInstance | null {
    if (!isObj(raw)) return null;
    if (!safeId(raw.id) || typeof raw.type !== 'string' || !raw.type || raw.type.length > 80) {
      this.note('a damaged node was removed');
      return null;
    }
    const id = raw.id;
    const type = raw.type;
    const def = type === GROUP_TYPE ? undefined : this.registry.get(type);
    const rawParams = isObj(raw.params) ? raw.params : {};
    let params: Record<string, unknown> = {};

    if (type === GROUP_TYPE) {
      if (depth >= GROUP_MAX_DEPTH) {
        this.note('a group nested too deeply was removed');
        return null;
      }
      for (const key of Object.keys(rawParams)) {
        if (key === PROCESS_KEY) continue;
        if (key === 'ui') continue; // open-view state
        if (!GROUP_KEYS.includes(key)) continue; // the values of settings shown on the group: below, once its inside is clean
        if (key === 'nodes') {
          const list = Array.isArray(rawParams.nodes) ? rawParams.nodes : [];
          if (list.length > SHARE_LIMITS.maxNodes) throw new ShareError('A group contains too many nodes.', 'too-large');
          params.nodes = list.map((n) => this.node(n, depth + 1, false)).filter((n): n is NodeInstance => !!n);
        } else params[key] = safeClone(rawParams[key], this.budget);
      }
      if (!Array.isArray(params.nodes)) params.nodes = [];
      if (!Array.isArray(params.edges)) params.edges = [];
      cleanLoopParams(params);
      const kept = new Set((params.nodes as NodeInstance[]).map((n) => n.id));
      params.edges = (params.edges as unknown[]).filter((e) => isObj(e) && isObj(e.from) && isObj(e.to));
      void kept;
      const problems = validateGroupNode({ id, type, x: 0, y: 0, params }, this.registry);
      if (problems.length) {
        this.note(`a group was removed (${problems[0]})`);
        return null;
      }
      this.exposedValues(id, rawParams, params);
    } else if (def) {
      const declared = def.params as Record<string, ParamDef>;
      for (const key of Object.keys(rawParams)) {
        if (BANNED_KEYS.has(key)) {
          this.budget.notes.push(key);
          continue;
        }
        const p = declared[key];
        if (key === PROCESS_KEY) continue;
        if (!p) {
          this.droppedKeys++;
          continue;
        }
        // live catches of Freeze into Points are camera pictures of people kept with the project on one device: never carried silently
        if (def.id === 'freeze-to-points' && (key === 'catches' || key === 'catchTick')) {
          if (key === 'catches') this.catchesDropped += catchesOf(rawParams[key]).length;
          continue;
        }
        const v = this.param(id, key, p, rawParams[key], def.id);
        if (v === undefined) continue;
        // a missing value means `absent` where the setting has one (the node is older than the setting), so its default must be carried
        if (this.opts.compact && p.absent === undefined && jsonEq(v, p.default)) continue;
        params[key] = v;
      }
      // A room (and its operator key) belongs to one person: a shared or imported Crowd Cameras node starts without one, and without the sender's relay.
      if (type === 'crowd-cameras') {
        delete params.session;
        delete params.pick;
        delete params.relay; // an address somebody else typed is never contacted by itself
      }
      if (type === 'screen-touch') delete params.room; // listens to the sender's wall room: a shared node starts without one
      if (type === 'screen-wall') {
        delete params.session; // Screen Wall: same rule (the layout in `screens` stays: it is the project's own data)
        delete params.relay;
      }
    } else {
      // Unknown type (plugin): keep the data as is (copied safely) so the sender's graph can be inspected; it is listed as needing a plugin.
      for (const key of Object.keys(rawParams)) {
        if (key === PROCESS_KEY) continue;
        if (BANNED_KEYS.has(key)) {
          this.budget.notes.push(key);
          continue;
        }
        const v = rawParams[key];
        if (isLiveSource(v)) {
          this.liveDropped++;
          continue;
        }
        const c = safeClone(v, this.budget);
        if (c !== undefined) params[key] = c;
      }
      if (!this.report.needsPlugins.includes(type)) this.report.needsPlugins.push(type);
    }

    const out: NodeInstance = { id, type, x: num(raw.x, 0), y: num(raw.y, 0), params };
    if (raw.bypass === true) out.bypass = true;
    if (typeof raw.label === 'string' && raw.label) out.label = raw.label.slice(0, 80);
    if (raw.collapsed === true) out.collapsed = true;
    if (raw.showAdvanced === true) out.showAdvanced = true;
    if (raw.showAll === true) out.showAll = true;
    if (raw.keepQuality === true) out.keepQuality = true;
    if (Array.isArray(raw.pins)) {
      const pins = raw.pins.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 80).slice(0, 400);
      if (pins.length || raw.pins.length === 0) out.pins = pins;
    }
    if (top && typeof raw.frame === 'string' && safeId(raw.frame)) out.frame = raw.frame;
    if (top) {
      this.report.nodeCount++;
      this.report.nodeTypes[type] = (this.report.nodeTypes[type] ?? 0) + 1;
      if (type === 'custom-shader') this.report.hasShader = true;
    } else if (type === 'custom-shader') this.report.hasShader = true;
    return out;
  }

  /** The values set on a group for the settings it shows, each checked as the inner setting it stands for. */
  private exposedValues(id: string, raw: Record<string, unknown>, params: Record<string, unknown>): void {
    const rates = new Set<string>();
    for (const x of Array.isArray(params.exposed) ? (params.exposed as GroupExposed[]) : []) if (isObj(x) && typeof x.id === 'string') rates.add(rateKey(x.id));
    for (const key of Object.keys(raw)) {
      if (GROUP_KEYS.includes(key) || key === PROCESS_KEY || rates.has(key)) continue;
      if (BANNED_KEYS.has(key)) {
        this.budget.notes.push(key);
        continue;
      }
      const target = exposedTarget(params, key, this.registry);
      if (!target) {
        this.droppedKeys++;
        continue;
      }
      if (PERSONAL_PARAMS[target.type]?.includes(target.param)) continue;
      const v = this.param(id, key, target.def, raw[key], target.type);
      if (v === undefined) continue;
      params[key] = v; // kept even when it equals the default: the inner node may say something else
      const rate = raw[rateKey(key)];
      if (takesRate(target.def) && (rateParamDef(key, '') as { options: readonly { value: string }[] }).options.some((o) => o.value === rate)) params[rateKey(key)] = rate;
    }
  }

  private param(nodeId: string, key: string, p: ParamDef, v: unknown, _type: string): unknown {
    switch (p.type) {
      case 'assets': {
        const ids = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
        if (ids.length) {
          const names = ids.map((id) => this.opts.assetInfo?.(id)?.name ?? 'media').slice(0, 20);
          const kind = ids.length ? (this.opts.assetInfo?.(ids[0])?.kind ?? String(p.accept)) : String(p.accept);
          this.report.placeholders.push({ node: nodeId, param: key, names: names.map((n) => n.slice(0, 80)), kind });
        }
        return [];
      }
      case 'number':
        return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
      case 'bool':
        return typeof v === 'boolean' ? v : undefined;
      case 'string':
      case 'enum':
      case 'color':
      case 'device': {
        if (p.type === 'device') return ''; // a device id means nothing on another machine
        if (p.type === 'string' && p.remote) {
          if (typeof v === 'string' && v.trim()) this.liveDropped++; // a web address somebody else typed is never loaded by itself
          return '';
        }
        if (typeof v === 'string') {
          if (v.length > SHARE_LIMITS.maxString) throw new ShareError('The shared data contains a text that is too long.', 'too-large');
          return v;
        }
        // colors are sometimes arrays: copy them safely
        return p.type === 'color' ? safeClone(v, this.budget) : undefined;
      }
      default: {
        if (isLiveSource(v)) {
          this.liveDropped++;
          return undefined;
        }
        return safeClone(v, this.budget);
      }
    }
  }

  project(raw: unknown): ProjectSettings {
    return clampProject(raw);
  }
}

/** The default rate before 25: a saved project or share link that stores no fps was made at this. */
const LEGACY_FPS = 24;

/** Project settings with every number kept to a sane range (a file cannot ask for a 1e9-pixel canvas or NaN frames). */
export function clampProject(raw: unknown): ProjectSettings {
  const p = isObj(raw) ? raw : {};
  const d = DEFAULT_PROJECT;
  const clamp = (v: unknown, lo: number, hi: number, f: number) => Math.min(hi, Math.max(lo, num(v, f)));
  const out: ProjectSettings = {
    ...d,
    width: Math.round(clamp(p.width, 1, 16384, d.width)),
    height: Math.round(clamp(p.height, 1, 16384, d.height)),
    fps: clamp(p.fps, 1, 240, p.fps === undefined ? LEGACY_FPS : d.fps), // a file or link with no rate is from before the default became 25
    duration: clamp(p.duration, 0.01, 36000, d.duration),
    loop: typeof p.loop === 'boolean' ? p.loop : d.loop,
    lengthMode: p.lengthMode === 'absolute' ? 'absolute' : 'relative',
    referenceSide: clamp(p.referenceSide, 1, 16384, d.referenceSide),
  };
  // The master loop length: dropped when it is not a usable number. One equal to the
  // project length is kept: the length may be set by a Media Timeline that is fitted to this loop, and must not become the loop itself.
  if (p.loopLength !== undefined) {
    const v = clamp(p.loopLength, 0.01, 36000, out.duration);
    if (typeof p.loopLength === 'number' && Number.isFinite(p.loopLength)) out.loopLength = v;
  }
  if (p.loops !== undefined) {
    const n = Math.round(clamp(p.loops, 1, 100, 1));
    if (n > 1) out.loops = n;
  }
  if (p.showGameNodes === true) out.showGameNodes = true;
  if (p.fillScreen === true) out.fillScreen = true;
  if (p.keepGoing === true) out.keepGoing = true;
  if (p.precision === 'high') out.precision = 'high'; // any other value is dropped: absent already means 8-bit
  return out;
}

/** The note for wires removed because they closed a loop (shared by the share and project-file loaders). */
export const loopNote = (n: number): string => `${n} wire${n === 1 ? '' : 's'} that formed a loop ${n === 1 ? 'was' : 'were'} removed`;

/** Clean a graph for sending: media removed, defaults dropped (compact), results removed. */
export function prepareShare(graph: GraphDoc, registry: Reg, opts: CleanOptions = {}): { doc: SharedDoc; report: ShareReport } {
  return clean(graph, registry, { compact: true, ...opts }, true);
}

const WAY_IDS: ReadonlySet<string> = new Set(CONVERSIONS.flatMap((c) => c.ways.map((w) => w.id)));

/**
 * A Screen Touch from before the Screen Wall had a Touches output named the wall by its room, and rooms never travel. The wire it stood for
 * does: from the wall with that room, or (a look shared earlier, its rooms already gone) from the only wall there is.
 */
function wireOldTouches(raw: unknown[], nodes: NodeInstance[], edges: Edge[]): void {
  const old = new Map(raw.filter(isObj).map((n) => [n.id, isObj(n.params) ? n.params : {}]));
  const walls = nodes.filter((n) => n.type === 'screen-wall');
  for (const t of nodes) {
    if (t.type !== 'screen-touch' || edges.some((e) => e.to.node === t.id && e.to.port === 'touches')) continue;
    const room = old.get(t.id)?.room;
    const wall = room ? walls.find((w) => old.get(w.id)?.session === room) : walls.length === 1 ? walls[0] : undefined;
    if (!wall) continue;
    let id = `touches-${t.id}`.slice(0, 60);
    while (edges.some((e) => e.id === id)) id += '_';
    edges.push({ id, from: { node: wall.id, port: 'touches' }, to: { node: t.id, port: 'touches' } });
  }
}

function clean(raw: unknown, registry: Reg, opts: CleanOptions, sending: boolean): { doc: SharedDoc; report: ShareReport } {
  if (!isObj(raw)) throw new ShareError('This is not a shared graph (the root must be an object).');
  if (raw.schema !== 'rsmps/graph') throw new ShareError('This is not an RSMPS graph (missing "rsmps/graph").', 'format');
  if (raw.version !== 2) throw new ShareError(`Unsupported graph version ${String(raw.version)}; this app reads version 2.`, 'unsupported');
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) throw new ShareError('The shared graph is damaged (nodes or wires missing).', 'corrupt');
  if (raw.nodes.length > SHARE_LIMITS.maxNodes) throw new ShareError(`Too many nodes (${raw.nodes.length}; the limit is ${SHARE_LIMITS.maxNodes}).`, 'too-large');
  if (raw.edges.length > SHARE_LIMITS.maxEdges) throw new ShareError('Too many wires.', 'too-large');
  if (raw.nodes.length === 0) throw new ShareError('The shared graph has no nodes.', 'empty');

  const c = new Cleaner(registry, opts);
  const nodes: NodeInstance[] = [];
  const seen = new Set<string>();
  for (const n of raw.nodes) {
    const node = c.node(n, 0, true);
    if (!node) continue;
    if (seen.has(node.id)) {
      c.note('a node with a repeated id was removed');
      continue;
    }
    seen.add(node.id);
    nodes.push(node);
  }
  const edges: Edge[] = [];
  const edgeIds = new Set<string>();
  for (const e of raw.edges) {
    if (!isObj(e) || !isObj(e.from) || !isObj(e.to) || !safeId(e.id) || edgeIds.has(e.id)) {
      c.note('a damaged wire was removed');
      continue;
    }
    const f = e.from, t = e.to;
    if (!safeId(f.node) || !safeId(t.node) || typeof f.port !== 'string' || typeof t.port !== 'string' || f.port.length > 80 || t.port.length > 80 || BANNED_KEYS.has(f.port) || BANNED_KEYS.has(t.port)) {
      c.note('a damaged wire was removed');
      continue;
    }
    if (!seen.has(f.node) || !seen.has(t.node)) {
      c.note('a wire to a removed node was removed');
      continue;
    }
    edgeIds.add(e.id);
    // the way a wire converts (conversions.ts) travels with it, or a hand-made mask or per-pixel color would look different at the other end
    const way = typeof e.convert === 'string' && WAY_IDS.has(e.convert) ? { convert: e.convert } : {};
    edges.push({ id: e.id, from: { node: f.node, port: f.port }, to: { node: t.node, port: t.port }, ...way });
  }
  wireOldTouches(raw.nodes, nodes, edges);
  // A file from a stranger may hold a loop the editor would refuse (the engine would only report it): the wires that close it are removed.
  if (!sending) {
    const fixed = withoutIllegalCycles({ schema: 'rsmps/graph', version: 2, name: '', project: { ...DEFAULT_PROJECT }, nodes, edges, frames: [] }, registry);
    if (fixed.removed) {
      nodes.splice(0, nodes.length, ...fixed.graph.nodes);
      edges.splice(0, edges.length, ...fixed.graph.edges);
      c.note(loopNote(fixed.removed));
    }
  }
  const frames: FrameBox[] = [];
  if (Array.isArray(raw.frames)) {
    for (const f of raw.frames.slice(0, SHARE_LIMITS.maxFrames)) {
      if (isObj(f) && safeId(f.id)) frames.push({ id: f.id, label: typeof f.label === 'string' ? f.label.slice(0, 80) : '', color: typeof f.color === 'string' ? f.color.slice(0, 32) : '#888888', ...(f.collapsed === true ? { collapsed: true } : {}) });
    }
  }
  // Placeholders: a label on each emptied media node tells the receiver what to drop there.
  if (!sending && isObj(raw.share) && Array.isArray(raw.share.placeholders)) {
    for (const p of raw.share.placeholders.slice(0, 200)) {
      if (!isObj(p) || !safeId(p.node) || !seen.has(p.node) || typeof p.param !== 'string' || p.param.length > 80 || BANNED_KEYS.has(p.param)) continue;
      const names = (Array.isArray(p.names) ? p.names : []).filter((x): x is string => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 80));
      c.report.placeholders.push({ node: p.node, param: p.param, names, kind: typeof p.kind === 'string' ? p.kind.slice(0, 20) : 'any' });
    }
  }
  const placeholders = c.report.placeholders;
  if (!sending) {
    for (const n of nodes) {
      const ph = placeholders.find((p) => p.node === n.id);
      if (ph && !n.label) n.label = `Drop ${ph.names[0] && ph.names[0] !== 'media' ? ph.names[0] : `your ${ph.kind === 'any' ? 'media' : ph.kind}`} here`.slice(0, 60);
    }
  }
  const report = c.finish();
  const kind = readKind(sending ? (opts.kind ?? raw.kind) : raw.kind); // a game file's own mark (GraphDoc.kind) travels too
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'Shared look';
  // edition / madeWith travel with the look (small); a look from a newer edition is refused, like a project file
  const edition = typeof raw.edition === 'number' && Number.isInteger(raw.edition) && raw.edition >= 1 && raw.edition <= EDITION_MAX ? raw.edition : undefined;
  const madeWith = typeof raw.madeWith === 'string' && MADE_WITH_RE.test(raw.madeWith) ? raw.madeWith : undefined;
  if (!sending && edition !== undefined && edition > currentEdition()) throw new ShareError(`This was made in a newer version of RSMPS (${madeWith ?? 'unknown'}). Update the app to open it.`, 'unsupported');
  const doc: SharedDoc = {
    schema: 'rsmps/graph',
    version: 2,
    ...(edition !== undefined ? { edition } : {}),
    ...(sending ? { madeWith: APP_VERSION } : madeWith !== undefined ? { madeWith } : {}),
    name,
    project: c.project(raw.project),
    nodes,
    edges,
    ...(frames.length ? { frames } : {}),
    ...(kind ? { kind } : {}),
    ...(placeholders.length ? { share: { v: SHARE_VERSION, placeholders } } : {}),
  };
  return { doc, report };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* File                                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------------------ */

/** Text of a share file (a `.rsmps.json` graph without media; opens in any RSMPS version that reads graphs). */
export function shareFileText(graph: GraphDoc, registry: Reg, opts: CleanOptions = {}): { text: string; report: ShareReport } {
  const { doc, report } = clean(graph, registry, { ...opts, compact: false }, true);
  return { text: JSON.stringify(doc, null, 1), report };
}

/** Parse + sanitize the text of a share file (or any `.rsmps.json`). Never executes anything. */
export function parseShareText(text: string, registry: Reg): { graph: GraphDoc; report: ShareReport; kind?: ShareKind } {
  if (typeof text !== 'string') throw new ShareError('This is not a shared graph.');
  if (text.length > SHARE_LIMITS.maxJsonChars) throw new ShareError(`This file is too large to import as a shared look (${Math.round(text.length / 1024)} KB).`, 'too-large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ShareError('This is not a shared graph (it is not valid JSON).', 'corrupt');
  }
  return parseShared(raw, registry);
}

/** Sanitize already-parsed data (a file or a decoded link). */
export function parseShared(raw: unknown, registry: Reg): { graph: GraphDoc; report: ShareReport; kind?: ShareKind } {
  const { doc, report } = clean(raw, registry, {}, false);
  const { share: _share, ...graph } = doc;
  void _share;
  return { graph, report, ...(doc.kind ? { kind: doc.kind } : {}) };
}

/* ------------------------------------------------------------------------------------------------------------------------------ */
/* Link                                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------------------ */

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new ShareError('The link is damaged (unexpected characters).', 'corrupt');
  if (text.length % 4 === 1) throw new ShareError('The link is damaged (cut off).', 'corrupt');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw new ShareError('The link is damaged.', 'corrupt');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Inflate with a hard output cap, in small steps, so a compression bomb is stopped early. */
export function inflateLimited(data: Uint8Array, maxBytes: number = SHARE_LIMITS.maxJsonChars): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let failed: ShareError | null = null;
  const inf = new Inflate((chunk) => {
    total += chunk.length;
    if (total > maxBytes) {
      failed = new ShareError('The link expands to more data than is allowed.', 'too-large');
      return;
    }
    chunks.push(chunk);
  });
  try {
    for (let i = 0; i < data.length && !failed; i += SHARE_LIMITS.inflateStep) {
      inf.push(data.subarray(i, i + SHARE_LIMITS.inflateStep), i + SHARE_LIMITS.inflateStep >= data.length);
    }
  } catch {
    throw failed ?? new ShareError('The link is damaged (it cannot be unpacked).', 'corrupt');
  }
  if (failed) throw failed;
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export type LinkSize = 'ok' | 'warn' | 'too-large';

export interface EncodedLink {
  /** The base64url payload (without `g=`). */
  payload: string;
  /** `#g=...` */
  fragment: string;
  chars: number;
  size: LinkSize;
  report: ShareReport;
}

/** Encode a graph as a link payload. `size` says whether it is fine, long (warn) or too large for a link (offer the file). */
export function encodeShareLink(graph: GraphDoc, registry: Reg, opts: CleanOptions = {}): EncodedLink {
  const { doc, report } = prepareShare(graph, registry, opts);
  const json = JSON.stringify(doc);
  const payload = toBase64Url(deflateSync(enc.encode(json), { level: 9 }));
  const chars = payload.length;
  const size: LinkSize = chars > SHARE_LIMITS.maxFragmentChars ? 'too-large' : chars > SHARE_LIMITS.warnFragmentChars ? 'warn' : 'ok';
  return { payload, fragment: `#${SHARE_HASH_KEY}=${payload}`, chars, size, report };
}

/** The payload of a location hash (`#g=...`), or null when the hash is not a share link. */
export function readShareHash(hash: string): string | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  for (const part of h.split('&')) {
    if (part.startsWith(`${SHARE_HASH_KEY}=`)) return part.slice(SHARE_HASH_KEY.length + 1);
  }
  return null;
}

/** Decode and sanitize a payload. Throws ShareError with a readable message. */
export function decodeShareLink(payload: string, registry: Reg): { graph: GraphDoc; report: ShareReport; kind?: ShareKind } {
  if (!payload) throw new ShareError('The link has no data.', 'empty');
  if (payload.length > SHARE_LIMITS.maxFragmentChars * 2) throw new ShareError('The link is too large.', 'too-large');
  const bytes = fromBase64Url(payload);
  const raw = inflateLimited(bytes);
  let text: string;
  try {
    text = dec.decode(raw);
  } catch {
    throw new ShareError('The link is damaged (not text).', 'corrupt');
  }
  return parseShareText(text, registry);
}

/** The address with the share hash removed (for `history.replaceState` after the confirmation). */
export function withoutShareHash(url: string): string {
  const i = url.indexOf('#');
  if (i < 0) return url;
  const kept = url.slice(i + 1).split('&').filter((p) => !p.startsWith(`${SHARE_HASH_KEY}=`));
  return url.slice(0, i) + (kept.length ? `#${kept.join('&')}` : '');
}

/** One line for the confirmation: "12 nodes: Blur x2, Grain ...". */
export function shareSummary(report: ShareReport, title: (type: string) => string = (t) => t): string {
  const top = Object.entries(report.nodeTypes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
  const list = top.map(([t, n]) => (n > 1 ? `${title(t)} x${n}` : title(t))).join(', ');
  return `${report.nodeCount} node${report.nodeCount === 1 ? '' : 's'}${list ? `: ${list}` : ''}`;
}
