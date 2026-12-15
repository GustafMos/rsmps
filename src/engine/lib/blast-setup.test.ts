import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, createGraph } from '../graph';
import { registerBuiltins } from '../nodes';
import { blastRows, explosionOf, setBlastObject } from './blast-setup';
import { physicsOf } from './physics/objects';

const registry = new Registry();
registerBuiltins(registry);

function start() {
  let g = createGraph('t');
  const e = addNode(g, registry, 'explosion-3d', { x: 0, y: 0 });
  const o1 = addNode(e.graph, registry, 'object-3d', { x: 0, y: 200 });
  const o2 = addNode(o1.graph, registry, 'object-3d', { x: 0, y: 400 });
  g = o2.graph;
  return { g, e: e.node.id, a: o1.node.id, b: o2.node.id };
}
const name = (n: { id: string }) => n.id;
const blastWires = (g: ReturnType<typeof createGraph>) => g.edges.filter((x) => x.to.port === 'blast');

describe('Blows these away setup', () => {
  it('lists the 3D objects, none ticked at first', () => {
    const { g, e, a, b } = start();
    expect(blastRows(g, registry, e, name).map((r) => [r.id, r.state])).toEqual([[a, 'no'], [b, 'no']]);
  });

  it('ticking makes the object fall under Physics and wires Blast into Physics; both share one wire', () => {
    const { g, e, a, b } = start();
    const g1 = setBlastObject(g, registry, e, a, true);
    const phys = physicsOf(g1, a)!.phys;
    expect(g1.nodes.filter((n) => n.type === 'physics')).toHaveLength(1);
    expect(blastWires(g1)).toHaveLength(1);
    expect(blastWires(g1)[0]).toMatchObject({ from: { node: e, port: 'blast' }, to: { node: phys.id, port: 'blast' } });
    const g2 = setBlastObject(g1, registry, e, b, true);
    expect(physicsOf(g2, b)!.phys.id).toBe(phys.id);
    expect(blastWires(g2)).toHaveLength(1);
    expect(blastRows(g2, registry, e, name).map((r) => r.state)).toEqual(['yes', 'yes']);
    expect(explosionOf(g2, a)!.id).toBe(e);
    expect(setBlastObject(g2, registry, e, b, true).edges.length).toBe(g2.edges.length);
  });

  it('unticking removes the object, and the Blast wire when none is left', () => {
    const { g, e, a, b } = start();
    let g1 = setBlastObject(setBlastObject(g, registry, e, a, true), registry, e, b, true);
    g1 = setBlastObject(g1, registry, e, a, false);
    expect(physicsOf(g1, a)).toBeNull();
    expect(blastWires(g1)).toHaveLength(1);
    g1 = setBlastObject(g1, registry, e, b, false);
    expect(blastWires(g1)).toHaveLength(0);
  });

  it('an object in another explosion shows as other, and switching moves the wire', () => {
    const { g, e, a } = start();
    const e2 = addNode(g, registry, 'explosion-3d', { x: 0, y: -200 });
    const g1 = setBlastObject(e2.graph, registry, e, a, true);
    const rows = blastRows(g1, registry, e2.node.id, name);
    expect(rows[0]).toMatchObject({ state: 'other', other: e });
    const g2 = setBlastObject(g1, registry, e2.node.id, a, true);
    expect(blastWires(g2)).toHaveLength(1);
    expect(blastWires(g2)[0].from.node).toBe(e2.node.id);
  });
});
