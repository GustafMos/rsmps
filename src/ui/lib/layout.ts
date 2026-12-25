/**
 * Deterministic node geometry. Node boxes have fixed row heights, so socket positions are
 * computed (not measured): wires can be drawn and updated without touching the DOM.
 */
import { hiddenByPart } from '../../engine/lib/part';
import { PARTS_PORT } from '../../engine/lib/part-port';
import { layerRowIndex } from './layerRows';
import { paramBundle, paramBundles, paramMotion, paramSocketPorts, paramSocketType, paramVisitor, type ParamBundle } from '../../engine/define';
import { paletteInputPort } from './sockets';
import { defOf } from '../../engine/group';
import { isAdvancedParam } from '../../engine/lib/advanced';
import { nodeViewStore } from '../store/nodeView';
import type { AnyNodeDef, Edge, GraphDoc, InputSchema, NodeInstance, OutputSchema, ParamDef, SocketType } from '../../engine/types';

export const NODE_W = 216;
export const HEAD_H = 30;
export const ROW_H = 26;
export const PAD_Y = 6;
export const SUMMARY_H = 22;
export const MAX_PARAM_ROWS = 6;
/** A color list with a dot on every stop (`stopSockets`): a caption, one row per stop and a last "+ add color" row. At least 36 tall so a thumb hits a row and its dot. */
export const STOP_ROW_H = 36;
export const STOPS_HEAD_H = 22;
export const stopsHeight = (count: number): number => STOPS_HEAD_H + (count + 1) * STOP_ROW_H;

export interface IoRow {
  kind: 'io';
  y: number;
  input?: { port: string; label: string; type: SocketType; multi?: boolean; required?: boolean; hint?: string };
  output?: { port: string; label: string; type: SocketType };
}
export interface ParamRow {
  kind: 'param';
  y: number;
  key: string;
  def: ParamDef;
  socket: SocketType | null;
  /** The wired bundle socket that drives this param (a vector wire on its X / Y / Z group), when there is one. */
  via?: string;
  /** A color list drawn as one row per stop, each with its own dot (`stopSockets`): how many stops, and the socket prefix. */
  stops?: { count: number; prefix: string };
}
/** A bundled param socket: one `vector` input for an X / Y / Z group of params. Only on the node while wired or with all rows shown. */
export interface BundleRow {
  kind: 'bundle';
  y: number;
  bundle: ParamBundle;
}
export interface LayersRow {
  kind: 'layers';
  y: number;
  port: string;
  type: SocketType;
  /** number of wires; the list has count + 1 rows (the last is the empty drop row) */
  count: number;
  /** layer-panel order: the last wire is the top row, and the drop row is above it */
  topFirst?: boolean;
  firstNote?: string;
  addLabel?: string;
  /** the input's name: a title row above the wires when there are some, or the text of the empty drop row ("+ Things to scatter") */
  label?: string;
}
export const LAYER_H = 24;
/** Height of a multi input's block on the node: a title row (only once something is wired), the wires, then the drop row. */
export const layersHeight = (count: number): number => (count > 0 ? count + 2 : 1) * LAYER_H;
/** Image and mask stacks are listed top layer first, like a layer panel; other types keep wire order. */
export const isLayerType = (t: SocketType) => t === 'image' || t === 'mask';
export interface HintRow {
  kind: 'hint';
  y: number;
}
export interface MoreRow {
  kind: 'more';
  y: number;
  count: number;
  expanded?: boolean;
}

