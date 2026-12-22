/**
 * The shortest outer loop in which every loop inside it fits (shown by a Repeat, a Loop Group and Project settings; see docs/ENGINE.md,
 * "Repeat / Loop Group timing"). Pure: it reads the wires and settings only, and costs one walk of what is upstream. Never call it per frame.
 */
import type { Registry } from '../define';
import { defOf, groupData, GROUP_IN, GROUP_OUT, GROUP_TYPE } from '../group';
import type { Edge, GraphDoc, NodeInstance } from '../types';
import { OWN_LOOP_PARAMS, cleanLoopValue, loopSettingsOf, LOOP_GROUP_KEYS, type LoopSettings } from './own-loop';
import { validLoopLength } from './clock';

export interface LoopFit {
  /** 'fits': all known loops inside fit. 'suggest': they line up every `seconds`. 'never': not within the field's range. 'unknown': none is known. */
  state: 'fits' | 'suggest' | 'never' | 'unknown';
  /** 'suggest': the outer Loop length to set. */
  seconds?: number;
  /** Loops left out because their length or speed is wired. */
  unknown: number;
}

/** The longest Loop length the project's field takes, and a Repeat's / Loop Group's. */
export const PROJECT_LOOP_MAX = 600;
export const OWN_LOOP_MAX = OWN_LOOP_PARAMS.length.max;

/** The settings that change when a loop starts over, by Repeat param name. */
const TIMING: readonly (keyof LoopSettings)[] = ['length', 'speed', 'keepRunning', 'holdLength'];
const GROUP_TIMING = Object.entries(LOOP_GROUP_KEYS).filter(([, key]) => TIMING.includes(key)).map(([group]) => group);

interface OwnLoop {
  settings: LoopSettings;
  wired: boolean;
}

interface Level {
  nodes: Map<string, NodeInstance>;
  inbound: Map<string, Edge[]>;
  prefix: string;
  /** Follow what is wired into the surrounding group's input `port`. */
  outer: (port: string) => void;
  /** Settings shown on the surrounding group and wired there: inner node id -> [inner param, follow the wire]. */
  shown: Map<string, [string, () => void][]>;
}

function levelOf(nodes: NodeInstance[], edges: Edge[], prefix: string, outer: Level['outer'], shown: Level['shown'] = new Map()): Level {
  const inbound = new Map<string, Edge[]>();
  for (const e of edges) {
    const list = inbound.get(e.to.node);
    if (list) list.push(e);
    else inbound.set(e.to.node, [e]);
  }
  return { nodes: new Map(nodes.map((n) => [n.id, n])), inbound, prefix, outer, shown };
}

const isLoopGroup = (n: NodeInstance) => n.type === GROUP_TYPE && n.params.kind === 'loop';
const isOwnLoop = (n: NodeInstance) => n.type === 'repeat' || isLoopGroup(n);

function settingsOf(n: NodeInstance): LoopSettings {
  if (n.type === GROUP_TYPE) return loopSettingsOf((k) => n.params[k]);
  const read = (key: keyof LoopSettings) => {
    const def: { default: unknown; absent?: unknown } = OWN_LOOP_PARAMS[key];
    return cleanLoopValue(key, n.params[key]) ?? def.absent ?? def.default;
  };
  return Object.fromEntries((Object.keys(OWN_LOOP_PARAMS) as (keyof LoopSettings)[]).map((k) => [k, read(k)])) as unknown as LoopSettings;
}

function timingWired(level: Level, n: NodeInstance): boolean {
  const ports: readonly string[] = n.type === GROUP_TYPE ? GROUP_TIMING : TIMING;
  return (level.inbound.get(n.id) ?? []).some((e) => ports.includes(e.to.port)) || (level.shown.get(n.id) ?? []).some(([param]) => ports.includes(param));
}

/** Walk upstream, stopping at the first own loop on each way (it answers for its own inside). */
function walker(found: OwnLoop[]) {
  const seen = new Set<string>();
  const once = (key: string) => !seen.has(key) && !!seen.add(key);
  const walk = (level: Level, id: string, port: string): void => {
    if (id === GROUP_IN) return level.outer(port);
    const n = level.nodes.get(id);
    if (!n) return;
    if (isOwnLoop(n) && !n.bypass) {
      if (once(level.prefix + id)) found.push({ settings: settingsOf(n), wired: timingWired(level, n) });
      return;
    }
    if (n.type === GROUP_TYPE && !n.bypass) return enter(level, n, port);
    if (!once(level.prefix + id)) return;
    for (const e of level.inbound.get(id) ?? []) walk(level, e.from.node, e.from.port);
    for (const [, follow] of level.shown.get(id) ?? []) follow();
  };
  /** Into a group from its output `port` (undefined: all of them); exposed values are the ones shown on the group. */
  const enter = (level: Level, g: NodeInstance, port: string | undefined): void => {
    if (!once(`${level.prefix}${g.id}:${port ?? '*'}`)) return;
    const data = groupData(g);
    const into = (p: string) => (level.inbound.get(g.id) ?? []).filter((e) => e.to.port === p);
    const follow = (p: string) => {
      for (const e of into(p)) walk(level, e.from.node, e.from.port);
      for (const [param, f] of level.shown.get(g.id) ?? []) if (param === p) f();
    };
    const values = new Map<string, Record<string, unknown>>();
    const shown: Level['shown'] = new Map();
    for (const x of data.exposed) {
      if (x.id in g.params) values.set(x.node, { ...values.get(x.node), [x.param]: g.params[x.id] });
      if (into(x.id).length) shown.set(x.node, [...(shown.get(x.node) ?? []), [x.param, () => follow(x.id)]]);
    }
    const nodes = data.nodes.map((n) => (values.has(n.id) ? { ...n, params: { ...n.params, ...values.get(n.id) } } : n));
    const inner = levelOf(nodes, data.edges, `${level.prefix}${g.id}/`, follow, shown);
    for (const e of data.edges) if (e.to.node === GROUP_OUT && (port === undefined || e.to.port === port)) walk(inner, e.from.node, e.from.port);
  };
  return { walk, enter };
}

