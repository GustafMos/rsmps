import { describe, expect, it, vi } from 'vitest';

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
const { normalizeFloaters } = await import('../../engine/lib/liquid/colliders');
const { liquidOf } = await import('../../engine/lib/liquid-setup');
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

describe('Put in liquid: one step, real wires', () => {
  it('Floats with no liquid adds one, a floating thing and the Motion wire: ONE undo step', () => {
    const ed = setup();
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    const before = ed.level.nodes.length;
    const edgesBefore = ed.level.edges.length;
    ed.setObjectLiquid(o, 'floats');
    const liquid = ofType(ed, 'liquid-3d');
    expect(liquid).toHaveLength(1);
    const f = normalizeFloaters(liquid[0].params.floaters);
    expect(f).toHaveLength(1);
    expect(f[0].heavy).toBe('floats');
    expect(f[0].shape).toBe('box');
    expect(ed.level.edges.some((e) => e.from.node === liquid[0].id && e.from.port === 'motion1' && e.to.node === o && e.to.port === MOTION_PORT)).toBe(true);
    // a camera is shared and the picture is layered with the liquid on top
    const cams = ofType(ed, 'camera');
    expect(cams).toHaveLength(1);
    const stack = ofType(ed, 'stack');
    expect(stack).toHaveLength(1);
    expect(ed.level.edges.filter((e) => e.to.node === stack[0].id).map((e) => e.from.node)).toEqual([o, liquid[0].id]);
    expect(liquidOf(ed.level, o)?.mode).toBe('floats');
    ed.undo();
    expect(ed.level.nodes).toHaveLength(before);
    expect(ed.level.edges).toHaveLength(edgesBefore);
  });

  it('Sinks uses the one liquid there is; switching to Flows around moves the wire; Not in liquid takes everything out', () => {
    const ed = setup();
    const l = ed.addNodeAt('liquid-3d', { x: 0, y: 0 })!;
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setObjectLiquid(o, 'sinks');
    expect(ofType(ed, 'liquid-3d')).toHaveLength(1);
    expect(normalizeFloaters(ed.level.nodes.find((n) => n.id === l)!.params.floaters)[0].heavy).toBe('sinks');
    // the object starts above the surface so that it drops in
    expect(normalizeFloaters(ed.level.nodes.find((n) => n.id === l)!.params.floaters)[0].pos[1]).toBeGreaterThan(-1);
    ed.setObjectLiquid(o, 'around');
    expect(normalizeFloaters(ed.level.nodes.find((n) => n.id === l)!.params.floaters)).toHaveLength(0);
    expect(ed.level.edges.some((e) => e.from.node === o && e.from.port === 'model' && e.to.node === l && e.to.port === 'things')).toBe(true);
    expect(ed.level.edges.some((e) => e.to.node === o && e.to.port === MOTION_PORT)).toBe(false);
    expect(liquidOf(ed.level, o)?.mode).toBe('around');
    ed.setObjectLiquid(o, 'off');
    expect(liquidOf(ed.level, o)).toBeNull();
    expect(ed.level.edges.some((e) => e.to.node === l && e.to.port === 'things')).toBe(false);
  });

  it('an object that Physics moves is handed over to the liquid (the Physics wire goes)', () => {
    const ed = setup();
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    ed.setObjectPhysics(o, 'falls');
    expect(ofType(ed, 'physics')).toHaveLength(1);
    ed.setObjectLiquid(o, 'floats');
    expect(ed.level.edges.filter((e) => e.to.node === o && e.to.port === MOTION_PORT)).toHaveLength(1);
    expect(ed.level.edges.find((e) => e.to.node === o && e.to.port === MOTION_PORT)!.from.node).toBe(ofType(ed, 'liquid-3d')[0].id);
  });

  it('the later floating things move down a place when one is taken out', () => {
    const ed = setup();
    const a = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    const b = ed.addNodeAt('object-3d', { x: 0, y: 600 })!;
    ed.setObjectLiquid(a, 'floats');
    ed.setObjectLiquid(b, 'sinks');
    ed.setObjectLiquid(a, 'off');
    const l = ofType(ed, 'liquid-3d')[0];
    expect(normalizeFloaters(l.params.floaters).map((f) => f.heavy)).toEqual(['sinks']);
    expect(ed.level.edges.some((e) => e.from.node === l.id && e.from.port === 'motion1' && e.to.node === b)).toBe(true);
  });
});

describe('Rain on it: one step, real wires', () => {
  const wires = (ed: InstanceType<typeof Editor>) => ed.level.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);

  it('on a lone object: a rain Liquid 3D and a 3D Scene, ONE undo step, and a second press adds nothing', async () => {
    const ed = setup();
    const o = ed.addNodeAt('object-3d', { x: 0, y: 300 })!;
    const before = [ed.level.nodes.length, ed.level.edges.length];
    const l = (await ed.rainOnIt(o))!;
    const scene = ofType(ed, 'scene-3d')[0].id;
    const node = ed.level.nodes.find((n) => n.id === l)!;
    expect([node.params.start, node.params.container]).toEqual(['rain', 'none']);
    // over a default cube (1.9 across), starting above its top
    expect(node.params.boxWidth as number).toBeGreaterThan(1.9);
    expect((node.params.floorHeight as number) + (node.params.pourHeight as number)).toBeGreaterThan(0.95);
    for (const w of [`${o}.model>${l}.things`, `${o}.model>${scene}.models`, `${l}.model>${scene}.models`]) expect(wires(ed)).toContain(w);
    // the new scene has a sky for the drops to mirror
    expect(wires(ed)).toContain(`${ofType(ed, 'sky')[0].id}.sky>${scene}.sky`);
    const after = [ed.level.nodes.length, ed.level.edges.length];
    expect(await ed.rainOnIt(o)).toBe(l);
    expect(await ed.rainOnIt(scene)).toBe(l);
    expect([ed.level.nodes.length, ed.level.edges.length]).toEqual(after);
    ed.undo();
    expect([ed.level.nodes.length, ed.level.edges.length]).toEqual(before);
  });

  it('on an object already in a scene, every model of the scene becomes a thing', async () => {
    const ed = setup();
    const a = ed.addNodeAt('object-3d', { x: 0, y: 0 })!;
    const b = ed.addNodeAt('modeler-3d', { x: 0, y: 400 })!;
    ed.putInScene(a);
    ed.putInScene(b);
    const l = (await ed.rainOnIt(b))!;
    for (const id of [a, b]) expect(wires(ed)).toContain(`${id}.model>${l}.things`);
    expect(ofType(ed, 'scene-3d')).toHaveLength(1);
    expect(ofType(ed, 'liquid-3d')).toHaveLength(1);
    expect(wires(ed)).not.toContain(`${l}.model>${l}.things`);
  });
});
