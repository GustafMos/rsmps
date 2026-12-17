import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, connect, createGraph, validateGraph } from '../graph';
import { addTouchInput, canAddTouchInput, touchOf } from './touch-setup';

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

  it('adds a Screen Touch set to the wall and a ring, with visible wires, layered over the picture that feeds the wall', () => {
    const { g, noise, wall } = wallProject();
    const r = addTouchInput(g, registry, wall);
    expect(r.created).toBe(true);
    expect(r.graph.nodes).toHaveLength(g.nodes.length + 3);
    expect(typeOf(r.graph, r.touchId)).toBe('screen-touch');
    expect(typeOf(r.graph, r.ringId)).toBe('shape');
    expect(typeOf(r.graph, r.stackId!)).toBe('stack');
    expect(r.graph.nodes.find((n) => n.id === r.touchId)!.params.room).toBe('abcdefghjk');
    expect(r.graph.nodes.find((n) => n.id === r.ringId)!.params.kind).toBe('ring');
    const wires = r.graph.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    const has = (a: string, ap: string, b: string, bp: string) => expect(wires).toContain(`${a}.${ap}>${b}.${bp}`);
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
    expect(touchOf(r.graph, wall)).toBe(r.touchId);
    const again = addTouchInput(r.graph, registry, wall);
    expect(again.created).toBe(false);
    expect(again.touchId).toBe(r.touchId);
    expect(again.graph).toBe(r.graph);
  });

  it('works when the wall has no room yet (the touch picks it up once the room exists)', () => {
    const { g, wall } = wallProject({ session: '' });
    const r = addTouchInput(g, registry, wall);
    expect(r.graph.nodes.find((n) => n.id === r.touchId)!.params.room).toBe('');
    expect(touchOf(r.graph, wall)).toBe(r.touchId);
  });

  it('refuses a node that is not a Screen Wall', () => {
    const { g, noise } = wallProject();
    expect(() => addTouchInput(g, registry, noise)).toThrow(/Screen Wall/);
  });
});
