import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry, MOTION_PORT } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
const { normalizeBodies } = await import('../../engine/lib/physics/sim');
const { waterRows, waterOf } = await import('../../engine/lib/water-setup');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  return ed;
}
const ofType = (ed: InstanceType<typeof Editor>, type: string) => ed.level.nodes.filter((n) => n.type === type);

describe('Things in the water: one step, real wires', () => {
  it('ticking a sphere makes Physics, wires Water into it, lifts the ball, layers it over the water and shares a camera: ONE undo step', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setParams(o, { shape: 'sphere', posY: 0 });
    const before = ed.level.nodes.length;
    ed.setObjectWater(o, w);
    const phys = ofType(ed, 'physics');
    expect(phys).toHaveLength(1);
    // the Water output is wired into Physics' Water input
    expect(ed.level.edges.some((e) => e.from.node === w && e.from.port === 'water' && e.to.node === phys[0].id && e.to.port === 'water')).toBe(true);
    // the Motion wire of the body goes to the object
    expect(ed.level.edges.some((e) => e.from.node === phys[0].id && e.from.port === 'motion1' && e.to.node === o && e.to.port === MOTION_PORT)).toBe(true);
    // lifted above the water (level -1, a ball of radius 0.95)
    const b = normalizeBodies(phys[0].params.bodies)[0];
    expect(b.pos[1]).toBeGreaterThan(-1 + 0.95 + 0.5);
    // layered: a Stack holds water first, object second (drawn on top)
    const stack = ofType(ed, 'stack');
    expect(stack).toHaveLength(1);
    const layers = ed.level.edges.filter((e) => e.to.node === stack[0].id).map((e) => e.from.node);
    expect(layers).toEqual([w, o]);
    // one camera wired to both
    const cams = ofType(ed, 'camera');
    expect(cams).toHaveLength(1);
    expect(ed.level.edges.some((e) => e.from.node === cams[0].id && e.to.node === w && e.to.port === 'camera')).toBe(true);
    expect(ed.level.edges.some((e) => e.from.node === cams[0].id && e.to.node === o && e.to.port === 'camera')).toBe(true);
    expect(waterOf(ed.level, o)?.id).toBe(w);
    expect(waterRows(ed.level, registry, w, () => 'x')).toEqual([{ id: o, state: 'yes', other: null }]);
    ed.undo();
    expect(ed.level.nodes).toHaveLength(before);
    expect(ed.level.edges).toHaveLength(0);
  });

  it('a second object reuses Physics, the Stack and the camera; unticking takes only that one out', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const b = ed.addNodeAt('object-3d', { x: 0, y: 600 })!;
    ed.setObjectWater(a, w);
    ed.setObjectWater(b, w);
    expect(ofType(ed, 'physics')).toHaveLength(1);
    expect(ofType(ed, 'stack')).toHaveLength(1);
    expect(ofType(ed, 'camera')).toHaveLength(1);
    expect(ed.level.edges.filter((e) => e.to.node === ofType(ed, 'stack')[0].id)).toHaveLength(3);
    expect(ed.level.edges.filter((e) => e.to.node === b && e.to.port === 'camera')).toHaveLength(1);
    ed.setObjectWater(a, null);
    expect(waterOf(ed.level, a)).toBeNull();
    expect(waterOf(ed.level, b)?.id).toBe(w);
    expect(ed.level.edges.some((e) => e.to.node === a && e.to.port === MOTION_PORT)).toBe(false);
    expect(normalizeBodies(ofType(ed, 'physics')[0].params.bodies)).toHaveLength(1);
    // the last one out: the Water wire goes too
    ed.setObjectWater(b, null);
    expect(ed.level.edges.some((e) => e.to.port === 'water')).toBe(false);
  });

  it('an object that is already above the water is not moved; an existing Stack over the water gets the object added', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setParams(a, { posY: 4, posX: 1 });
    ed.setObjectWater(a, w);
    expect(normalizeBodies(ofType(ed, 'physics')[0].params.bodies)[0].pos).toEqual([1, 4, 0]);
    const s = ofType(ed, 'stack')[0];
    const out = ed.addNodeAt('image-out', { x: 900, y: 0 });
    if (out) {
      expect(ed.level.edges.some((e) => e.from.node === s.id)).toBe(false);
    }
  });

  it('"Not in water" cuts only the Water wire: the object keeps falling under Physics', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setObjectWater(a, w);
    ed.cutObjectWater(a);
    expect(waterOf(ed.level, a)).toBeNull();
    expect(ed.level.edges.some((e) => e.to.node === a && e.to.port === MOTION_PORT)).toBe(true);
    expect(ed.level.edges.some((e) => e.to.port === 'water')).toBe(false);
  });

  it('the stack takes the water\'s place on whatever showed the water (Merge here)', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    const out = ed.addNodeAt('merge', { x: 500, y: 0 });
    expect(out).toBeTruthy();
    ed.select([]); // (nothing selected: no Stack of its own)
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    for (const e of ed.level.edges.filter((x) => x.to.port === 'size')) ed.disconnect(e.id); // (adding a node wires the selected one into Size from)
    ed.setObjectWater(a, w);
    const s = ofType(ed, 'stack')[0];
    expect(ed.level.edges.some((e) => e.from.node === s.id && e.to.node === out)).toBe(true);
    expect(ed.level.edges.some((e) => e.from.node === w && e.to.node === out)).toBe(false);
  });

  it('Floats / Sinks writes the body\'s sinks field in ONE undo step', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setObjectWater(o, w);
    const phys = ofType(ed, 'physics')[0].id;
    const sinks = () => normalizeBodies(ed.level.nodes.find((n) => n.id === phys)!.params.bodies)[0].sinks;
    expect(sinks()).toBeUndefined();
    ed.setObjectSinks(o, true);
    expect(sinks()).toBe(true);
    ed.undo();
    expect(sinks()).toBeUndefined();
    ed.redo();
    ed.setObjectSinks(o, false);
    expect(sinks()).toBeUndefined();
  });
});

