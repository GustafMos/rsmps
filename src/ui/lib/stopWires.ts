import { defOf } from '../../engine/group';
import { stopIndexOfPort } from '../../engine/lib/stop-pictures';
import type { Edge, NodeInstance } from '../../engine/types';
import { nodeDisplayName } from './nodeTitle';

/** What is wired into one stop row of a color list: the wire, the node it comes from and that node's name. */
export interface StopWire {
  edgeId: string;
  fromNode: string;
  /** "Media In photo.jpg", the name the source shows on the graph. */
  name: string;
}

/**
 * The wires on the stop rows of `nodeId`, by stop index (0-based). Presentation only: both the node face and the inspector use it to say
 * "picture from X" on the row and to unwire it.
 */
export function stopWires(nodes: readonly NodeInstance[], edges: readonly Edge[], nodeId: string, prefix: string, registry: { get(id: string): never | unknown }, assetName?: (id: string) => string | undefined): Map<number, StopWire> {
  const out = new Map<number, StopWire>();
  for (const e of edges) {
    if (e.to.node !== nodeId) continue;
    const k = stopIndexOfPort(e.to.port, prefix);
    if (k < 0) continue;
    const src = nodes.find((n) => n.id === e.from.node);
    out.set(k, { edgeId: e.id, fromNode: e.from.node, name: src ? nodeDisplayName(src, defOf(registry as never, src), assetName) : 'a node' });
  }
  return out;
}
