import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { canFollowVisitor, followVisitor } from './visitor-setup';

const registry = new Registry();
registerBuiltins(registry);

describe('Follow the visitor', () => {
  it('adds a Page Input to the left and wires it, once', () => {
    const made = addNode(createGraph('t'), registry, 'endless-road', { x: 500, y: 40 });
    const r = followVisitor(made.graph, registry, made.node.id);
    const page = r.graph.nodes.find((n) => n.type === 'page-input')!;
    expect(page.x).toBeLessThan(made.node.x);
    expect(r.graph.edges).toMatchObject([{ from: { node: page.id, port: 'visitor' }, to: { node: made.node.id, port: 'visitor' } }]);
    expect(canFollowVisitor(r.graph, r.graph.nodes.find((n) => n.id === made.node.id), registry)).toBe(false);
  });

  it('uses the Page Input already there', () => {
    const page = addNode(createGraph('t'), registry, 'page-input');
    const world = addNode(page.graph, registry, 'free-fall');
    const r = followVisitor(world.graph, registry, world.node.id);
    expect(r.graph.nodes).toHaveLength(2);
    expect(r.graph.edges[0].from).toEqual({ node: page.node.id, port: 'visitor' });
  });

  it('is offered only to nodes with a Visitor input', () => {
    const blur = addNode(createGraph('t'), registry, 'blur');
    expect(canFollowVisitor(blur.graph, blur.node, registry)).toBe(false);
    expect(() => followVisitor(blur.graph, registry, blur.node.id)).toThrow();
  });
});
