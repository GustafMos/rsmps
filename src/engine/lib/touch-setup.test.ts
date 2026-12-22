import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, connect, createGraph, validateGraph } from '../graph';
import { addTouchInput, autoWireTouch, canAddTouchInput, touchOf, wallFeeding, wireTouches } from './touch-setup';

const registry = new Registry();
registerBuiltins(registry);

function wallProject(opts: { picture?: boolean; session?: string } = {}) {
  let g = createGraph('t');
  const noise = addNode(g, registry, 'noise', { x: 0, y: 0 });
  const wall = addNode(noise.graph, registry, 'screen-wall', { x: 800, y: 0 }, { session: opts.session ?? 'abcdefghjk' });
  g = wall.graph;
  if (opts.picture !== false) g = connect(g, registry, { node: noise.node.id, port: 'image' }, { node: wall.node.id, port: 'image' });
  return { g, noise: noise.node.id, wall: wall.node.id };
}
const typeOf = (g: { nodes: { id: string; type: string }[] }, id: string) => g.nodes.find((n) => n.id === id)?.type;

describe('Add touch input', () => {
  it('is offered for a Screen Wall only', () => {
    const { g, noise, wall } = wallProject();
    expect(canAddTouchInput(registry, g.nodes.find((n) => n.id === wall))).toBe(true);
    expect(canAddTouchInput(registry, g.nodes.find((n) => n.id === noise))).toBe(false);
  });

  it('adds a Screen Touch wired to the wall\'s Touches and a ring, with visible wires, layered over the picture that feeds the wall', () => {
    const { g, noise, wall } = wallProject();
    const r = addTouchInput(g, registry, wall);
    expect(r.created).toBe(true);
    expect(r.graph.nodes).toHaveLength(g.nodes.length + 3);
    expect(typeOf(r.graph, r.touchId)).toBe('screen-touch');
    expect(typeOf(r.graph, r.ringId)).toBe('shape');
    expect(typeOf(r.graph, r.stackId!)).toBe('stack');
    expect(r.graph.nodes.find((n) => n.id === r.touchId)!.params.room).toBe(''); // no hidden link: the wire says it
    expect(r.graph.nodes.find((n) => n.id === r.ringId)!.params.kind).toBe('ring');
    const wires = r.graph.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    const has = (a: string, ap: string, b: string, bp: string) => expect(wires).toContain(`${a}.${ap}>${b}.${bp}`);
    has(wall, 'touches', r.touchId, 'touches'); // the wire that goes round
    has(r.touchId, 'position', r.ringId, '@xyz'); // the ring's position is WIRED from the touch
    has(r.touchId, 'touching', r.stackId!, 'opacity');
    has(noise, 'image', r.touchId, 'picture');
    has(noise, 'image', r.ringId, 'size');
    has(noise, 'image', r.stackId!, 'images');
    has(r.ringId, 'image', r.stackId!, 'images');
    has(r.stackId!, 'image', wall, 'image');
    // the picture no longer goes straight into the wall: the stack in front of it does
    expect(wires).not.toContain(`${noise}.image>${wall}.image`);
    // the picture is the bottom layer (first wire), the ring on top
    const order = r.graph.edges.filter((e) => e.to.node === r.stackId && e.to.port === 'images').map((e) => e.from.node);
    expect(order).toEqual([noise, r.ringId]);
    expect(validateGraph(r.graph, registry).filter((i) => i.nodeId && [r.touchId, r.ringId, r.stackId!].includes(i.nodeId))).toEqual([]);
  });

  it('without a picture wired into the wall, the ring goes straight into it', () => {
    const { g, wall } = wallProject({ picture: false });
    const r = addTouchInput(g, registry, wall);
    expect(r.stackId).toBeNull();
    expect(r.graph.nodes).toHaveLength(g.nodes.length + 2);
    expect(r.graph.edges.some((e) => e.from.node === r.ringId && e.to.node === wall && e.to.port === 'image')).toBe(true);
  });

  it('a second press changes nothing and points at the first', () => {
    const { g, wall } = wallProject();
    const r = addTouchInput(g, registry, wall);
    expect(touchOf(r.graph, registry, wall)).toBe(r.touchId);
    const again = addTouchInput(r.graph, registry, wall);
    expect(again.created).toBe(false);
    expect(again.touchId).toBe(r.touchId);
    expect(again.graph).toBe(r.graph);
  });

  it('works when the wall has no room yet (the wire needs none)', () => {
    const { g, wall } = wallProject({ session: '' });
    const r = addTouchInput(g, registry, wall);
    expect(wallFeeding(r.graph, registry, r.touchId)!.id).toBe(wall);
    expect(touchOf(r.graph, registry, wall)).toBe(r.touchId);
  });

  it('knows an older Screen Touch that names the wall\'s room as this wall\'s', () => {
    const { g, wall } = wallProject();
    const old = addNode(g, registry, 'screen-touch', { x: 0, y: 0 }, { room: 'abcdefghjk' });
    expect(touchOf(old.graph, registry, wall)).toBe(old.node.id);
    expect(addTouchInput(old.graph, registry, wall).created).toBe(false);
    // wiring it drops the room
    const wired = wireTouches(old.graph, registry, wall, old.node.id);
    expect(wired.nodes.find((n) => n.id === old.node.id)!.params.room).toBe('');
    expect(touchOf(wired, registry, wall)).toBe(old.node.id);
  });

  it('a Screen Touch added by hand is wired only when there is exactly one wall', () => {
    const { g, wall } = wallProject();
    const one = addNode(g, registry, 'screen-touch');
    expect(wallFeeding(autoWireTouch(one.graph, registry, one.node.id), registry, one.node.id)!.id).toBe(wall);
    const two = addNode(one.graph, registry, 'screen-wall');
    expect(autoWireTouch(two.graph, registry, one.node.id)).toBe(two.graph);
    const none = addNode(createGraph('n'), registry, 'screen-touch');
    expect(autoWireTouch(none.graph, registry, none.node.id)).toBe(none.graph);
  });

  it('refuses a node that is not a Screen Wall', () => {
    const { g, noise } = wallProject();
    expect(() => addTouchInput(g, registry, noise)).toThrow(/Screen Wall/);
  });
});