/** Which params the node body shows: pinned ones, wired ones (always) and, when expanded, all. */
export interface BodyView {
  pinned?: string[];
  expanded: boolean;
  wired: string[];
  /** Show the bundle sockets even when they are not wired (a vector wire is being placed). */
  bundles?: boolean;
  /** Ports (`in:name` / `out:name`) with a wire: sockets a node hides while unused (`visibleIf` on an input or output) stay shown while wired. */
  wiredIo?: string[];
  /** Replacement row labels by `in:name` / `out:name` (what a wire drives, "Body 2 · box"). Presentation only. */
  labels?: Record<string, string>;
}
export interface KindRow {
  kind: 'kind';
  y: number;
}
/** The "Type" dropdown of a node that belongs to a convertible family (def.family). */
export interface FamilyRow {
  kind: 'family';
  y: number;
}
export type Row = IoRow | ParamRow | BundleRow | MoreRow | HintRow | LayersRow | KindRow | FamilyRow;
export const HINT_H = 56;

export interface NodeLayout {
  width: number;
  height: number;
  rows: Row[];
  summaryY: number | null;
  /** keys: `in:<port>` and `out:<port>`; positions relative to the node's top-left. */
  sockets: Record<string, { x: number; y: number }>;
}

/** Ports of nodes whose type is unknown, reconstructed from their wires so they keep them. */
export interface MissingPorts {
  inputs: string[];
  outputs: string[];
}

const cache = new WeakMap<NodeInstance, { def: AnyNodeDef | undefined; missing: string; collapsed: boolean; hint: boolean; counts: string; layout: NodeLayout }>();

export function visibleParams(def: AnyNodeDef, params: Record<string, unknown>, wiredInputs?: ReadonlySet<string>): [string, ParamDef][] {
  const out: [string, ParamDef][] = [];
  // `__wired` lets a setting stay listed while a wire drives it
  const seen = wiredInputs?.size ? { ...params, __wired: [...wiredInputs] } : params;
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    if (p.type === 'json' || key === 'liveTick' || (key === 'session' && p.type === 'string')) continue;
    // a setting a part holds is set there (lib/part.ts)
    if (hiddenByPart(def.id, key, p, params[key], wiredInputs, params)) continue;
    // (a setting with a wire of its own keeps its row)
    if (p.hideWhenWired && wiredInputs?.has(p.hideWhenWired) && !wiredInputs.has(key)) continue;
    if (p.showWhenWired && ![p.showWhenWired].flat().some((w) => wiredInputs?.has(w as string))) continue;
    try {
      if (p.visibleIf && !p.visibleIf(seen)) continue;
    } catch {
      /* a broken visibleIf must not break the UI */
    }
    out.push([key, p]);
  }
  return out;
}

