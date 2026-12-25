/** The parts of Room Set: their values reach the `room` wire and the exported graph; several Room Decor fill the slots; a Look goes into the parts. */
import { describe, expect, it } from 'vitest';
import { endlessRoomsGraph } from '../../io/templates-web';
import { addPart, adoptPart, partsToSplit, splitIntoParts, wiredParts } from '../../ui/lib/parts-setup';
import { setThroughParts } from '../../ui/lib/room-look';
import { roomAssets } from '../../live/media-plan';
import { Registry, validateDef } from '../define';
import { hiddenByPart, partsOf } from '../lib/part';
import { inlineParts } from '../lib/part-inline';
import { lookParams, LOOKS, roomData } from '../lib/rooms/looks';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';
import type { AnyNodeDef, GraphDoc, ParamDef, RoomValue } from '../types';

const registry = new Registry();
registerBuiltins(registry);
const room = registry.get('room-set')!;

let seen: RoomValue | null = null;
/** The real Room Set; its room is noted. */
const probe: AnyNodeDef = {
  ...room,
  outputs: { n: { type: 'number' } },
  skippableOutputs: [],
  previewOutput: undefined,
  render: async (ctx) => {
    seen = ((await room.render!({ ...ctx, wants: () => false } as never)) as unknown as { room: RoomValue }).room;
    return { n: 1 };
  },
};

type N = [id: string, type: string, params?: Record<string, unknown>];
type E = [from: string, fromPort: string, to: string, toPort: string];
const mk = (nodes: N[], edges: E[] = []): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 't',
  project: { width: 32, height: 32, fps: 10, loop: false, duration: 2 },
  nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 400, y: i * 500, params: params ?? {} })),
  edges: edges.map(([a, ap, b, bp], i) => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
}) as GraphDoc;
const part = (id: string): E => [id, 'part', 'w', 'parts'];

/** The settings of a node as the engine sees them: its usual ones under the stored ones. */
const full = (g: GraphDoc, id: string): Record<string, unknown> => {
  const n = g.nodes.find((x) => x.id === id)!;
  return { ...Object.fromEntries(Object.entries(registry.get(n.type)!.params as Record<string, ParamDef>).map(([k, p]) => [k, (p as { default?: unknown }).default])), ...n.params };
};
/** The room a graph without running makes of `w`: its parts written in first. */
const made = (g: GraphDoc) => roomData(full(inlineParts(g, registry), 'w'));
const decor = (g: GraphDoc) => made(g).decor.map((d) => d.kind);
const slotsOf = (g: GraphDoc) => wiredParts(g, 'w', 'room-decor').map((n) => full(g, n.id).decor);

