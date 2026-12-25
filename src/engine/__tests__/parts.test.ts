/**
 * The Parts wire (lib/part.ts): part values reach the target, own wire > part > project list > stored value, a part for another node is
 * refused, `inlineParts` writes what the engine resolves (groups included), and a part takes over the target's changed values.
 */
import { describe, expect, it } from 'vitest';
import { addPart, adoptPart, partsToSplit, splitIntoParts, wiredPart } from '../../ui/lib/parts-setup';
import { Registry, validateDef } from '../define';
import { connectError } from '../graph';
import { hiddenByPart, partsOf } from '../lib/part';
import { inlineGraph, inlineParts } from '../lib/part-inline';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc, ParamDef } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const road = registry.get('endless-road')!;
const def = (type: string) => registry.get(type)!;

let seen: Record<string, unknown> = {};
/** The real road, but it only notes the settings it was given (with a second part of its own to number, for `partValues`). */
const probe: AnyNodeDef = {
  ...road,
  keepsState: false,
  outputs: { n: { type: 'number' } },
  optionalOutputs: [],
  previewOutput: undefined,
  render: (ctx) => {
    seen = { ...ctx.params };
    return { n: 1 };
  },
};
const T = { timeout: 180_000 };
type N = [id: string, type: string, params?: Record<string, unknown>];
type E = [from: string, fromPort: string, to: string, toPort: string];
const mk = (nodes: N[], edges: E[]): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 't',
  project: { width: 32, height: 32, fps: 10, loop: false, duration: 2 },
  nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 400, y: 0, params: params ?? {} })),
  edges: edges.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
}) as GraphDoc;
const part = (id: string, to = 'w'): E => [id, 'part', to, 'parts'];

async function resolve(g: GraphDoc, node: AnyNodeDef = probe): Promise<{ params: Record<string, unknown>; notes?: Map<string, string> }> {
  const h = await harness([node]);
  const r = await h.engine.evaluate({ graph: g, node: 'w', seconds: 0 });
  expect([...r.errors.values()]).toEqual([]);
  return { params: seen, notes: r.notes };
}

describe('part nodes', () => {
  it('hold the target\'s own settings, each in one part only', () => {
    for (const [target, ids] of [['endless-road', ['road-car', 'road-events', 'road-landscape', 'road-signs']], ['free-fall', ['fall-sky', 'fall-things', 'fall-title']]] as const) {
      expect(partsOf(registry, target).map((d) => d.id).sort()).toEqual(ids);
      const keys = partsOf(registry, target).flatMap((d) => Object.keys(d.params));
      expect(new Set(keys).size).toBe(keys.length);
      for (const d of partsOf(registry, target)) {
        expect(validateDef(d), d.id).toEqual([]);
        expect(d.guide!.steps.length).toBeGreaterThanOrEqual(2);
        expect(d.title.length).toBeLessThanOrEqual(18);
      }
    }
    expect(def('road-landscape').params.bend).toBe(road.params.bend);
    // every setting of Road Signs is advanced on the road: in the part they show at once
    expect((def('road-signs').params.font as ParamDef).advanced).toBe(false);
    expect(def('road-car').summary!({} as never, new Set())).toBe('wire Part into Endless Road');
  });

  it('give their values to the target; a later wire wins, a setting\'s own wire wins over both, a part wins over the stored value', T, async () => {
    const g = mk(
      [['a', 'road-landscape', { bend: 2, scenery: 0.25 }], ['b', 'road-landscape', { bend: 1.5, scenery: 0.5 }], ['v', 'value', { value: 0.75 }], ['c', 'road-car', { plate: 'PART' }], ['w', 'endless-road', { bend: 0.1, plate: 'OWN', events: 'moon' }]],
      [part('a'), part('b'), ['v', 'value', 'w', 'scenery'], part('c')],
    );
    const { params } = await resolve(g);
    expect([params.bend, params.scenery, params.plate, params.events]).toEqual([1.5, 0.75, 'PART', 'moon']);
  });

  it('take numbers wired into their own settings, and win over a Project List', T, async () => {
    const g = mk(
      [['v', 'value', { value: 0.5 }], ['a', 'road-car'], ['l', 'project-list', { items: [] }], ['w', 'endless-road']],
      [['v', 'value', 'a', 'camera'], part('a'), ['l', 'projects', 'w', 'list']],
    );
    expect((await resolve(g)).params.camera).toBe(0.5);
    const listy = { ...probe, partValues: () => ({ names: 'from a part' }) } as AnyNodeDef;
    expect((await resolve(g, listy)).params.names).toBe('from a part');
  });

  it('for another node are refused where wires are made, and a loaded one gives nothing and is named', T, async () => {
    const g = mk([['a', 'fall-sky', { clouds: 0 }], ['w', 'endless-road']], []);
    expect(connectError(g, registry, { node: 'a', port: 'part' }, { node: 'w', port: 'parts' })).toBe('That part goes into Free Fall');
    const r = await resolve({ ...g, edges: mk([], [part('a')]).edges });
    expect(r.params.clouds).toBeUndefined();
    expect(r.notes?.get('w')).toContain('A part for Free Fall');
  });
});