export function layoutNode(node: NodeInstance, def: AnyNodeDef | undefined, missing?: MissingPorts, hint = false, counts: Record<string, number> = {}, view: BodyView = { expanded: false, wired: [] }): NodeLayout {
  const hasSummary = true;
  const countsKey = JSON.stringify(counts) + JSON.stringify(view);
  const missKey = missing ? missing.inputs.join(',') + '|' + missing.outputs.join(',') : '';
  const hit = cache.get(node);
  if (hit && hit.def === def && hit.missing === missKey && hit.collapsed === !!node.collapsed && hit.hint === hint && hit.counts === countsKey) return hit.layout;

  const sockets: NodeLayout['sockets'] = {};
  const rows: Row[] = [];
  let y = HEAD_H + PAD_Y;
  let summaryY: number | null = null;

  const inputs: { port: string; label: string; type: SocketType; multi?: boolean; required?: boolean; hint?: string; topFirst?: boolean; firstNote?: string; addLabel?: string }[] = [];
  const outputs: { port: string; label: string; type: SocketType }[] = [];
  if (def) {
    const wiredIo = new Set(view.wiredIo ?? []);
    // an input the Visitor wire drives needs no row of its own (all rows shown brings it back)
    const byVisitor = !view.expanded && wiredIo.has('in:visitor') && def.visitor ? def.visitor : null;
    const shown = (dir: 'in' | 'out', port: string, d: { visibleIf?: (p: Record<string, unknown>) => boolean }): boolean => {
      if (dir === 'in' && byVisitor && port in byVisitor && !wiredIo.has(`in:${port}`)) return false;
      if (!d.visibleIf || wiredIo.has(`${dir}:${port}`)) return true;
      try {
        return d.visibleIf({ ...node.params, ...(node.showAdvanced ? { __advanced: true } : {}), ...(view.expanded ? { __expanded: true } : {}), __pinned: view.pinned ?? [], __wired: [...wiredIo] });
      } catch {
        return true;
      }
    };
    const labelOf = (dir: 'in' | 'out', port: string, d: { label?: string }): string => {
      let own: string | null = null;
      try {
        own = def.portLabel?.(dir, port, node.params) ?? null;
      } catch { /* a broken label must not break the node */ }
      return view.labels?.[`${dir}:${port}`] ?? own ?? d.label ?? port;
    };
    // a stop's picture socket is the dot on its stop row, not a row of its own
    for (const [port, d] of Object.entries(def.inputs as InputSchema)) if (!d.stopOf && shown('in', port, d)) inputs.push({ port, label: labelOf('in', port, d), type: d.type, multi: !!d.multi, required: !!d.required, hint: (d as { hint?: string }).hint, topFirst: d.order === 'top-first', firstNote: d.firstNote, addLabel: d.addLabel });
    for (const [port, d] of Object.entries(def.outputs as OutputSchema)) if (shown('out', port, d)) outputs.push({ port, label: labelOf('out', port, d), type: d.type });
  } else if (missing) {
    for (const port of missing.inputs) inputs.push({ port, label: port, type: 'image' });
    for (const port of missing.outputs) outputs.push({ port, label: port, type: 'image' });
  }

  if (node.collapsed) {
    const cy = HEAD_H / 2;
    for (const i of inputs) sockets[`in:${i.port}`] = { x: 0, y: cy };
    for (const o of outputs) sockets[`out:${o.port}`] = { x: NODE_W, y: cy };
    if (def) for (const s of paramSocketPorts(def)) sockets[`in:${s.port}`] = { x: 0, y: cy };
    const layout = { width: NODE_W, height: HEAD_H, rows: [], summaryY: null, sockets };
    cache.set(node, { def, missing: missKey, collapsed: true, hint, counts: countsKey, layout });
    return layout;
  }

  const kindRow = !!def && def.category === 'output' && (def.params as Record<string, ParamDef>).kind?.type === 'enum';
  if (kindRow) {
    rows.push({ kind: 'kind', y });
    y += ROW_H + 2;
  }
  if (def?.family) {
    rows.push({ kind: 'family', y });
    y += ROW_H + 2;
  }
  // a multi input is not an io row: its name sits on its own block below (title + wires + drop row), next to its sockets
  const ioInputs = inputs.filter((i) => !i.multi);
  const n = Math.max(ioInputs.length, outputs.length);
  for (let i = 0; i < n; i++) {
    const row: IoRow = { kind: 'io', y, input: ioInputs[i], output: outputs[i] };
    if (row.input && !row.input.multi) sockets[`in:${row.input.port}`] = { x: 0, y: y + ROW_H / 2 };
    if (row.output) sockets[`out:${row.output.port}`] = { x: NODE_W, y: y + ROW_H / 2 };
    rows.push(row);
    y += ROW_H;
  }

  for (const i of inputs) {
    if (!i.multi) continue;
    const n = counts[i.port] ?? 0;
    rows.push({ kind: 'layers', y, port: i.port, type: i.type, count: n, topFirst: i.topFirst, firstNote: i.firstNote, addLabel: i.addLabel, label: i.label });
    const head = n > 0 ? LAYER_H : 0; // the title row, once something is wired
    const lead = head + (i.topFirst ? LAYER_H : 0); // top-first lists put the drop row above the top layer
    for (let k = 0; k < n; k++) sockets[`in:${i.port}#${k}`] = { x: 0, y: y + lead + layerRowIndex(k, n, !!i.topFirst) * LAYER_H + LAYER_H / 2 };
    sockets[`in:${i.port}`] = { x: 0, y: i.topFirst ? y + head + LAYER_H / 2 : y + head + n * LAYER_H + LAYER_H / 2 };
    y += layersHeight(n);
  }

  if (def) {
    const wiredSet = new Set(view.wired);
    // a color list with a wire on one of its stop rows always shows on the node
    const stopWired = new Set<string>();
    for (const k of view.wiredIo ?? []) {
      const of = k.startsWith('in:') ? (def.inputs as InputSchema)[k.slice(3)]?.stopOf : undefined;
      if (of) stopWired.add(of);
    }
    // an advanced setting has no row on the node while the Advanced settings box is unticked, unless it is wired or pinned
    const pinnedExplicit = new Set(view.pinned ?? def.defaultPins ?? []);
    // inputs count too: a setting may hide or show by what is wired into the node (Mix Material's Where)
    const wiredIn = (view.wiredIo ?? []).filter((k) => k.startsWith('in:')).map((k) => k.slice(3));
    const wiredAll = new Set([...Object.keys(counts).filter((k) => counts[k] > 0), ...view.wired, ...wiredIn, ...(view.wiredIo ?? []).filter((k) => k.startsWith('part:'))]);
    const params = visibleParams(def, node.params, wiredAll).filter(([k, p]) => !(kindRow && k === 'kind') && (node.showAdvanced || !isAdvancedParam(p) || wiredSet.has(k) || pinnedExplicit.has(k)));
    const pinnedSet = new Set(view.pinned ?? basicPins(def, node.params, node.showAdvanced, wiredAll));
    // settings only the Visitor wire drives take no row, so the node stays small
    const visitorB = paramVisitor(def);
    const visitorOn = !!visitorB && wiredIn.includes(visitorB.port);
    const onlyVisitor = (k: string) => visitorOn && !view.expanded && visitorB!.members.includes(k) && !wiredSet.has(k) && !paramBundles(def).some((b) => wiredSet.has(b.port) && b.members.includes(k));
    const shown = params.filter(([k]) => view.expanded || ((pinnedSet.has(k) || wiredSet.has(k) || stopWired.has(k)) && !onlyVisitor(k)));
    const hidden = params.filter(([k]) => !shown.some(([s]) => s === k));
    // Bundle sockets (one vector wire for an X / Y / Z group) take a row of their own right above their members, but only
    // while they are wired or every row is shown: an unused bundle costs the node nothing.
    const bundles = paramBundles(def);
    // the Motion socket takes a slim row like a bundle, right above Move X (it drives Move and Rotate together)
    const mo = paramMotion(def);
    const motionB: ParamBundle | null = mo ? { port: mo.port, stem: '', label: mo.label, members: [...mo.pos, ...mo.rot] } : null;
    const bundleShown = (b: ParamBundle) => wiredSet.has(b.port) || view.expanded || !!view.bundles || pinnedSet.has(b.port);
    const bundleRow = (b: ParamBundle) => {
      rows.push({ kind: 'bundle', y, bundle: b });
      sockets[`in:${b.port}`] = { x: 0, y: y + ROW_H / 2 };
      y += ROW_H;
    };
    const placed = new Set<string>();
    for (const [key, p] of params) {
      // above the first of its members (a bundle the user pinned, or one that is wired, shows even when no member has a row)
      if (motionB && !placed.has(motionB.port) && key === motionB.members[0] && bundleShown(motionB)) {
        bundleRow(motionB);
        placed.add(motionB.port);
      }
      const starts = bundles.find((b) => !placed.has(b.port) && b.members.includes(key));
      if (starts && bundleShown(starts)) {
        bundleRow(starts);
        placed.add(starts.port);
      }
      if (!shown.some(([s]) => s === key)) continue;
      const socket = paramSocketType(def, key);
      const via = wiredSet.has(key) ? undefined : [...bundles, ...(motionB ? [motionB] : [])].find((b) => wiredSet.has(b.port) && b.members.includes(key))?.port ?? (visitorOn && visitorB!.members.includes(key) ? visitorB!.port : undefined);
      const ss = p.type === 'palette' && p.stopSockets && !wiredSet.has(key) ? p.stopSockets : null;
      if (ss) {
        const list = node.params[key] ?? p.default;
        const count = Array.isArray(list) ? list.length : 0;
        rows.push({ kind: 'param', y, key, def: p, socket, stops: { count, prefix: ss.prefix } });
        if (socket) sockets[`in:${key}`] = { x: 0, y: y + STOPS_HEAD_H / 2 };
        for (let k = 0; k < Math.min(count, ss.max); k++) sockets[`in:${ss.prefix}${k + 1}`] = { x: 0, y: y + STOPS_HEAD_H + k * STOP_ROW_H + STOP_ROW_H / 2 };
        y += stopsHeight(count);
        continue;
      }
      rows.push({ kind: 'param', y, key, def: p, socket, ...(via ? { via } : {}) });
      if (socket) sockets[`in:${key}`] = { x: 0, y: y + ROW_H / 2 };
      y += ROW_H;
    }
    // a bundle whose first member is not on the node still shows while it is wired (or while a vector wire is being placed)
    for (const b of [...bundles, ...(motionB ? [motionB] : [])]) if (bundleShown(b) && !placed.has(b.port)) bundleRow(b);
    // hidden params that can be wired get a socket at the expander row (wired ones are never hidden)
    for (const [key] of hidden) if (paramSocketType(def, key)) sockets[`in:${key}`] = { x: 0, y: y + ROW_H / 2 };
    for (const b of [...bundles, ...(motionB ? [motionB] : [])]) if (!sockets[`in:${b.port}`]) sockets[`in:${b.port}`] = { x: 0, y: y + ROW_H / 2 };
    const extras = params.filter(([k]) => !pinnedSet.has(k) && !wiredSet.has(k) && !stopWired.has(k)).length;
    if (hidden.length > 0 || (view.expanded && extras > 0)) {
      rows.push({ kind: 'more', y, count: view.expanded ? extras : hidden.length, expanded: view.expanded });
      y += ROW_H;
    }
    if (hint) {
      rows.push({ kind: 'hint', y });
      y += HINT_H;
    }
    if (def.summary && hasSummary) {
      summaryY = y;
      y += SUMMARY_H;
    }
  }
  const layout: NodeLayout = { width: NODE_W, height: y + PAD_Y, rows, summaryY, sockets };
  cache.set(node, { def, missing: missKey, collapsed: false, hint, counts: countsKey, layout });
  return layout;
}

