import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { canTurnByScrolling, turnByScrolling } from './turn-setup';

const nodeRegistry = new Registry();
registerBuiltins(nodeRegistry);

describe('Turn by scrolling', () => {
  it('wires a picture list and the scroll into an empty Turning Discs node, once', () => {
    const made = addNode(createGraph('t'), nodeRegistry, 'turning-discs');
    const r = turnByScrolling(made.graph, nodeRegistry, made.node.id);
    const into = r.graph.edges.filter((e) => e.to.node === made.node.id).map((e) => e.to.port);
    expect(into.sort()).toEqual(['image', 'next', 'progress']);
    expect(r.graph.nodes.map((n) => n.type).sort()).toEqual(['curve-remap', 'media-pick', 'page-input', 'turning-discs']);
    expect(canTurnByScrolling(r.graph, r.graph.nodes.find((n) => n.id === made.node.id), nodeRegistry)).toBe(false);
  });
});
