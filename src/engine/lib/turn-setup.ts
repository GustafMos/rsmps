/**
 * "Turn by scrolling": the one-step setup of Turning Discs on a web page. Everything is an ordinary wire:
 *
 *   Page Input  Section ──► Media Switcher Index ── Picture, Next ──► Turning Discs A, B
 *               Progress ─► Curve (rest, then turn) ────────────────► Turning Discs Progress
 *
 * A picture already wired into Picture A stays: then only the scrolling is added. Pure function on one graph level.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

/** A Turning Discs node whose Progress is still free. */
export const canTurnByScrolling = (g: GraphDoc, node: NodeInstance | undefined, registry: Registry): boolean =>
  node?.type === 'turning-discs' && !g.edges.some((e) => e.to.node === node.id && e.to.port === 'progress') && !!registry.get('page-input') && !!registry.get('media-pick') && !!registry.get('curve-remap');

/** The picture rests sharp for the first part of each section, then the cloud turns to the next. */
export const REST_THEN_TURN = { keys: [{ t: 0, v: 0, interp: 'linear' }, { t: 0.45, v: 0, interp: 'linear' }, { t: 1, v: 1, interp: 'linear' }] };

export function turnByScrolling(g: GraphDoc, registry: Registry, nodeId: string): { graph: GraphDoc; nodeId: string } {
  const node = g.nodes.find((n) => n.id === nodeId);
  if (!canTurnByScrolling(g, node, registry)) throw new Error('Select a Turning Discs node whose Progress is not wired yet.');
  const { x, y } = node!;
  let graph = g;
  const add = (type: string, dx: number, dy: number, params: Record<string, unknown> = {}): string => {
    const made = addNode(graph, registry, type, { x: x + dx, y: y + dy }, params);
    graph = made.graph;
    return made.node.id;
  };
  const page = add('page-input', -840, 120, { sections: 4, start: 0.3, restAt: 0.25 });
  const turn = add('curve-remap', -280, 240, { curve: REST_THEN_TURN });
  graph = connect(graph, registry, { node: page, port: 'progress' }, { node: turn, port: 'value' });
  graph = connect(graph, registry, { node: turn, port: 'value' }, { node: nodeId, port: 'progress' });
  if (!g.edges.some((e) => e.to.node === nodeId && (e.to.port === 'image' || e.to.port === 'next'))) {
    const list = add('media-pick', -560, 0);
    graph = connect(graph, registry, { node: page, port: 'section' }, { node: list, port: 'index' });
    graph = connect(graph, registry, { node: list, port: 'image' }, { node: nodeId, port: 'image' });
    graph = connect(graph, registry, { node: list, port: 'next' }, { node: nodeId, port: 'next' });
  }
  return { graph, nodeId };
}
