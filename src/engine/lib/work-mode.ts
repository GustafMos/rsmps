/**
 * Heavy nodes: the "best settings" copy of a graph for a High quality render, and the "will not keep up live" warnings of a Live project.
 * Pure (no UI, no GPU, no io). Contract: docs/ENGINE.md (Pending rules, "Heavy nodes"), `NodeDef.heavy`.
 *
 * Nothing here changes the user's project: `bestQualityGraph` returns a COPY, and nodes still only see what is wired into them.
 * A node with `keepQuality` is left as it is: its low quality is the look.
 */
import type { AnyNodeDef, GraphDoc, NodeInstance, ParamDef } from '../types';
import type { Registry } from '../define';
import { allNodePaths, defOf, nodeAtPath, updateNodeAtPath } from '../group';
import { isBackgroundCaching, processLabel, processResultOf, type ProcessStatus } from '../process';

export interface WorkModeNote {
  /** Full path id (`group/inner` inside groups). */
  nodeId: string;
  /** The node's name as the user sees it. */
  title: string;
  /** One plain sentence. */
  text: string;
}

/** The node's params with defaults filled in (what `heavy.*` receives). */
export function resolvedParams(def: AnyNodeDef, raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
    const v = raw?.[key];
    out[key] = v === undefined ? (p.absent !== undefined ? p.absent : p.default) : v;
  }
  return out;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** "Phone-friendly" for an enum value, "Ultra"... Falls back to the raw value. */
function valueLabel(p: ParamDef | undefined, v: unknown): string {
  if (p && p.type === 'enum') {
    const o = (p.options as readonly { value: string; label: string }[]).find((x) => x.value === v);
    if (o) return o.label;
  }
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  return String(v);
}

function titleOf(graph: GraphDoc, registry: Registry, id: string): string {
  return processLabel(graph, registry, id);
}

/** What `heavy.best` would change on one node: the params that really differ, with plain before/after text. Empty when nothing. */
export function bestChanges(node: Pick<NodeInstance, 'params' | 'type'>, def: AnyNodeDef | undefined): { patch: Record<string, unknown>; texts: string[] } {
  const empty = { patch: {}, texts: [] as string[] };
  if (!def?.heavy?.best) return empty;
  const params = resolvedParams(def, node.params);
  let want: Partial<Record<string, unknown>>;
  try {
    want = def.heavy.best(params as never) ?? {};
  } catch {
    return empty;
  }
  const patch: Record<string, unknown> = {};
  const texts: string[] = [];
  const defs = def.params as Record<string, ParamDef>;
  for (const [k, v] of Object.entries(want)) {
    if (v === undefined || same(params[k], v)) continue;
    patch[k] = v;
    const label = defs[k]?.label ?? k;
    texts.push(`${label}: ${valueLabel(defs[k], params[k])} → ${valueLabel(defs[k], v)}`);
  }
  return { patch, texts };
}

/** A node whose `heavy.best` would change something. */
interface Raisable {
  id: string;
  node: NodeInstance;
  patch: Record<string, unknown>;
  texts: string[];
}

/**
 * Every node `heavy.best` would change, kept ones included. Bypassed nodes are skipped. Goes into groups (a Repeat's inside is a group
 * too). `only`: look at these path ids and no others.
 */
function raisableNodes(graph: GraphDoc, registry: Registry, only?: ReadonlySet<string>): Raisable[] {
  const out: Raisable[] = [];
  for (const id of allNodePaths(graph)) {
    if (only && !only.has(id)) continue;
    const node = nodeAtPath(graph, id);
    if (!node || node.bypass) continue;
    // A node inside a bypassed group does not run either.
    if (id.includes('/') && insideBypassed(graph, id)) continue;
    const { patch, texts } = bestChanges(node, defOf(registry, node));
    if (texts.length) out.push({ id, node, patch, texts });
  }
  return out;
}

const noteOf = (graph: GraphDoc, registry: Registry, r: Raisable): WorkModeNote => ({ nodeId: r.id, title: titleOf(graph, registry, r.id), text: r.texts.join(', ') });

