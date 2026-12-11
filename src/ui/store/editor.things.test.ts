import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
const { thingRows } = await import('../../engine/lib/materials-things');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  return ed;
}
const wires = (ed: InstanceType<typeof Editor>, sim: string) => ed.level.edges.filter((e) => e.to.node === sim && e.to.port === 'things');

describe('Things in the way: real wires, one undo step', () => {
  it('ticking makes a 3D Model wire into the simulation, unticking removes it, each is one undo step', () => {
    const ed = setup();
    ed.select([]);
    const sim = ed.addNodeAt('simulate-materials', { x: 600, y: 0 })!;
    ed.select([]);
    const ball = ed.addNodeAt('object-3d', { x: 0, y: 0 })!;
    ed.select([]);
    const box = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    expect(thingRows(ed.level, registry, sim).map((r) => [r.id, r.on])).toEqual([[ball, false], [box, false]]);
    const before = ed.level.edges.length;
    ed.setThingsInWay(sim, [ball], true);
    expect(wires(ed, sim)).toHaveLength(1);
    expect(wires(ed, sim)[0].from).toEqual({ node: ball, port: 'model' });
    expect(ed.level.edges.length).toBeGreaterThanOrEqual(before);
    // ticking a second object adds a second wire, not a Combine node or anything else
    const nodes = ed.level.nodes.length;
    ed.setThingsInWay(sim, [box], true);
    expect(wires(ed, sim).map((e) => e.from.node)).toEqual([ball, box]);
    expect(ed.level.nodes.length).toBe(nodes);
    expect(thingRows(ed.level, registry, sim).every((r) => r.on)).toBe(true);
    // All / None at once = one undo step
    ed.setThingsInWay(sim, [ball, box], false);
    expect(wires(ed, sim)).toHaveLength(0);
    ed.undo();
    expect(wires(ed, sim)).toHaveLength(2);
    ed.undo();
    expect(wires(ed, sim).map((e) => e.from.node)).toEqual([ball]);
    ed.undo();
    expect(wires(ed, sim)).toHaveLength(0);
    // ticking twice does not double the wire
    ed.setThingsInWay(sim, [ball], true);
    ed.setThingsInWay(sim, [ball], true);
    expect(wires(ed, sim)).toHaveLength(1);
  });

  it('an object that takes its size from the simulation (the add flow does that) is still ticked: that one wire is cut so there is no loop', () => {
    const ed = setup();
    ed.select([]);
    const sim = ed.addNodeAt('simulate-materials', { x: 600, y: 0 })!;
    const ball = ed.addNodeAt('object-3d', { x: 0, y: 0 })!; // (the simulation is selected: the object gets "Size from" it)
    const sized = () => ed.level.edges.some((e) => e.from.node === sim && e.to.node === ball && e.to.port === 'size');
    ed.setThingsInWay(sim, [ball], true);
    expect(wires(ed, sim)).toHaveLength(1);
    expect(sized()).toBe(false);
  });

  it('the object is wired only to this simulation: a second simulation does not get it', () => {
    const ed = setup();
    ed.select([]);
    const a = ed.addNodeAt('simulate-materials', { x: 600, y: 0 })!;
    ed.select([]);
    const b = ed.addNodeAt('simulate-materials', { x: 600, y: 400 })!;
    ed.select([]);
    const ball = ed.addNodeAt('object-3d', { x: 0, y: 0 })!;
    ed.setThingsInWay(a, [ball], true);
    expect(wires(ed, a)).toHaveLength(1);
    expect(wires(ed, b)).toHaveLength(0);
    expect(thingRows(ed.level, registry, b)[0].on).toBe(false);
  });
});
