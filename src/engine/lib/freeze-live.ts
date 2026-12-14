import type { Registry } from '../define';
import { upstream } from '../graph';
import type { GraphDoc } from '../types';

/**
 * Is the Picture of this Freeze into Points fed by a live camera? A live camera has no past to go back to, so "Freeze now" then catches the
 * frame the node is drawing (the node's hidden `catchTick`), instead of adding a moment of the clip. A node counts as live when it has a
 * live tick setting (Webcam, Phone Camera, Screen Capture, URL / Stream, World AR Camera...) and no recorded take. Same graph level only.
 */
export function isLiveFreeze(graph: GraphDoc, registry: Registry, freezeId: string): boolean {
  const edge = graph.edges.find((e) => e.to.node === freezeId && e.to.port === 'image');
  if (!edge) return false;
  for (const id of upstream(graph, edge.from.node)) {
    const n = graph.nodes.find((x) => x.id === id);
    const def = n && registry.get(n.type);
    if (!n || !def || !('liveTick' in def.params)) continue;
    if (n.type === 'world-ar' && n.params.take) continue; // a recorded take plays on the timeline like a clip
    return true;
  }
  return false;
}
