/**
 * "Make it a node": the pure part. From a selection of nodes it lists every inner setting (which ones to pre-tick, what to call them) and
 * builds the group node in one step: `makeGroup` (ports from the wires that cross the selection), the chosen settings exposed under
 * their names, the Main / Advanced split, the colour stripe (a category), icon and "How to use". Pure, so the whole thing is one edit
 * (one undo step) and a test needs no browser.
 */
import type { Registry } from './define';
import { stableStringify } from './lib/stable-json';
import { defOf, exposeParam, isCategory, editExposed, groupData, groupProblem, GROUP_GUIDE_STEPS, GROUP_TEXT_MAX, GROUP_TYPE, isExposableParam, makeGroup, renameGroupPort } from './group';
import { isAdvancedParam } from './lib/advanced';
import { ONLY_KEYS } from './lib/only-affect';
import type { Category, GraphDoc, NodeInstance, ParamDef } from './types';
import { CATEGORIES } from './types';
import type { GroupGuide, GroupIcon } from './group';

/** One inner setting offered in the "Settings to show on the node" list. */
export interface SettingChoice {
  node: string;
  nodeLabel: string;
  param: string;
  label: string;
  def: ParamDef;
  /** Set to something other than its default by the user. */
  changed: boolean;
  /** A wire drives it (from inside or outside the selection): it cannot also be a setting on the node, the wire wins. */
  wired: boolean;
  /** Ticked when the sheet opens: changed and not wired. The "Only affect" channel switches stay unticked: they set up the part itself (red only), they are not a knob. */
  ticked: boolean;
  /** Starts in Advanced (the setting is an advanced one of its node). */
  advanced: boolean;
}

/** Same value? (deep: arrays, colours and other records compare by content). */
export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || stableStringify(a) === stableStringify(b);
}

/** A setting counts as changed when it has a stored value that differs from the definition's default. */
export function isChanged(p: ParamDef, value: unknown): boolean {
  if (value === undefined) return false;
  return !sameValue(value, (p as { default?: unknown }).default);
}

/** Every inner setting of the selected nodes, grouped by node (in selection order of the graph), with the pre-tick rule applied. */
export function settingChoices(graph: GraphDoc, registry: Pick<Registry, 'get'>, ids: readonly string[]): SettingChoice[] {
  const set = new Set(ids);
  const wired = new Set(graph.edges.filter((e) => set.has(e.to.node)).map((e) => `${e.to.node}\u0000${e.to.port}`));
  const out: SettingChoice[] = [];
  for (const n of graph.nodes) {
    if (!set.has(n.id)) continue;
    const def = defOf(registry, n);
    if (!def) continue;
    for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
      if (!isExposableParam(key, p)) continue;
      const isWired = wired.has(`${n.id}\u0000${key}`);
      const changed = isChanged(p, n.params[key]);
      out.push({ node: n.id, nodeLabel: n.label || def.title, param: key, label: p.label ?? key, def: p, changed, wired: isWired, ticked: changed && !isWired && !(ONLY_KEYS as readonly string[]).includes(key), advanced: isAdvancedParam(p) });
    }
  }
  return out;
}

/**
 * Names for the ticked settings: the setting's own label, or "<node label> <setting label>" when two ticked settings would share a name,
 * and a number after that when even that clashes (two Shift nodes). Cut to the label cap.
 */
export function settingNames(items: readonly { key: string; label: string; nodeLabel: string }[]): Map<string, string> {
  const lower = (s: string) => s.trim().toLowerCase();
  const count = new Map<string, number>();
  for (const i of items) count.set(lower(i.label), (count.get(lower(i.label)) ?? 0) + 1);
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const i of items) {
    let name = (count.get(lower(i.label)) ?? 0) > 1 ? `${i.nodeLabel} ${i.label}` : i.label;
    name = name.slice(0, GROUP_TEXT_MAX.label).trim();
    let n = 1;
    let candidate = name;
    while (used.has(lower(candidate))) {
      n++;
      const suffix = ` ${n}`;
      candidate = `${name.slice(0, GROUP_TEXT_MAX.label - suffix.length).trim()}${suffix}`;
    }
    used.add(lower(candidate));
    out.set(i.key, candidate);
  }
  return out;
}

