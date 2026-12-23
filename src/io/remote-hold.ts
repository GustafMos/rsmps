/**
 * Nodes that reach the internet when a project file somebody else made is opened.
 * A URL, Browser Source or Crowd Cameras node (or any node with a saved live source) would start loading from an address the sender
 * chose. So a file opens with those nodes switched off (`bypass`, which makes them do nothing), the user is told what they would
 * load, and only a yes switches exactly those nodes on again. Pure: no DOM, no storage.
 */
import type { Registry } from '../engine/define';
import type { GraphDoc, NodeInstance, ParamDef } from '../engine/types';
import { exposedTarget, isLiveSource } from './share';

/** One node that was switched off. `path` is the ids of the groups it sits in (outermost first). */
export interface HeldNode {
  id: string;
  path: string[];
  /** The node's name as the user sees it. */
  label: string;
  /** Where it would load from, in plain words (a host name, or a short description). */
  host: string;
}

const URL_RE = /https?:\/\/[^\s/"')]+/i;
const ADDRESS_RE = /^[\w.-]+(:\d+)?(\/\S*)?$/;

/** Host name of a web address typed in a node; null when the text holds no address (a CSS rule, say). */
export function hostOf(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const m = t.match(URL_RE);
  if (m) {
    try {
      return new URL(m[0]).host || null;
    } catch {
      return m[0].replace(/^https?:\/\//i, '');
    }
  }
  return ADDRESS_RE.test(t) ? t.slice(0, 60) : null;
}

/** Where this node would load from, or null when it loads nothing. */
function remoteHost(node: NodeInstance, registry: Pick<Registry, 'get'>): string | null {
  const def = registry.get(node.type);
  const declared = (def?.params ?? {}) as Record<string, ParamDef>;
  for (const [key, v] of Object.entries(node.params ?? {})) {
    // a setting shown on a group counts as the inner setting it stands for
    const p = declared[key] ?? (Array.isArray(node.params.exposed) ? exposedTarget(node.params, key, registry)?.def : undefined);
    if (p?.type === 'string' && (p as { remote?: true }).remote && typeof v === 'string') {
      const host = hostOf(v);
      if (host) return host;
    } else if (isLiveSource(v)) {
      const o = v as Record<string, unknown>;
      return (typeof o.url === 'string' && hostOf(o.url)) || (o.kind === 'camera' ? 'a camera' : o.kind === 'phone' ? 'a phone link' : 'a live link');
    }
  }
  return node.type === 'crowd-cameras' || node.type === 'screen-wall' ? (hostOf(String(node.params?.relay ?? '')) ?? (node.type === 'screen-wall' ? 'the screen-wall relay' : 'the crowd-camera relay')) : null;
}

function holdList(nodes: NodeInstance[], registry: Pick<Registry, 'get'>, path: string[], held: HeldNode[]): NodeInstance[] {
  return nodes.map((n) => {
    if (!n || typeof n !== 'object') return n;
    const inner = Array.isArray(n.params?.nodes) ? (n.params.nodes as NodeInstance[]) : null;
    const host = n.bypass ? null : remoteHost(n, registry); // a node the sender already switched off loads nothing
    let out = n;
    if (inner) {
      const nodes2 = holdList(inner, registry, [...path, n.id], held);
      if (nodes2.some((x, i) => x !== inner[i])) out = { ...out, params: { ...out.params, nodes: nodes2 } };
    }
    if (host) {
      held.push({ id: n.id, path, label: n.label || registry.get(n.type)?.title || n.type, host });
      out = { ...out, bypass: true };
    }
    return out;
  });
}

/** Switch off every node that would reach the internet. `held` is empty (and the graph unchanged) when there are none. */
export function holdRemoteNodes(graph: GraphDoc, registry: Pick<Registry, 'get'>): { graph: GraphDoc; held: HeldNode[] } {
  const held: HeldNode[] = [];
  const nodes = holdList(graph.nodes, registry, [], held);
  return { graph: held.length ? { ...graph, nodes } : graph, held };
}

/** Same for a saved node (a group record). */
export function holdRemoteInGroup(params: Record<string, unknown>, registry: Pick<Registry, 'get'>): { params: Record<string, unknown>; held: HeldNode[] } {
  const held: HeldNode[] = [];
  if (!Array.isArray(params.nodes)) return { params, held };
  const nodes = holdList(params.nodes as NodeInstance[], registry, [], held);
  return { params: held.length ? { ...params, nodes } : params, held };
}

function releaseList(nodes: NodeInstance[], held: readonly HeldNode[], path: string[]): NodeInstance[] {
  return nodes.map((n) => {
    if (!n || typeof n !== 'object') return n;
    let out = n;
    if (Array.isArray(n.params?.nodes) && held.some((h) => h.path[path.length] === n.id)) {
      out = { ...out, params: { ...out.params, nodes: releaseList(n.params.nodes as NodeInstance[], held, [...path, n.id]) } };
    }
    if (held.some((h) => h.id === n.id && h.path.length === path.length && h.path.every((p, i) => p === path[i]))) {
      const { bypass: _off, ...rest } = out;
      void _off;
      out = rest as NodeInstance;
    }
    return out;
  });
}

/** Switch exactly the held nodes back on. */
export function releaseHeld(graph: GraphDoc, held: readonly HeldNode[]): GraphDoc {
  return held.length ? { ...graph, nodes: releaseList(graph.nodes, held, []) } : graph;
}

/** "example.com (Stream In), alerts.site.com (Browser Source)" for a list of held nodes. */
export function describeHeld(held: readonly HeldNode[]): string {
  return held.map((h) => `${h.host} (${h.label})`).join(', ');
}