export function socketWorld(
  node: NodeInstance,
  layout: NodeLayout,
  dir: 'in' | 'out',
  port: string,
  offset?: { x: number; y: number },
  slot?: number,
): { x: number; y: number } {
  const s = (slot !== undefined ? layout.sockets[`${dir}:${port}#${slot}`] : undefined) ?? layout.sockets[`${dir}:${port}`] ?? { x: dir === 'in' ? 0 : layout.width, y: HEAD_H / 2 };
  return { x: node.x + s.x + (offset?.x ?? 0), y: node.y + s.y + (offset?.y ?? 0) };
}

/** Cubic bezier control offset shared by wires and the wire being dragged. */
export function wirePath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const dx = Math.max(48, Math.abs(b.x - a.x) * 0.5);
  return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
}

export function wirePoints(a: { x: number; y: number }, b: { x: number; y: number }, n = 20): { x: number; y: number }[] {
  const dx = Math.max(48, Math.abs(b.x - a.x) * 0.5);
  const c1 = { x: a.x + dx, y: a.y };
  const c2 = { x: b.x - dx, y: b.y };
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push({
      x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
    });
  }
  return pts;
}

const inboundCache = new WeakMap<Edge[], Map<string, string>>();
/** `port,port` list of wired input ports per node (memoised by edge-array identity). */
export function inboundSignature(edges: Edge[], nodeId: string): string {
  let m = inboundCache.get(edges);
  if (!m) {
    m = new Map();
    const tmp = new Map<string, string[]>();
    for (const e of edges) {
      const a = tmp.get(e.to.node) ?? [];
      a.push(e.to.port);
      tmp.set(e.to.node, a);
    }
    for (const [k, v] of tmp) m.set(k, v.join(','));
    inboundCache.set(edges, m);
  }
  return m.get(nodeId) ?? '';
}