/** `v` in whole hundredths, or null when it has more decimals. */
const hundredths = (v: number): number | null => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? Math.round(v * 100) : null);
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** A fraction [numerator, denominator] of whole numbers. */
type Ratio = [number, number];
const reduce = (n: number, d: number): Ratio => {
  const g = gcd(n, d) || 1;
  return [n / g, d / g];
};

/** How often a loop starts over, in seconds, as an exact fraction. */
function period(p: LoopSettings): Ratio | null {
  const length = hundredths(p.length);
  if (length === null || length <= 0) return null;
  if (p.holdLength) return reduce(length, 100);
  const speed = hundredths(p.speed);
  return speed ? reduce(length, speed) : null;
}

/** The longest an outer loop's content can be (3600 s at speed 16). */
const CONTENT_MAX = OWN_LOOP_MAX * OWN_LOOP_PARAMS.speed.max;

/** The least common multiple of the periods, or null when it is past anything an outer loop can cover. */
function together(periods: (Ratio | null)[]): Ratio | null {
  let lcm: Ratio | null = null;
  for (const p of periods) {
    if (!p) return null;
    lcm = lcm ? [(lcm[0] / gcd(lcm[0], p[0])) * p[0], gcd(lcm[1], p[1])] : p;
    if (lcm[0] / lcm[1] > CONTENT_MAX) return null;
  }
  return lcm;
}

/**
 * `outer`: the outer loop's Loop length, whether it holds it, its speed (1 for the project) and the field's maximum.
 * A held loop covers length * speed seconds of what is inside, an old one (and the project) covers length.
 */
function judge(found: OwnLoop[], outer: { length: number; speed: number; hold: boolean; max: number }): LoopFit | null {
  const known = found.filter((l) => !l.wired && !l.settings.keepRunning);
  const unknown = found.filter((l) => l.wired).length;
  if (!known.length) return unknown ? { state: 'unknown', unknown } : null;
  const lcm = together(known.map((l) => period(l.settings)));
  const speed = outer.hold ? hundredths(outer.speed) : 100;
  if (!lcm || !speed) return { state: 'never', unknown };
  const [n, d] = lcm;
  const length = hundredths(outer.length);
  if (length !== null && (length * speed * d) % (10000 * n) === 0) return { state: 'fits', unknown };
  // the Loop length must be n / d / speed, or a whole number of those, in whole hundredths
  let [h] = reduce(n * 10000, d * speed);
  h *= Math.max(1, Math.ceil((OWN_LOOP_PARAMS.length.min * 100) / h));
  return h <= outer.max * 100 ? { state: 'suggest', seconds: h / 100, unknown } : { state: 'never', unknown };
}

/** The nodes the project shows or sends out; with no wired output node, every node that feeds nothing. */
function projectRoots(graph: GraphDoc, registry: Pick<Registry, 'get'>): NodeInstance[] {
  const fed = new Set(graph.edges.map((e) => e.to.node));
  const outputs = graph.nodes.filter((n) => fed.has(n.id) && defOf(registry, n)?.category === 'output');
  if (outputs.length) return outputs;
  const feeds = new Set(graph.edges.map((e) => e.from.node));
  return graph.nodes.filter((n) => !feeds.has(n.id));
}

function compute(graph: GraphDoc, registry: Pick<Registry, 'get'>, outerId: string | null): LoopFit | null {
  const found: OwnLoop[] = [];
  const { walk, enter } = walker(found);
  const top = levelOf(graph.nodes, graph.edges, '', () => {});
  if (outerId === null) {
    for (const n of projectRoots(graph, registry)) walk(top, n.id, '');
    return judge(found, { length: validLoopLength(graph.project.loopLength) ?? graph.project.duration, speed: 1, hold: false, max: PROJECT_LOOP_MAX });
  }
  const outer = top.nodes.get(outerId);
  if (!outer || !isOwnLoop(outer) || outer.bypass) return null;
  const s = settingsOf(outer);
  // a wired Loop length cannot be set, a wired speed leaves the number to set unknown, and Keep running never starts over
  if (s.keepRunning || timingWired(top, outer)) return null;
  if (outer.type === GROUP_TYPE) enter(top, outer, undefined);
  else for (const e of top.inbound.get(outer.id) ?? []) if (e.to.port === 'image') walk(top, e.from.node, e.from.port);
  return judge(found, { length: s.length, speed: s.speed, hold: !!s.holdLength, max: OWN_LOOP_MAX });
}

const memo = new WeakMap<GraphDoc, Map<string, LoopFit | null>>();

/**
 * What to say about the loops inside `outerId` (a Repeat or Loop Group of this graph level), or inside the whole project (null).
 * Null: nothing to say (no loop inside, or `outerId` is not a loop that can be set). Memoised per document.
 */
export function fitLoops(graph: GraphDoc, registry: Pick<Registry, 'get'>, outerId: string | null): LoopFit | null {
  let byOuter = memo.get(graph);
  if (!byOuter) memo.set(graph, (byOuter = new Map()));
  const key = outerId ?? '';
  let fit = byOuter.get(key);
  if (fit === undefined) byOuter.set(key, (fit = compute(graph, registry, outerId)));
  return fit;
}
