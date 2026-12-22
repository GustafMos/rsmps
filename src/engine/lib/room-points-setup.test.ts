import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { canShowRoomPoints, roomPointsDrawer, showRoomAsPoints } from './room-points-setup';

const registry = new Registry();
registerBuiltins(registry);

describe('Show room as points setup', () => {
  const t = addNode(createGraph('t'), registry, 'track-camera', { x: 0, y: 0 });
  it('is offered on Camera Tracker only', () => {
    expect(canShowRoomPoints(t.node, registry)).toBe(true);
    const o = addNode(t.graph, registry, 'object-3d');
    expect(canShowRoomPoints(o.node, registry)).toBe(false);
  });
  it('adds a Draw Points wired to Room points and the camera; twice adds nothing', () => {
    const r = showRoomAsPoints(t.graph, registry, t.node.id);
    expect(r.created).toBe(true);
    const wires = r.graph.edges.map((e) => `${e.from.node === t.node.id ? 'track' : '?'}.${e.from.port}>${r.graph.nodes.find((n) => n.id === e.to.node)!.type}.${e.to.port}`).sort();
    expect(wires).toEqual(['track.camera>draw-points.camera', 'track.points>draw-points.points']);
    expect(roomPointsDrawer(r.graph, t.node.id)!.id).toBe(r.drawId);
    const again = showRoomAsPoints(r.graph, registry, t.node.id);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(r.graph);
  });
});