const missingCache = new WeakMap<Edge[], Map<string, string>>();
/** Signature `in,in|out,out` of ports used by wires on a node (for missing-plugin nodes). */
export function portSignature(edges: Edge[], nodeId: string): string {
  let m = missingCache.get(edges);
  if (!m) {
    m = new Map();
    const ins = new Map<string, Set<string>>();
    const outs = new Map<string, Set<string>>();
    for (const e of edges) {
      (ins.get(e.to.node) ?? ins.set(e.to.node, new Set()).get(e.to.node)!).add(e.to.port);
      (outs.get(e.from.node) ?? outs.set(e.from.node, new Set()).get(e.from.node)!).add(e.from.port);
    }
    const ids = new Set([...ins.keys(), ...outs.keys()]);
    for (const id of ids) m.set(id, [...(ins.get(id) ?? [])].join(',') + '|' + [...(outs.get(id) ?? [])].join(','));
    missingCache.set(edges, m);
  }
  return m.get(nodeId) ?? '|';
}
export function parsePortSignature(sig: string): MissingPorts {
  const [a, b] = sig.split('|');
  return { inputs: a ? a.split(',') : [], outputs: b ? b.split(',') : [] };
}

/** Is `port` a param socket of the definition (a wireable param or a bundle), as opposed to an input? */
export const isParamPort = (def: AnyNodeDef, port: string): boolean => (port in def.params && !(port in def.inputs)) || !!paramBundle(def, port) || (!!paramMotion(def) && port === paramMotion(def)!.port);

