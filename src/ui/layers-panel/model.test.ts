import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../engine/graph';
import { addEffect, addLayer, arrangeRows, readRows, setRowMask } from '../../engine/lib/layer-rows';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import type { GraphDoc } from '../../engine/types';
import { EFFECTS, MASKS, SOURCES, dropAt, isEffectDef, moveKeys, outerStack, rowName, stackToShow, startLayers } from './model';
import { upstreamKey } from './thumbKey';

const registry = new Registry();
registerBuiltins(registry);

/** A stack with gradient, blur over it, text on top. */
function poster() {
  const made = startLayers(createGraph('t'), registry, null);
  const root = made.stack;
  const grad = addLayer(made.graph, registry, root, 'gradient');
  const blur = addEffect(grad.graph, registry, root, 'blur');
  const text = addLayer(blur.graph, registry, root, 'text');
  return { g: text.graph, root, grad, blur, text };
}
const names = (g: GraphDoc, root: string, keys: string[]) => keys.map((k) => rowName(g, registry, readRows(g, registry, root).find((r) => r.key === k)!));

describe('which stack the panel shows', () => {
  const { g, root, grad, blur } = poster();
  const below = readRows(g, registry, root).find((r) => r.below)!.below!;
  it('follows the selection: the stack, its below stack, a layer or an effect node', () => {
    for (const id of [root, below, grad.nodeId, blur.nodeId]) expect(stackToShow(g, registry, [id], null)).toBe(root);
  });
  it('else the last one, else the only one, else none', () => {
    expect(stackToShow(g, registry, [], null)).toBe(root);
    const two = addNode(g, registry, 'stack', { x: 0, y: 900 });
    expect(stackToShow(two.graph, registry, [], null)).toBeNull();
    expect(stackToShow(two.graph, registry, [], two.node.id)).toBe(two.node.id);
    expect(stackToShow(two.graph, registry, [], 'gone')).toBeNull();
    expect(stackToShow(createGraph('t'), registry, [], null)).toBeNull();
  });
  it('a mask node keeps the list and its row', () => {
    const made = setRowMask(g, registry, root, grad.key, 'key-luma');
    expect(stackToShow(made.graph, registry, [made.nodeId], root)).toBe(root);
    expect(stackToShow(made.graph, registry, [made.nodeId], null)).toBe(root);
    for (const m of MASKS) expect(setRowMask(g, registry, root, grad.key, m.type, m.params).nodeId, m.type).toBeTruthy();
  });
  it('a stack that is a row: tapping it stays, opening it switches, the outer one is one step back', () => {
    const inner = addLayer(g, registry, root, 'stack');
    expect(stackToShow(inner.graph, registry, [inner.nodeId], root)).toBe(root);
    expect(stackToShow(inner.graph, registry, [inner.nodeId], inner.nodeId)).toBe(inner.nodeId);
    expect(stackToShow(inner.graph, registry, [], null)).toBe(root);
    expect(outerStack(inner.graph, registry, inner.nodeId)).toBe(root);
    expect(outerStack(inner.graph, registry, root)).toBeNull();
  });
});

describe('dragging and moving rows', () => {
  const { g, root, grad, blur, text } = poster();
  const rows = readRows(g, registry, root);
  it('drops into a gap of the top-first list', () => {
    expect(names(g, root, dropAt(rows, text.key, 2).keys!)).toEqual(['Gradient', 'Text', 'Blur']);
    expect(dropAt(rows, text.key, 0).keys).toBeNull();
    expect(dropAt(rows, text.key, 1).keys).toBeNull();
  });
  it('never puts an effect at the bottom', () => {
    expect(dropAt(rows, blur.key, 3)).toEqual({ keys: null, slot: 2 });
  });
  it('move up / down is greyed out at the ends and skips places the model would undo', () => {
    expect(moveKeys(rows, text.key, 'up')).toBeNull();
    expect(moveKeys(rows, grad.key, 'down')).toBeNull();
    const up = moveKeys(rows, grad.key, 'up')!;
    expect(names(g, root, up)).toEqual(['Text', 'Blur', 'Gradient']);
    expect(readRows(arrangeRows(g, registry, root, up), registry, root).map((r) => r.key)).toEqual(up);
  });
});

describe('new nodes', () => {
  it('Start layers wires a selected picture in as the bottom layer', () => {
    const a = addNode(createGraph('t'), registry, 'gradient', { x: 0, y: 0 });
    const made = startLayers(a.graph, registry, a.node.id);
    expect(readRows(made.graph, registry, made.stack).map((r) => r.node)).toEqual([a.node.id]);
  });
  it('Start layers feeds the only Output while that is empty, and leaves a wired one alone', () => {
    const o = addNode(createGraph('t'), registry, 'image-out', { x: 0, y: 0 });
    const made = startLayers(o.graph, registry, null);
    expect(made.graph.edges.map((e) => [e.from.node, e.to.node])).toEqual([[made.stack, o.node.id]]);
    const again = startLayers(made.graph, registry, null);
    expect(again.graph.edges).toEqual(made.graph.edges);
  });
  it('the menu names real nodes, and "All effects" takes picture in and picture out', () => {
    for (const s of SOURCES) expect(registry.get(s.type), s.type).toBeTruthy();
    for (const e of EFFECTS) expect(isEffectDef(registry.get(e.type)!), e.type).toBe(true);
    for (const t of ['text', 'shape', 'stack']) expect(isEffectDef(registry.get(t)!), t).toBe(false);
  });
});

describe('thumbnail key', () => {
  it('changes with upstream params and wires, not with positions or what is downstream', () => {
    const a = addNode(createGraph('t'), registry, 'gradient', { x: 0, y: 0 });
    const b = addNode(a.graph, registry, 'blur', { x: 300, y: 0 });
    const key = upstreamKey(b.graph, a.node.id);
    const moved = { ...b.graph, nodes: b.graph.nodes.map((n) => ({ ...n, x: n.x + 5 })) };
    expect(upstreamKey(moved, a.node.id)).toBe(key);
    const wired = connect(b.graph, registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'image' });
    expect(upstreamKey(wired, a.node.id)).toBe(key);
    expect(upstreamKey(wired, b.node.id)).not.toBe(upstreamKey(b.graph, b.node.id));
    const changed = { ...wired, nodes: wired.nodes.map((n) => (n.id === a.node.id ? { ...n, params: { ...n.params, angle: 10 } } : n)) };
    expect(upstreamKey(changed, b.node.id)).not.toBe(upstreamKey(wired, b.node.id));
  });
});
