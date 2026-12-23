import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import { addNode, connect, createGraph } from '../../engine/graph';
import { canShowInAr } from '../../engine/lib/ar-setup';
import { layoutFor } from './layout';

const registry = new Registry();
registerBuiltins(registry);

/** The settings with a row on the node face. */
const face = (wired: boolean): string[] => {
  let g = createGraph('t');
  const mask = addNode(g, registry, 'wear-mask', { x: 0, y: 0 });
  const mix = addNode(mask.graph, registry, 'mix-material', { x: 400, y: 0 });
  g = wired ? connect(mix.graph, registry, { node: mask.node.id, port: 'mask' }, { node: mix.node.id, port: 'where' }) : mix.graph;
  return layoutFor(g, mix.node, registry.get('mix-material')).rows.flatMap((r) => (r.kind === 'param' ? [r.key] : []));
};

describe('settings that go by a wired input', () => {
  it('Mix Material with Where wired shows Edge height in place of Mix and Fill low spots', () => {
    expect(face(false)).toEqual(expect.arrayContaining(['mask', 'fill']));
    expect(face(false)).not.toContain('raise');
    expect(face(true)).toContain('raise');
    expect(face(true)).not.toContain('mask');
    expect(face(true)).not.toContain('fill');
  });
});

describe('Show in AR', () => {
  it('is not offered on a mask or on a plant', () => {
    for (const type of ['wear-mask', 'climbing-plant']) expect(canShowInAr(addNode(createGraph('t'), registry, type, { x: 0, y: 0 }).node, registry)).toBe(false);
    expect(canShowInAr(addNode(createGraph('t'), registry, 'object-3d', { x: 0, y: 0 }).node, registry)).toBe(true);
  });
});
