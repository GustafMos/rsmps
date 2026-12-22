/**
 * "Show room as points": the one-step setup of Camera Tracker's Room points. It adds a Draw Points, with the Camera Tracker's Room points wired
 * into its Points and the Camera Tracker's Camera wired into its Camera, so the tracked spots show as dots that stay stuck to the room.
 * Real, visible wires (nothing implicit). Pure functions on one graph level; the editor runs them as ONE undo step.
 * Done already (a Draw Points fed by this node's Room points): nothing is added and that node is returned.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const canShowRoomPoints = (node: NodeInstance | undefined, registry: Registry): boolean => !!node && node.type === 'track-camera' && !!registry.get('draw-points');

/** The Draw Points already fed by this Camera Tracker's Room points, or null. */
export function roomPointsDrawer(g: GraphDoc, trackId: string): NodeInstance | null {
  for (const e of g.edges) {
    if (e.from.node === trackId && e.from.port === 'points' && e.to.port === 'points') {
      const n = g.nodes.find((x) => x.id === e.to.node && x.type === 'draw-points');
      if (n) return n;
    }
  }
  return null;
}

export function showRoomAsPoints(g: GraphDoc, registry: Registry, trackId: string): { graph: GraphDoc; drawId: string; created: boolean } {
  const track = g.nodes.find((n) => n.id === trackId);
  if (!track || !canShowRoomPoints(track, registry)) throw new Error('Room points need a Camera Tracker.');
  const have = roomPointsDrawer(g, trackId);
  if (have) return { graph: g, drawId: have.id, created: false };
  const made = addNode(g, registry, 'draw-points', { x: track.x + 320, y: track.y + 200 }, {});
  let next = connect(made.graph, registry, { node: trackId, port: 'points' }, { node: made.node.id, port: 'points' });
  next = connect(next, registry, { node: trackId, port: 'camera' }, { node: made.node.id, port: 'camera' });
  return { graph: next, drawId: made.node.id, created: true };
}