describe('inlineParts', () => {
  it('leaves a graph without parts as it is', () => {
    const g = mk([['w', 'endless-road']], []);
    expect(inlineParts(g, registry)).toBe(g);
  });

  it('writes a part without wires into the target and removes it; one with wires stays', () => {
    const g = mk([['a', 'road-car', { plate: 'A' }], ['w', 'endless-road']], [part('a')]);
    const out = inlineParts(g, registry);
    expect(out.nodes.map((n) => n.id)).toEqual(['w']);
    expect(out.edges).toEqual([]);
    expect(out.nodes[0].params.plate).toBe('A');
    const live = mk([['v', 'value'], ['a', 'road-car', { plate: 'A' }], ['w', 'endless-road']], [['v', 'value', 'a', 'camera'], part('a')]);
    expect(inlineParts(live, registry)).toBe(live);
  });

  it('keeps a later part that must still win over a live one', () => {
    const g = mk([['v', 'value'], ['a', 'road-car'], ['b', 'road-car', { plate: 'B' }], ['c', 'road-events', { events: 'moon' }], ['w', 'endless-road']], [['v', 'value', 'a', 'camera'], part('a'), part('b'), part('c')]);
    const out = inlineParts(g, registry);
    expect(out.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'v', 'w']);
    expect(out.nodes.find((n) => n.id === 'w')!.params.events).toBe('moon');
  });

  it('works through a group, with the values the group holds', () => {
    const data = {
      kind: 'plain',
      nodes: [{ id: 'a', type: 'road-car', x: 0, y: 0, params: { plate: 'IN' } }],
      edges: [{ id: 'i1', from: { node: 'a', port: 'part' }, to: { node: '@out', port: 'p' } }],
      inputs: [],
      outputs: [{ id: 'p', label: 'Part', type: 'part' }],
      exposed: [{ id: 'x', label: 'Plate', node: 'a', param: 'plate' }],
    };
    const g = mk([['g', 'group', { ...data, x: 'HELD' }], ['w', 'endless-road']], [['g', 'p', 'w', 'parts']]);
    const out = inlineGraph(g, registry);
    expect(out.edges).toEqual([]);
    expect(out.nodes.find((n) => n.id === 'w')!.params.plate).toBe('HELD');
    expect((out.nodes.find((n) => n.id === 'g')!.params.nodes as unknown[]).length).toBe(0);
  });
});

describe('adding parts', () => {
  const start = () => mk([['w', 'endless-road', { plate: 'MINE', events: 'moon', position: 2 }]], []);

  it('wires the part and moves the changed values into it', () => {
    const r = addPart(start(), registry, 'w', 'road-car');
    const [w, car] = [r.graph.nodes.find((n) => n.id === 'w')!, r.graph.nodes.find((n) => n.id === r.nodeId)!];
    expect([car.params.plate, w.params.plate, w.params.events, w.params.position]).toEqual(['MINE', 'GO', 'moon', 2]);
    expect(car.x).toBeLessThan(w.x);
    expect(wiredPart(r.graph, 'w', 'road-car')?.id).toBe(r.nodeId);
  });

  it('splits into the parts that hold changed values', () => {
    const g = start();
    expect(partsToSplit(g, g.nodes[0], registry).sort()).toEqual(['road-car', 'road-events']);
    const out = splitIntoParts(g, registry, 'w');
    expect(out.edges).toHaveLength(2);
    expect(partsToSplit(out, out.nodes.find((n) => n.id === 'w'), registry)).toEqual([]);
    const [a, b] = out.nodes.filter((n) => n.id !== 'w');
    expect(a.y).not.toBe(b.y);
  });

  it('wires a part added on its own only when one node can take it', () => {
    const one = mk([['w', 'endless-road', { plate: 'MINE' }], ['c', 'road-car', { plate: 'GO' }]], []);
    const out = adoptPart(one, registry, 'c');
    expect(out.edges).toHaveLength(1);
    expect(out.nodes.find((n) => n.id === 'c')!.params.plate).toBe('MINE');
    const two = mk([['w', 'endless-road'], ['x', 'endless-road'], ['c', 'road-car']], []);
    expect(adoptPart(two, registry, 'c')).toBe(two);
  });
});

describe('a setting a part holds', () => {
  const key = (value: unknown, wired?: string[]) => hiddenByPart('endless-road', 'plate', road.params.plate as ParamDef, value, wired && new Set(wired));
  it('is out of sight on the target at its usual value, or while such a part is wired', () => {
    expect(key('GO')).toBe(true);
    expect(key(undefined)).toBe(true);
    expect(key('MINE')).toBe(false);
    expect(key('MINE', ['part:road-car'])).toBe(true);
    expect(key('GO', ['plate'])).toBe(false);
    expect(hiddenByPart('endless-road', 'position', road.params.position as ParamDef, 0)).toBe(false);
  });
});
