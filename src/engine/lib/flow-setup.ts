/**
 * "Flow through this picture": a one-step setup that turns a picture into a glowing dot portrait with a never-ending flow of glowing
 * points running down through it: points are born across the picture (more on its bright parts), fall, slow down and gather on the
 * bright parts and bright outlines, and leave at the bottom. Everything is an ordinary visible wire:
 *
 *   picture ─► Gradient Map (dark red, orange, yellow) ─► To Points (every pixel, dense) ─► Draw Points (dots) ────────┐
 *      │                                                                                                              │
 *      ├──► To Points (Brighter parts more) ─► Simulate Points ─► Draw Points (glow) ─────────────────────────────────├─► Stack Layers
 *      └──────────────────────────────────────► (Slow down on picture, same picture)                                  │
 *                                                       Color (black), the bottom layer ───────────────────────────────┘
 *
 * What the picture fed before (an Output, say) now comes from the Stack Layers. Pure function on one graph level (the editor runs it as
 * ONE undo step). If the picture already feeds a Simulate Points through Slow down on picture, nothing is added twice.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';
import { moveOutgoing } from './boolean-setup';

/** Pictures that offer the setup: any node with an Image output. */
export const canFlowThroughPicture = (node: NodeInstance | undefined, registry: Registry): boolean => {
  if (!node) return false;
  const def = defOf(registry, node);
  return !!def?.outputs.image && ['simulate-points', 'to-points', 'draw-points', 'stack', 'gradient-map', 'camera', 'color'].every((t) => !!registry.get(t));
};

/** The Simulate Points that already flows through this picture, if there is one. */
export function flowOf(g: GraphDoc, picId: string): NodeInstance | null {
  const wire = g.edges.find((e) => e.from.node === picId && e.to.port === 'slow' && g.nodes.find((n) => n.id === e.to.node)?.type === 'simulate-points');
  return (wire && g.nodes.find((n) => n.id === wire.to.node)) || null;
}

/** Settings of the flow: born across the picture, falling gently, held back on the bright parts (the picture is wired into Slow down). */
export const FLOW_SETTINGS = {
  born: 'rate',
  rate: 40000,
  life: 4,
  lifeSpread: 0.3,
  speed: 0,
  randomSpeed: 0.05,
  maxPoints: 170000,
  inherit: false,
  color: [1, 0.72, 0.28, 1],
  size: 0.012,
  gravity: 1.5,
  drag: 1,
  swirl: 0.4,
  swirlSize: 0.5,
  slowHold: 0.85,
  leaveEdge: true,
  flowing: true,
  floorOn: false,
} as const;

export function flowThroughPicture(g: GraphDoc, registry: Registry, picId: string): { graph: GraphDoc; stackId: string; created: boolean } {
  const pic = g.nodes.find((n) => n.id === picId);
  if (!pic || !canFlowThroughPicture(pic, registry)) throw new Error('Select a picture (a Text, Shape, Image or any node that makes a picture) to flow through.');
  const have = flowOf(g, picId);
  if (have) {
    const draw = g.edges.find((e) => e.from.node === have.id && g.nodes.find((n) => n.id === e.to.node)?.type === 'draw-points');
    const stack = draw && g.edges.find((e) => e.from.node === draw.to.node && g.nodes.find((n) => n.id === e.to.node)?.type === 'stack');
    return { graph: g, stackId: stack?.to.node ?? have.id, created: false };
  }
  const x = pic.x + 340;
  const y = pic.y;
  // layer 1: the portrait as glowing dots, coloured dark red to yellow by its brightness
  const warm = addNode(g, registry, 'gradient-map', { x, y: y + 330 }, { palette: [[0.02, 0.0, 0.0], [0.3, 0.06, 0.0], [0.75, 0.3, 0.03], [0.98, 0.62, 0.15]] });
  const grid = addNode(warm.graph, registry, 'to-points', { x: x + 340, y: y + 330 }, { from: 'picture', places: 'all', step: 8 });
  const dotsDraw = addNode(grid.graph, registry, 'draw-points', { x: x + 680, y: y + 330 }, { look: 'round', size: 0.3, glow: 0.25 });
  // layer 2: the flow
  const born = addNode(dotsDraw.graph, registry, 'to-points', { x, y }, { from: 'picture', places: 'bright', step: 0 });
  const sim = addNode(born.graph, registry, 'simulate-points', { x: x + 340, y }, { ...FLOW_SETTINGS, color: [...FLOW_SETTINGS.color] });
  const flowDraw = addNode(sim.graph, registry, 'draw-points', { x: x + 680, y }, { look: 'round', size: 0.8, glow: 0.5 });
  // one flat camera in front, framing the picture plane (4 units wide at z = 0, like To Points), shared by both Draw Points
  const { width: pw, height: ph } = g.project;
  const cam = addNode(flowDraw.graph, registry, 'camera', { x: x + 340, y: y + 560 }, { projection: 'orthographic', rig: 'free', posX: 0, posY: 0, posZ: -10, targetX: 0, targetY: 0, targetZ: 0, orthoSize: Math.round(4 * Math.min(1, ph / pw) * 1000) / 1000 });
  const black = addNode(cam.graph, registry, 'color', { x: x + 1020, y: y + 560 }, { color: [0, 0, 0, 1] });
  const stack = addNode(black.graph, registry, 'stack', { x: x + 1020, y: y + 200 }, {});
  // what the picture fed before now comes from the stack (done before the new wires from the picture exist)
  let next = moveOutgoing(stack.graph, picId, 'image', stack.node.id, 'image', new Set([stack.node.id, warm.node.id, born.node.id, sim.node.id]));
  const c = (a: string, ap: string, b: string, bp: string) => (next = connect(next, registry, { node: a, port: ap }, { node: b, port: bp }));
  c(picId, 'image', warm.node.id, 'image');
  c(warm.node.id, 'image', grid.node.id, 'picture');
  c(grid.node.id, 'points', dotsDraw.node.id, 'points');
  c(cam.node.id, 'camera', dotsDraw.node.id, 'camera');
  c(picId, 'image', born.node.id, 'picture');
  c(born.node.id, 'points', sim.node.id, 'points');
  c(picId, 'image', sim.node.id, 'slow');
  c(sim.node.id, 'points', flowDraw.node.id, 'points');
  c(cam.node.id, 'camera', flowDraw.node.id, 'camera');
  // Stack Layers draws the FIRST wire as the bottom layer: black, then the dot portrait, then the flow
  c(black.node.id, 'color', stack.node.id, 'images');
  c(dotsDraw.node.id, 'image', stack.node.id, 'images');
  c(flowDraw.node.id, 'image', stack.node.id, 'images');
  return { graph: next, stackId: stack.node.id, created: true };
}