export const settingKey = (c: { node: string; param: string }) => `${c.node}\u0000${c.param}`;

export interface MakeNodeSpec {
  title: string;
  /** The category of the node: its add-menu drawer and colour stripe. */
  category?: Category;
  icon?: GroupIcon;
  /** The "How to use" line (becomes the guide's `does` and the description) and up to GROUP_GUIDE_STEPS steps. */
  does?: string;
  steps?: string[];
  /** The settings to show, in order, with the name each gets and whether it sits behind Advanced settings. */
  settings: { node: string; param: string; label: string; advanced?: boolean }[];
  /** New names for the ports the wires made (port id -> name). */
  inputNames?: Record<string, string>;
  outputNames?: Record<string, string>;
}

/** The category to suggest for a selection: that of the node that gives the result (the last one that feeds nothing else inside). */
export function suggestCategory(graph: GraphDoc, registry: Pick<Registry, 'get'>, ids: readonly string[]): Category {
  const set = new Set(ids);
  const feeds = new Set(graph.edges.filter((e) => set.has(e.from.node) && set.has(e.to.node)).map((e) => e.from.node));
  const picked = graph.nodes.filter((n) => set.has(n.id));
  const sink = [...picked].reverse().find((n) => !feeds.has(n.id)) ?? picked[picked.length - 1];
  const cat = sink && defOf(registry, sink)?.category;
  return isCategory(cat) ? cat : 'math';
}

/** Why the selection cannot become a node, or null. */
export function makeNodeProblem(graph: GraphDoc, registry: Pick<Registry, 'get'>, ids: readonly string[]): string | null {
  if (ids.length < 2) return 'Select two or more nodes to make a node.';
  return groupProblem(graph, registry, ids);
}

/** The new group node replaces the selection in place; one pure step. Throws a readable Error when the selection cannot be grouped. */
export function makeNode(graph: GraphDoc, registry: Pick<Registry, 'get'>, ids: readonly string[], spec: MakeNodeSpec): { graph: GraphDoc; group: NodeInstance } {
  const title = spec.title.trim().slice(0, GROUP_TEXT_MAX.title) || 'My node';
  const made = makeGroup(graph, registry, ids, { title });
  let g = made.graph;
  const gid = made.group.id;
  for (const s of spec.settings) g = exposeParam(g, gid, s.node, s.param, registry, s.label.trim() || undefined);
  const node = () => g.nodes.find((n) => n.id === gid)!;
  const advanced: Record<string, boolean> = {};
  for (const x of groupData(node()).exposed) {
    const s = spec.settings.find((q) => q.node === x.node && q.param === x.param);
    if (s?.advanced) advanced[x.id] = true;
  }
  if (Object.keys(advanced).length) g = editExposed(g, gid, { advanced });
  for (const [id, name] of Object.entries(spec.inputNames ?? {})) if (name.trim()) g = renameGroupPort(g, gid, 'in', id, name);
  for (const [id, name] of Object.entries(spec.outputNames ?? {})) if (name.trim()) g = renameGroupPort(g, gid, 'out', id, name);
  const does = (spec.does ?? '').trim().slice(0, GROUP_TEXT_MAX.does);
  const steps = (spec.steps ?? []).map((t) => t.trim().slice(0, GROUP_TEXT_MAX.step)).filter(Boolean).slice(0, GROUP_GUIDE_STEPS);
  const guide: GroupGuide | undefined = does || steps.length ? { does, steps } : undefined;
  const extra: Record<string, unknown> = {};
  if (isCategory(spec.category)) extra.color = spec.category;
  if (spec.icon) extra.icon = spec.icon;
  if (does) extra.description = does;
  if (guide) extra.guide = guide;
  g = { ...g, nodes: g.nodes.map((n) => (n.id === gid && n.type === GROUP_TYPE ? { ...n, params: { ...n.params, ...extra } } : n)) };
  return { graph: g, group: node() };
}