/** Pins / expansion / wired params of a node, from the shared view store and the wires. */
export function bodyViewFor(def: AnyNodeDef, node: NodeInstance, edges: Edge[], nodes?: readonly NodeInstance[]): BodyView {
  const nodeId = node.id;
  const st = nodeViewStore.get();
  const wired = [...new Set(edges.filter((e) => e.to.node === nodeId && isParamPort(def, e.to.port)).map((e) => e.to.port))];
  // what the user turned on is saved in the project (node.pins / node.showAll); the older per-browser list and expansion still count for files that never had them
  return { pinned: bodyPins(def, node, st.pins[nodeId], st.near[nodeId]), expanded: node.showAll ?? !!st.expanded[nodeId], wired, bundles: st.bundles, wiredIo: wiredIoOf(def, nodeId, edges, nodes) };
}

/**
 * The explicit pin list for the body: the project's (`node.pins`), else the older per-browser list, plus inputs a dragged wire opened.
 * undefined = the basic set (the layout falls back to it).
 */
export function bodyPins(def: AnyNodeDef, node: NodeInstance, legacy: string[] | undefined, near: string[] | undefined): string[] | undefined {
  const base = node.pins ?? legacy;
  if (!near?.length) return base;
  return [...new Set([...(base ?? basicPins(def, node.params, node.showAdvanced)), ...near])];
}