/**
 * A copy of `graph` where every node's `heavy.best(params)` is merged into its params, only where it changes something.
 * Bypassed and kept (`keepQuality`) nodes are skipped. `changes` lists what was raised, in plain words.
 */
export function bestQualityGraph(graph: GraphDoc, registry: Registry): { graph: GraphDoc; changes: WorkModeNote[] } {
  let out = graph;
  const changes: WorkModeNote[] = [];
  for (const r of raisableNodes(graph, registry)) {
    if (r.node.keepQuality) continue;
    out = updateNodeAtPath(out, r.id, (n) => ({ ...n, params: { ...n.params, ...r.patch } }));
    changes.push(noteOf(graph, registry, r));
  }
  return { graph: out, changes };
}

/** What a High quality render could raise, with the nodes the user keeps as they are (`keep`): the tick list. `only` as in `raisableNodes`. */
export function bestQualityChoices(graph: GraphDoc, registry: Registry, only?: ReadonlySet<string>): (WorkModeNote & { keep: boolean })[] {
  return raisableNodes(graph, registry, only).map((r) => ({ ...noteOf(graph, registry, r), keep: !!r.node.keepQuality }));
}

function insideBypassed(graph: GraphDoc, id: string): boolean {
  const parts = id.split('/');
  for (let i = 1; i < parts.length; i++) {
    const g = nodeAtPath(graph, parts.slice(0, i).join('/'));
    if (g?.bypass) return true;
  }
  return false;
}

/**
 * Live projects: which nodes will not keep up live. Per node its `heavy.liveWarning`, plus one generic rule: a node with a process
 * (`required` not 'never') whose result is not done says it needs that process finished first.
 * `statusOf` answers the process state of a node by path id (`Engine.processStatus`); without it the stored handle is only checked for presence.
 */
export function liveWarnings(
  graph: GraphDoc,
  registry: Registry,
  statusOf?: (nodeId: string) => ProcessStatus | null,
): WorkModeNote[] {
  const out: WorkModeNote[] = [];
  for (const id of allNodePaths(graph)) {
    const node = nodeAtPath(graph, id);
    if (!node || node.bypass) continue;
    if (id.includes('/') && insideBypassed(graph, id)) continue;
    const def = defOf(registry, node);
    if (!def) continue;
    const note = liveNote(node, def, statusOf ? statusOf(id) : undefined);
    if (note) out.push({ nodeId: id, title: titleOf(graph, registry, id), text: note });
  }
  return out;
}

/** The live warning of one node (what the node face and inspector show), or null. */
export function liveNote(node: Pick<NodeInstance, 'params' | 'type' | 'bypass'>, def: AnyNodeDef, status?: ProcessStatus | null): string | null {
  if (node.bypass) return null;
  // Being cached in the background: the node is not running live, so there is nothing to warn about.
  if (isBackgroundCaching(status)) return null;
  let cached = false;
  let processNote: string | null = null;
  if (def.process) {
    // With no live status, a stored handle counts as cached (the app passes the real status).
    cached = status ? status.state === 'done' : !!processResultOf(node, def);
    const req = def.process.required ?? 'always';
    // (`needsWire` with nothing wired: the app has no status for it, and there is nothing to finish)
    if (req !== 'never' && !cached && !(def.process.needsWire && status === null) && (!def.process.applies || def.process.applies(node.params ?? {}))) processNote = `Needs “${def.process.title}” finished first to run live.`;
  }
  let own: string | null = null;
  if (def.heavy?.liveWarning) {
    try {
      own = def.heavy.liveWarning(resolvedParams(def, node.params) as never, { cached });
    } catch {
      own = null;
    }
  }
  return own ?? processNote;
}

/** Plain sentence for the inspector in a Render project: what the final High quality render uses for this node, or null. */
export function bestNote(node: Pick<NodeInstance, 'params' | 'type' | 'bypass' | 'keepQuality'>, def: AnyNodeDef | undefined): string | null {
  if (node.bypass || node.keepQuality) return null;
  const { texts } = bestChanges(node, def);
  if (!texts.length) return null;
  return `Final High quality render uses: ${texts.map((t) => t.replace(/^(.*?): .* → (.*)$/, '$1 $2')).join(', ')}.`;
}