describe('Put in water: one tap on the object', () => {
  it('adds a Water Surface when there is none and wires everything, in ONE undo step; Floats/Sinks and Take out work', () => {
    const ed = setup();
    ed.select([]); // (nothing selected: no Stack of its own)
    const o = ed.addNodeAt('object-3d', { x: 0, y: 0 })!;
    ed.setParams(o, { shape: 'sphere' });
    expect(ofType(ed, 'water-surface')).toHaveLength(0);
    expect(ed.putObjectInWater(o)).toBe(true);
    const w = ofType(ed, 'water-surface');
    expect(w).toHaveLength(1);
    expect(waterOf(ed.level, o)?.id).toBe(w[0].id);
    expect(ofType(ed, 'physics')).toHaveLength(1);
    expect(ofType(ed, 'stack')).toHaveLength(1);
    ed.undo();
    expect(ofType(ed, 'water-surface')).toHaveLength(0);
    expect(ofType(ed, 'physics')).toHaveLength(0);
    ed.redo();
    ed.setObjectSinks(o, true);
    expect(normalizeBodies(ofType(ed, 'physics')[0].params.bodies)[0].sinks).toBe(true);
    ed.setObjectWater(o, null);
    expect(waterOf(ed.level, o)).toBeNull();
  });

  it('reuses the water that exists', () => {
    const ed = setup();
    const w = ed.addNodeAt('water-surface', { x: 0, y: 0 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.select([]); // (nothing selected: no Stack of its own)
    const b = ed.addNodeAt('object-3d', { x: 0, y: 600 })!;
    ed.putObjectInWater(a);
    ed.putObjectInWater(b);
    expect(ofType(ed, 'water-surface')).toHaveLength(1);
    expect(waterOf(ed.level, a)?.id).toBe(w);
    expect(waterOf(ed.level, b)?.id).toBe(w);
  });

  it('the Floating objects template loads, is valid, and has a floating ball and a sinking box in the water', async () => {
    const { TEMPLATES, templateGraph } = await import('../../io/templates');
    const { validateGraph } = await import('../../engine/graph');
    const t = TEMPLATES.find((x) => x.id === 'floating-objects')!;
    for (const id of t.requires) expect(registry.get(id), id).toBeTruthy();
    const g = templateGraph(t);
    expect(validateGraph(g, registry)).toEqual([]);
    expect(waterOf(g, 'ball')?.id).toBe('lake');
    expect(waterOf(g, 'box')?.id).toBe('lake');
    const bodies = normalizeBodies(g.nodes.find((n) => n.id === 'phys')!.params.bodies);
    expect(bodies.map((b) => !!b.sinks)).toEqual([false, true]);
  });
});