/** `part:<type>` for each part node wired into a node, `in:port` / `out:port` of its wires, but only when the node has sockets that hide while unused or settings that go by a wire (otherwise empty, so layouts of other nodes stay as they were). */
export function wiredIoOf(def: AnyNodeDef, nodeId: string, edges: Edge[], nodes?: readonly NodeInstance[]): string[] {
  const hides = !!def.visitor || !!def.partOf || Object.values(def.inputs as InputSchema).some((d) => d.visibleIf) || Object.values(def.outputs as OutputSchema).some((d) => d.visibleIf)
    || Object.values(def.params as Record<string, ParamDef>).some((p) => p.hideWhenWired || p.showWhenWired);
  if (!hides) return [];
  const out = new Set<string>();
  for (const e of edges) {
    if (e.to.node === nodeId) out.add(`in:${e.to.port}`);
    if (e.from.node === nodeId) out.add(`out:${e.from.port}`);
    // which parts feed it: their settings are theirs (every part's output is `part`)
    if (e.to.node === nodeId && e.to.port === PARTS_PORT) {
      const from = nodes?.find((n) => n.id === e.from.node)?.type;
      if (from) out.add(`part:${from}`);
    }
  }
  return [...out].sort();
}

/** The basic set: which settings have a row and dot on the node face before the user opens more.
 * Inputs (picture, sound, ...) always keep their dots. Rule (when the node has no `defaultPins`): the main settings in order (not advanced,
 * not `wire: 'rare'`), up to 4 that can take a wire and up to 3 plain ones, at most 6 rows; `wire: 'basic'` is always in. */
/** Params currently pinned on the node body (explicit pins, else the default first rows). */
export function effectivePins(def: AnyNodeDef, node: NodeInstance): string[] {
  return node.pins ?? nodeViewStore.get().pins[node.id] ?? basicPins(def, node.params, node.showAdvanced);
}

export const BASIC_WIRED = 4;
export const BASIC_PLAIN = 3;
export const BASIC_ROWS = 6;

/** The settings in the node's basic set, in node order. */
export function basicPins(def: AnyNodeDef, params: Record<string, unknown>, showAdvanced?: boolean, wiredInputs?: ReadonlySet<string>): string[] {
  if (def.defaultPins) return [...def.defaultPins];
  const out: string[] = [];
  let wired = 0;
  let plain = 0;
  for (const [key, p] of visibleParams(def, params, wiredInputs)) {
    if (!showAdvanced && isAdvancedParam(p)) continue;
    const flag = (p as ParamDef).wire;
    if (flag === 'rare') continue;
    // a curve's dot does not count as one of the wired settings: a curve node keeps the same few rows on its face
    const isWireable = p.type !== 'curve' && paramSocketType(def, key) !== null;
    if (flag === 'basic') {
      out.push(key);
      if (isWireable) wired++;
      else plain++;
      continue;
    }
    if (out.length >= BASIC_ROWS) continue;
    if (isWireable ? wired >= BASIC_WIRED : plain >= BASIC_PLAIN) continue;
    out.push(key);
    if (isWireable) wired++;
    else plain++;
  }
  return out;
}


/** Wire count per multi input port. */
export function multiCounts(def: AnyNodeDef, edges: Edge[], nodeId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [port, d] of Object.entries(def.inputs as InputSchema)) if (d.multi) out[port] = edges.filter((e) => e.to.node === nodeId && e.to.port === port).length;
  return out;
}

export function layoutFor(graph: GraphDoc, node: NodeInstance, def: AnyNodeDef | undefined): NodeLayout {
  // group nodes (and the boundary of an open group) take their ports from their own params, not from the registered placeholder
  def = defOf({ get: () => def }, node) ?? def;
  const pp = def ? paletteInputPort(def) : null;
  const hint = !!pp && !graph.edges.some((e) => e.to.node === node.id && e.to.port === pp);
  return layoutNode(node, def, def ? undefined : parsePortSignature(portSignature(graph.edges, node.id)), hint, def ? multiCounts(def, graph.edges, node.id) : {}, def ? bodyViewFor(def, node, graph.edges, graph.nodes) : undefined);
}

export function nodeRect(graph: GraphDoc, node: NodeInstance, def: AnyNodeDef | undefined) {
  const l = layoutFor(graph, node, def);
  return { x: node.x, y: node.y, w: l.width, h: l.height };
}
