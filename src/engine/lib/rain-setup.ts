/**
 * "Rain onto this picture": a one-step setup that makes glowing points fall from the top edges of a picture's shape, land on its
 * upward-facing edges, slow down and gather there, spill off and leave at the bottom of the picture. Everything is an ordinary visible wire:
 *
 *   picture ─► To Points (Top edges) ─► Simulate Points ─► Draw Points (glowing squares) ───────────┐
 *      │                                  ▲ Bump into picture (wired from the same picture)        │
 *      └──► To Points (Every pixel) ─► Draw Points (dots) ─► Gradient Map (orange to yellow) ──────├─► Stack Layers
 *                                                             Color (black), the bottom layer ─────┘
 *
 * Pure function on one graph level (the editor runs it as ONE undo step and shows the Stack Layers node). If the picture already feeds a
 * Simulate Points through Bump into picture, nothing is added twice.
 */
import type { Registry } from '../define';
import { defOf } from '../group';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

/** Pictures that offer the setup: any node with an Image output that is not itself part of a points chain. */
export const canRainOnPicture = (node: NodeInstance | undefined, registry: Registry): boolean => {
  if (!node) return false;
  const def = defOf(registry, node);
  return !!def?.outputs.image && !!registry.get('simulate-points') && !!registry.get('to-points') && !!registry.get('draw-points') && !!registry.get('stack');
};

/** The Simulate Points node that already bumps into this picture, if there is one. */
export function rainOf(g: GraphDoc, picId: string): NodeInstance | null {
  const wire = g.edges.find((e) => e.from.node === picId && e.to.port === 'collide' && g.nodes.find((n) => n.id === e.to.node)?.type === 'simulate-points');
  return (wire && g.nodes.find((n) => n.id === wire.to.node)) || null;
}

/** Settings of the rain: the look of the reference (glowing orange squares, slowly gathering and spilling). */
export const RAIN_SETTINGS = {
  born: 'rate',
  rate: 20000,
  life: 4,
  lifeSpread: 0.3,
  speed: 0,
  randomSpeed: 0.3,
  maxPoints: 120000,
  inherit: false,
  color: [1, 0.55, 0.12, 1],
  size: 0.026,
  gravity: 2.5,
  drag: 0.5,
  swirl: 0.5,
  swirlSize: 0.8,
  floorOn: false,
  grip: 0.5,
  thickness: 0.03,
  leaveEdge: true,
  flowing: true,
} as const;

export function rainOnPicture(g: GraphDoc, registry: Registry, picId: string): { graph: GraphDoc; stackId: string; created: boolean } {
  const pic = g.nodes.find((n) => n.id === picId);
  if (!pic || !canRainOnPicture(pic, registry)) throw new Error('Select a picture (a Text, Shape, Image or any node that makes a picture) to rain onto.');
  const have = rainOf(g, picId);
  if (have) {
    const draw = g.edges.find((e) => e.from.node === have.id && g.nodes.find((n) => n.id === e.to.node)?.type === 'draw-points');
    const stack = draw && g.edges.find((e) => e.from.node === draw.to.node && g.nodes.find((n) => n.id === e.to.node)?.type === 'stack');
    return { graph: g, stackId: stack?.to.node ?? have.id, created: false };
  }
  const x = pic.x + 340;
  const y = pic.y;
  const top = addNode(g, registry, 'to-points', { x, y }, { from: 'picture', places: 'top', step: 3 });
  const sim = addNode(top.graph, registry, 'simulate-points', { x: x + 340, y }, { ...RAIN_SETTINGS, color: [...RAIN_SETTINGS.color] });
  const rainDraw = addNode(sim.graph, registry, 'draw-points', { x: x + 680, y }, { look: 'square', size: 1, glow: 0.8 });
  const dots = addNode(rainDraw.graph, registry, 'to-points', { x, y: y + 330 }, { from: 'picture', places: 'all', step: 10 });
  const dotsDraw = addNode(dots.graph, registry, 'draw-points', { x: x + 680, y: y + 330 }, { look: 'round', size: 0.6, glow: 0.6 });
  // warm orange to yellow by the picture's own brightness (the dots carry the picture's colour)
  const warm = addNode(dotsDraw.graph, registry, 'gradient-map', { x: x + 1020, y: y + 330 }, { palette: [[0.3, 0.07, 0.0], [0.95, 0.42, 0.04], [1, 0.82, 0.35]] });
  // one flat camera in front, framing the picture plane (4 units wide at z = 0, like To Points), shared by both Draw Points so the two
  // layers and the original picture line up however the simulation moves. orthoSize = units across the frame's shorter side.
  const { width: pw, height: ph } = g.project;
  const cam = addNode(warm.graph, registry, 'camera', { x: x + 340, y: y + 520 }, { projection: 'orthographic', rig: 'free', posX: 0, posY: 0, posZ: -10, targetX: 0, targetY: 0, targetZ: 0, orthoSize: Math.round(4 * Math.min(1, ph / pw) * 1000) / 1000 });
  const black = addNode(cam.graph, registry, 'color', { x: x + 1020, y: y + 520 }, { color: [0, 0, 0, 1] });
  const stack = addNode(black.graph, registry, 'stack', { x: x + 1360, y: y + 200 }, {});
  let next = stack.graph;
  const c = (a: string, ap: string, b: string, bp: string) => (next = connect(next, registry, { node: a, port: ap }, { node: b, port: bp }));
  c(picId, 'image', top.node.id, 'picture');
  c(top.node.id, 'points', sim.node.id, 'points');
  c(picId, 'image', sim.node.id, 'collide');
  c(sim.node.id, 'points', rainDraw.node.id, 'points');
  c(cam.node.id, 'camera', rainDraw.node.id, 'camera');
  c(cam.node.id, 'camera', dotsDraw.node.id, 'camera');
  c(picId, 'image', dots.node.id, 'picture');
  c(dots.node.id, 'points', dotsDraw.node.id, 'points');
  // Stack Layers draws the FIRST wire as the bottom layer (it sets the size) and the last as the top: black, then the portrait, then the rain
  c(black.node.id, 'color', stack.node.id, 'images');
  c(dotsDraw.node.id, 'image', warm.node.id, 'image');
  c(warm.node.id, 'image', stack.node.id, 'images');
  c(rainDraw.node.id, 'image', stack.node.id, 'images');
  return { graph: next, stackId: stack.node.id, created: true };
}
