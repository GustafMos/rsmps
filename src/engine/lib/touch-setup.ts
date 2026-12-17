/**
 * "Add touch input" on a Screen Wall: a one-step setup that makes the first touch work at once. It adds a Screen Touch set to this wall and a
 * glowing ring (a Shape) whose position is WIRED from the touch. The ring is layered over the picture that feeds the wall (Stack Layers), and
 * its opacity is wired from Touching, so it shows only while a finger is down. Touch a phone and the ring follows the finger across the
 * screens. Real, visible wires only; the editor runs it as one undo step.
 *
 *   picture ─────────────────────────────┬─> Screen Touch (Picture)
 *      │                                 │       │ Position        │ Touching
 *      ├─> Shape ring (Size from) <──────┘       v                 v
 *      │      ^ Position (the bundle) ──────── Position        Stack Layers (Opacity)
 *      └─> Stack Layers (bottom) <── ring (top)  ─────────> Screen Wall (Image)
 *
 * With nothing wired into the wall yet, the ring goes straight into the wall's Image and is always shown.
 */
import type { Registry } from '../define';
import { addNode, connect } from '../graph';
import type { GraphDoc, NodeInstance } from '../types';

export const WALL = 'screen-wall';
export const TOUCH = 'screen-touch';
/** The Shape's bundled Position socket (its X and Y on one vector wire, see paramBundles in define.ts). */
export const SHAPE_POSITION_PORT = '@xyz';

export const RING_LOOK = { kind: 'ring', width: 0.12, height: 0.12, thickness: 14, soft: 10, fill: [1, 0.82, 0.3, 1] } as const;

export const canAddTouchInput = (registry: Registry, node: NodeInstance | undefined): boolean => node?.type === WALL && ['screen-touch', 'shape', 'stack'].every((t) => !!registry.get(t));

/** The Screen Touch that already listens to this wall (null when none): the one set to the wall's room, else one that feeds the stack in front of the wall. */
export function touchOf(g: GraphDoc, wallId: string): string | null {
  const wall = g.nodes.find((n) => n.id === wallId);
  if (!wall) return null;
  const room = String(wall.params.session ?? '');
  const touches = g.nodes.filter((n) => n.type === TOUCH);
  if (room) return touches.find((n) => n.params.room === room)?.id ?? null;
  const into = g.edges.find((e) => e.to.node === wallId && e.to.port === 'image')?.from.node;
  return touches.find((t) => g.edges.some((e) => e.from.node === t.id && e.from.port === 'touching' && e.to.node === into))?.id ?? null;
}

export function addTouchInput(g: GraphDoc, registry: Registry, wallId: string): { graph: GraphDoc; touchId: string; ringId: string; stackId: string | null; created: boolean } {
  const wall = g.nodes.find((n) => n.id === wallId);
  if (!wall || !canAddTouchInput(registry, wall)) throw new Error('Select a Screen Wall to add touch input to.');
  const have = touchOf(g, wallId);
  if (have) return { graph: g, touchId: have, ringId: '', stackId: null, created: false };
  const source = g.edges.find((e) => e.to.node === wallId && e.to.port === 'image')?.from ?? null;
  const touch = addNode(g, registry, TOUCH, { x: wall.x - 760, y: wall.y + 560 }, { room: String(wall.params.session ?? '') });
  const ring = addNode(touch.graph, registry, 'shape', { x: wall.x - 380, y: wall.y + 460 }, { ...RING_LOOK, fill: [...RING_LOOK.fill] });
  const stack = source ? addNode(ring.graph, registry, 'stack', { x: wall.x - 380, y: wall.y + 160 }, {}) : null;
  let next = (stack ?? ring).graph;
  const c = (a: string, ap: string, b: string, bp: string) => (next = connect(next, registry, { node: a, port: ap }, { node: b, port: bp }));
  c(touch.node.id, 'position', ring.node.id, SHAPE_POSITION_PORT);
  if (source && stack) {
    c(source.node, source.port, ring.node.id, 'size'); // the ring is drawn the size of the picture, so its position is the picture's
    c(source.node, source.port, touch.node.id, 'picture'); // and the touch knows that picture's size
    c(source.node, source.port, stack.node.id, 'images'); // the first wire is the bottom layer
    c(ring.node.id, 'image', stack.node.id, 'images');
    c(touch.node.id, 'touching', stack.node.id, 'opacity'); // the ring shows only while a finger is down
    c(stack.node.id, 'image', wallId, 'image'); // replaces the wire the picture had into the wall
  } else {
    c(ring.node.id, 'image', wallId, 'image');
  }
  return { graph: next, touchId: touch.node.id, ringId: ring.node.id, stackId: stack?.node.id ?? null, created: true };
}
