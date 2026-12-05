import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { registerBuiltins } from '../nodes';
import { addNode, createGraph } from '../graph';
import { addAnimation, animationOf } from './anim-setup';

const reg = () => {
  const r = new Registry();
  registerBuiltins(r);
  return r;
};

describe('Add an animation', () => {
  it('adds an Animation node wired into the character Body pose, once', () => {
    const r = reg();
    const c = addNode(createGraph(), r, 'character-3d', { x: 400, y: 100 });
    const done = addAnimation(c.graph, r, c.node.id);
    expect(done.created).toBe(true);
    const e = done.graph.edges.find((x) => x.to.node === c.node.id)!;
    expect(e.to.port).toBe('pose');
    expect(e.from).toEqual({ node: done.animationId, port: 'body' });
    expect(done.graph.nodes.find((n) => n.id === done.animationId)!.type).toBe('animation');
    expect(animationOf(done.graph, c.node.id)).toBe(done.animationId);
    const again = addAnimation(done.graph, r, c.node.id);
    expect(again.created).toBe(false);
    expect(again.graph).toBe(done.graph);
  });
  it('refuses anything that is not a 3D Character', () => {
    const r = reg();
    const o = addNode(createGraph(), r, 'animation', { x: 0, y: 0 });
    expect(() => addAnimation(o.graph, r, o.node.id)).toThrow(/3D Character/);
  });
});
