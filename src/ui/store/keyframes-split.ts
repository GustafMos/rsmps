/**
 * Keyframes split / merge. One Keyframes node holds up to 8 curves (one per setting the Key button animated); each curve feeds the
 * wire on its own output. Split gives every curve a node of its own; merge puts several nodes' curves back into one node. Every wire
 * is kept (the same edge, moved to the new output) so the picture does not change.
 * Curves share Repeats, Multiply, Add, At the end and the Position wire, so only nodes that agree on those can be merged.
 */
import { addNode } from '../../engine/graph';
import type { Registry } from '../../engine/define';
import { presetEaseInOut } from '../../engine/lib/util-curve';
import { MAX_CHANNELS } from '../../engine/nodes/math/keyframes.node';
import type { CurveValue, GraphDoc, NodeInstance } from '../../engine/types';
import { registerSplitMerge } from './split-merge';

const curveParam = (c: number) => (c <= 1 ? 'curve' : `curve${c}`);
const outPort = (c: number) => (c <= 1 ? 'value' : `value${c}`);
const channelsOf = (n: NodeInstance) => Math.min(MAX_CHANNELS, Math.max(1, Math.round(Number(n.params.channels) || 1)));
const curveOf = (n: NodeInstance, c: number): CurveValue => (n.params[curveParam(c)] as CurveValue | undefined) ?? presetEaseInOut();
const channelOfPort = (p: string) => (p === 'value' ? 1 : /^value(\d+)$/.test(p) ? Number(p.slice(5)) : 0);
const SHARED = ['repeat', 'scale', 'offset', 'loop'] as const;
const shared = (n: NodeInstance) => SHARED.map((k) => (n.params[k] === undefined ? '' : JSON.stringify(n.params[k]))).join('|');
const timeSource = (g: GraphDoc, id: string) => {
  const e = g.edges.find((x) => x.to.node === id && x.to.port === 'time');
  return e ? `${e.from.node}.${e.from.port}` : '';
};

export function splitKeyframes(g: GraphDoc, registry: Registry, nodeId: string): GraphDoc {
  const host = g.nodes.find((n) => n.id === nodeId);
  if (!host || host.type !== 'keyframes') return g;
  const count = channelsOf(host);
  if (count < 2) return g;
  let graph = g;
  const timeEdge = g.edges.find((e) => e.to.node === nodeId && e.to.port === 'time');
  const moved = new Map<number, string>(); // channel -> new node id
  for (let c = 2; c <= count; c++) {
    const params: Record<string, unknown> = { curve: curveOf(host, c), channels: 1 };
    for (const k of SHARED) if (host.params[k] !== undefined) params[k] = host.params[k];
    const made = addNode(graph, registry, 'keyframes', { x: host.x, y: host.y + (c - 1) * 230 }, params);
    graph = made.graph;
    graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === made.node.id && host.label ? { ...n, label: host.label } : n)) };
    moved.set(c, made.node.id);
    if (timeEdge) graph = { ...graph, edges: [...graph.edges, { id: `${timeEdge.id}_s${c}`, from: timeEdge.from, to: { node: made.node.id, port: 'time' } }] };
  }
  graph = {
    ...graph,
    // the wires keep their identity: only the end that used "Number N" now starts at the new node's "Number"
    edges: graph.edges.map((e) => {
      const c = e.from.node === nodeId ? channelOfPort(e.from.port) : 0;
      return c >= 2 && moved.has(c) ? { ...e, from: { node: moved.get(c)!, port: 'value' } } : e;
    }),
    nodes: graph.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      const params: Record<string, unknown> = { ...n.params, channels: 1 };
      for (let c = 2; c <= MAX_CHANNELS; c++) delete params[curveParam(c)];
      return { ...n, params };
    }),
  };
  return graph;
}

export function keyframesMergeBlocker(g: GraphDoc, nodes: NodeInstance[]): string | null {
  if (nodes.length < 2) return 'Pick two or more Keyframes nodes.';
  const total = nodes.reduce((s, n) => s + channelsOf(n), 0);
  if (total > MAX_CHANNELS) return `One Keyframes node holds ${MAX_CHANNELS} curves at most; these have ${total}.`;
  const first = nodes[0];
  if (nodes.some((n) => shared(n) !== shared(first))) return 'They use different Repeats, Multiply, Add or At the end settings. Make those the same first, so nothing changes.';
  if (nodes.some((n) => timeSource(g, n.id) !== timeSource(g, first.id))) return 'They have different Position wires. Wire the same one into each first, so nothing changes.';
  return null;
}

export function mergeKeyframes(g: GraphDoc, _registry: Registry, ids: string[]): GraphDoc {
  const nodes = ids.map((id) => g.nodes.find((n) => n.id === id)).filter((n): n is NodeInstance => !!n && n.type === 'keyframes');
  const why = keyframesMergeBlocker(g, nodes);
  if (why) throw new Error(why);
  const host = nodes[0];
  const params: Record<string, unknown> = { ...host.params };
  const port = new Map<string, string>(); // "node.port" -> host port
  let next = 0;
  for (const n of nodes) {
    for (let c = 1; c <= channelsOf(n); c++) {
      next++;
      params[curveParam(next)] = curveOf(n, c);
      port.set(`${n.id}.${outPort(c)}`, outPort(next));
    }
  }
  params.channels = next;
  const gone = new Set(nodes.slice(1).map((n) => n.id));
  return {
    ...g,
    nodes: g.nodes.filter((n) => !gone.has(n.id)).map((n) => (n.id === host.id ? { ...n, params } : n)),
    edges: g.edges
      .filter((e) => !gone.has(e.to.node))
      .map((e) => {
        const to = port.get(`${e.from.node}.${e.from.port}`);
        return to ? { ...e, from: { node: host.id, port: to } } : e;
      }),
  };
}

registerSplitMerge({
  type: 'keyframes',
  splitLabel: 'Split into one node per setting',
  mergeLabel: 'Merge keyframes',
  canSplit: (n) => channelsOf(n) >= 2,
  split: splitKeyframes,
  mergeBlocker: keyframesMergeBlocker,
  merge: mergeKeyframes,
});