describe('room parts', () => {
  it('hold the room\'s own settings, each in one part; walls and floor stay', () => {
    const defs = partsOf(registry, 'room-set');
    expect(defs.map((d) => d.id).sort()).toEqual(['room-decor', 'room-face', 'room-figures', 'room-light', 'room-pictures', 'room-screen', 'room-title']);
    const keys = defs.flatMap((d) => d.partSlots?.flatMap((s) => Object.values(s)) ?? Object.keys(d.params));
    expect(new Set(keys).size).toBe(keys.length);
    const left = Object.keys(room.params).filter((k) => !keys.includes(k));
    expect(left.every((k) => /^(wall|floor|ceil|back|right)/.test(k))).toBe(true);
    for (const d of defs) {
      expect(validateDef(d), d.id).toEqual([]);
      expect(d.title.length).toBeLessThanOrEqual(18);
      for (const p of Object.values(d.params as Record<string, ParamDef>)) expect(p.label!.length, d.id).toBeLessThanOrEqual(18);
    }
    expect(Object.values(registry.get('room-decor')!.params as Record<string, ParamDef>).map((p) => p.label)).toEqual(['Decor', 'Colour 1', 'Colour 2', 'Colour 3', 'Amount']);
    expect(hiddenByPart('room-set', 'decor1', room.params.decor1 as ParamDef, 'arches')).toBe(true);
    expect(hiddenByPart('room-set', 'decor2Amount', room.params.decor2Amount as ParamDef, 2, new Set(['part:room-decor']))).toBe(true);
    expect(hiddenByPart('room-set', 'wallPattern', room.params.wallPattern as ParamDef, 'hstripe')).toBe(false);
  });

  it('send their values onto the room wire, decor in wire order, as the export writes them', { timeout: 180_000 }, async () => {
    const g = mk(
      [['a', 'room-decor', { decor: 'trees', amount: 2 }], ['b', 'room-decor', { decor: 'planet' }], ['t', 'room-title', { title: 'Made Up' }], ['v', 'value', { value: 0.5 }], ['s', 'room-screen', { tv: 'gilt' }], ['l', 'room-light'], ['w', 'room-set', { decor3: 'flag' }]],
      [part('a'), part('b'), part('t'), ['v', 'value', 's', 'screenSize'], part('s'), part('l')],
    );
    const h = await harness([probe]);
    const r = await h.engine.evaluate({ graph: g, node: 'w', seconds: 0 });
    expect([...r.errors.values()]).toEqual([]);
    const data = seen!.data;
    expect(data.decor.map((d) => [d.kind, d.amount])).toEqual([['trees', 2], ['planet', 1]]);
    expect([data.title.text, data.tv.kind, data.tv.size]).toEqual(['Made Up', 'gilt', 0.5]);
    // exported: a live part stays (with the numbered ones), and an unwired one is written in
    const out = inlineParts(g, registry);
    expect(out.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'l', 's', 't', 'v', 'w']);
    const still = { ...g, nodes: g.nodes.filter((n) => n.id !== 'v'), edges: g.edges.filter((e) => e.from.node !== 'v') };
    expect(inlineParts(still, registry).nodes.map((n) => n.id)).toEqual(['w']);
    expect(made(still).decor.map((d) => d.kind)).toEqual(['trees', 'planet']);
    expect([made(still).title.text, made(still).tv.kind]).toEqual(['Made Up', 'gilt']);
  });

  it('preload the pictures a part that stays live holds', () => {
    const g = mk([['p', 'room-pictures', { pictures: ['x'] }], ['w', 'room-set'], ['n', 'nested-rooms']], [part('p'), ['w', 'room', 'n', 'rooms']]);
    expect(roomAssets(g, 'n')[0].map((a) => a.id)).toEqual(['x', 'x']);
  });

  it('do not change the picture when added, one by one', () => {
    for (const d of partsOf(registry, 'room-set')) {
      for (const look of [{}, lookParams(LOOKS[2])]) {
        const g = mk([['w', 'room-set', look]]);
        const out = addPart(g, registry, 'w', d.id).graph;
        expect(made(out), d.id).toEqual(made(g));
      }
    }
  });

  it('Room Decor: the first takes over every used slot, more are empty, six at most', () => {
    const g = mk([['w', 'room-set', lookParams(LOOKS[2])]]);
    let out = addPart(g, registry, 'w', 'room-decor').graph;
    expect(slotsOf(out)).toEqual(['rocks', 'planet', 'flag']);
    out = addPart(out, registry, 'w', 'room-decor').graph;
    expect(slotsOf(out)).toEqual(['rocks', 'planet', 'flag', 'none']);
    expect(made(out)).toEqual(made(g));
    out = addPart(addPart(out, registry, 'w', 'room-decor').graph, registry, 'w', 'room-decor').graph;
    expect(() => addPart(out, registry, 'w', 'room-decor')).toThrow(/No more than 6/);
    // added from the Add menu
    const alone = mk([['w', 'room-set'], ['d', 'room-decor']]);
    const taken = adoptPart(alone, registry, 'd');
    expect(slotsOf(taken)).toEqual(['arches']);
    const second = adoptPart({ ...taken, nodes: [...taken.nodes, { id: 'd2', type: 'room-decor', x: 0, y: 900, params: {} }] }, registry, 'd2');
    expect(slotsOf(second)).toEqual(['arches', 'none']);
    expect(made(second)).toEqual(made(alone));
  });

  it('splits into one Room Decor per used slot, in order', () => {
    const g = mk([['w', 'room-set', lookParams(LOOKS[2])]]);
    expect(partsToSplit(g, g.nodes[0], registry)).toContain('room-decor');
    const out = splitIntoParts(g, registry, 'w');
    expect(slotsOf(out)).toEqual(['rocks', 'planet', 'flag']);
    expect(made(out)).toEqual(made(g));
    expect(partsToSplit(out, out.nodes.find((n) => n.id === 'w'), registry)).toEqual([]);
  });

  it('a Look goes into the parts that hold it, adding and removing Room Decor', () => {
    let g = splitIntoParts(mk([['w', 'room-set', lookParams(LOOKS[1])], ['x', 'room-set']]), registry, 'w');
    expect(slotsOf(g)).toEqual(['beams', 'amps']);
    for (const i of [2, 7, 0]) {
      g = setThroughParts(g, registry, 'w', lookParams(LOOKS[i]));
      expect(made(g), LOOKS[i].id).toEqual(roomData({ ...full(mk([['w', 'room-set']]), 'w'), ...lookParams(LOOKS[i]) }));
      expect(slotsOf(g)).toEqual(LOOKS[i].decor.map((d) => d[0]));
      expect(g.nodes.filter((n) => n.type === 'room-decor')).toHaveLength(LOOKS[i].decor.length);
      // nothing of what a part holds is left on the room
      expect(full(g, 'w').title).toBe(full(mk([['w', 'room-set']]), 'w').title);
    }
  });

  it('a surplus Room Decor that also feeds another room is only unwired', () => {
    const g = mk([['a', 'room-decor', { decor: 'trees' }], ['b', 'room-decor', { decor: 'flag' }], ['w', 'room-set'], ['x', 'room-set']], [part('a'), part('b'), ['b', 'part', 'x', 'parts']]);
    const out = setThroughParts(g, registry, 'w', lookParams(LOOKS[0]));
    expect(slotsOf(out)).toEqual(['arches']);
    expect(wiredParts(out, 'x', 'room-decor').map((n) => n.id)).toEqual(['b']);
  });

  it('the Endless rooms template draws the same rooms as its looks', () => {
    const t = endlessRoomsGraph();
    const out = inlineParts(t, registry);
    for (const [id, look] of [['one', 0], ['two', 2], ['three', 5]] as const) {
      expect(roomData(full(out, id)), id).toEqual(roomData({ ...full(mk([['w', 'room-set']]), 'w'), ...lookParams(LOOKS[look]) }));
    }
    expect(t.edges.filter((e) => e.to.port === 'parts')).toHaveLength(3);
  });
});
