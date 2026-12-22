/**
 * Screen Touch fed by the Screen Wall's Touches wire: the loop that goes round (touch -> shape -> stack -> wall -> touches -> touch), its
 * values beside the old room path, caching, and the file loader. GPU tests.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { addNode, connect, connectError, createGraph, updateNode } from '../../graph';
import { makeGroup } from '../../group';
import { harness, renderedNodes, type Harness } from '../../testing';
import type { GraphDoc, Host, PointsValue } from '../../types';
import { parseProjectText } from '../../../io/projects';
import { liveNodeIds, stampLive } from '../../../io/live-stamp';
import { WallTouchState } from '../../../io/wall-touch';
import { withoutIllegalCycles } from '../../cycles';
import type { WallScreen } from '../../lib/wall-layout';

const ROOM = 'abcdefghjk';
const OTHER = 'mnpqrstuvw';
const phone = (id: string, x0: number): WallScreen => ({ id, name: id, code: 0, w: 300, h: 450, on: true, quad: [[x0, 0.2], [x0 + 0.2, 0.2], [x0 + 0.2, 0.8], [x0, 0.8]] });
const states = new Map<string, WallTouchState>();
function room(id: string, fit: 'fill' | 'stretch' = 'fill'): WallTouchState {
  const s = new WallTouchState();
  s.setLayout({ screens: [phone('a', 0.05), phone('b', 0.55)], aspect: 2, pw: 1920, ph: 960, fit });
  states.set(id, s);
  return s;
}
const signal: NonNullable<Host['signal']> = (nodeId, name) => (name === 'export' ? 0 : (states.get(nodeId.slice(5))?.signal(name, 0) ?? 0));
const tap = (s: WallTouchState, screen: string, x: number, y: number) => s.apply(screen, [{ id: 0, x, y, down: true }], 0);

let t: Harness;
beforeAll(async () => {
  t = await harness([], { assetInfo: () => null, assetFrame: async () => null, signal });
});

type Ids = { noise: string; wall: string; touch: string; ring: string; stack: string };
/** The whole round, on one wall. `wired` false = the older way: the Screen Touch names the room. */
function chain(wired = true, fit: 'fill' | 'stretch' = 'fill', session = ROOM) {
  let g = createGraph('t');
  const add = (type: string, params: Record<string, unknown> = {}) => {
    const r = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
    g = r.graph;
    return r.node.id;
  };
  const wire = (a: string, ap: string, b: string, bp: string) => (g = connect(g, t.registry, { node: a, port: ap }, { node: b, port: bp }));
  const ids: Ids = {
    noise: add('noise'),
    wall: add('screen-wall', { session, fit }),
    touch: add('screen-touch', wired ? {} : { room: session }),
    ring: add('shape', { kind: 'ring', width: 0.2, height: 0.2 }),
    stack: add('stack'),
  };
  wire(ids.noise, 'image', ids.touch, 'picture');
  wire(ids.noise, 'image', ids.ring, 'size');
  wire(ids.noise, 'image', ids.stack, 'images');
  wire(ids.ring, 'image', ids.stack, 'images');
  wire(ids.stack, 'image', ids.wall, 'image');
  wire(ids.touch, 'position', ids.ring, '@xyz');
  wire(ids.touch, 'touching', ids.stack, 'opacity');
  if (wired) wire(ids.wall, 'touches', ids.touch, 'touches'); // closes the loop: accepted
  return { g, ids };
}
let tick = 0;
/** As the player does it: the live nodes stamped, then evaluated. */
async function play(g: GraphDoc, node: string, port?: string) {
  const r = await t.engine.evaluate({ graph: stampLive(g, liveNodeIds(g, t.registry), ++tick), node, port });
  expect([...r.errors.entries()]).toEqual([]);
  return r;
}
const value = async <T>(g: GraphDoc, node: string, port: string) => (await play(g, node, port)).value as T;

describe('the round wire', () => {
  it('is accepted, and the touch follows the finger with no lag', async () => {
    const s = room(ROOM);
    const { g, ids } = chain();
    expect(await value(g, ids.touch, 'touching')).toBe(0);
    tap(s, 'a', 0.5, 0.5);
    const first = await value<number[]>(g, ids.touch, 'position'); // the very next evaluation, same frame
    expect(first[0]).toBeCloseTo(0.15, 5);
    await play(g, ids.wall);
    tap(s, 'a', 0.9, 0.5);
    expect((await value<number[]>(g, ids.touch, 'position'))[0]).toBeCloseTo(0.23, 5);
    expect(await value(g, ids.touch, 'touching')).toBe(1);
  });

  it('a wire that would need the picture itself is still refused', () => {
    const { g, ids } = chain();
    expect(connectError(g, t.registry, { node: ids.wall, port: 'image' }, { node: ids.touch, port: 'picture' })).toBe('That would create a loop');
  });

  it.each(['fill', 'stretch'] as const)('gives the same values as the room path (%s wall)', async (fit) => {
    const s = room(ROOM, fit);
    tap(s, 'a', 0.5, 0.1);
    s.apply('b', [{ id: 1, x: 0.3, y: 0.9, down: true }], 0);
    const a = chain(true, fit);
    const b = chain(false, fit);
    for (const port of ['position', 'touching', 'tap', 'count']) expect(await value(a.g, a.ids.touch, port)).toEqual(await value(b.g, b.ids.touch, port));
    const pa = await value<PointsValue>(a.g, a.ids.touch, 'touches');
    const pb = await value<PointsValue>(b.g, b.ids.touch, 'touches');
    expect(pa.count).toBe(2);
    expect([...pa.P]).toEqual([...pb.P]);
    expect(pa.attrs).toEqual(pb.attrs);
  });

  it('the wall\'s own Touches are plain points on the wall\'s shape, made without the picture', async () => {
    const s = room(ROOM);
    tap(s, 'a', 0.5, 0.5);
    const { g, ids } = chain();
    const r = await play(g, ids.wall, 'touches');
    const pts = r.value as PointsValue;
    expect(pts.count).toBe(1);
    expect(pts.P[0]).toBeCloseTo((0.15 - 0.5) * 4, 5);
    expect(Object.keys(pts.attrs).sort()).toEqual(['age', 'id', 'screen']);
    expect(renderedNodes(r)).toEqual([ids.wall]); // nothing upstream of the picture ran
  });

  it('the picture is rendered at most once per frame, and not again while the fingers stand still', async () => {
    const def = t.registry.get('screen-wall')!;
    const real = def.render!;
    const calls = { slot: 0, main: 0 };
    const spy = vi.spyOn(def, 'render').mockImplementation((ctx) => {
      calls[ctx.part === 'slot' ? 'slot' : 'main']++;
      return real(ctx);
    });
    const s = room(ROOM);
    tap(s, 'a', 0.5, 0.5);
    const { g, ids } = chain();
    await play(g, ids.wall);
    expect(calls).toEqual({ slot: 1, main: 1 });
    for (let i = 0; i < 5; i++) await play(g, ids.wall);
    expect(calls).toEqual({ slot: 6, main: 1 }); // the fingers are read every frame, the picture is kept
    tap(s, 'a', 0.9, 0.5);
    const moved = renderedNodes(await play(g, ids.wall));
    expect(moved).toContain(ids.ring);
    expect(calls).toEqual({ slot: 7, main: 2 });
    spy.mockRestore();
  });

  it('two walls stay apart', async () => {
    const s1 = room(ROOM);
    room(OTHER);
    tap(s1, 'a', 0.5, 0.5);
    let { g, ids } = chain();
    const w2 = addNode(g, t.registry, 'screen-wall', { x: 0, y: 0 }, { session: OTHER });
    const t2 = addNode(w2.graph, t.registry, 'screen-touch', { x: 0, y: 0 });
    g = connect(t2.graph, t.registry, { node: w2.node.id, port: 'touches' }, { node: t2.node.id, port: 'touches' });
    expect(await value(g, ids.touch, 'count')).toBe(1);
    expect(await value(g, t2.node.id, 'count')).toBe(0);
  });

  it('a wired Screen Touch ignores its room, and a switched-off wall gives nothing', async () => {
    const s = room(ROOM);
    tap(s, 'a', 0.5, 0.5);
    let { g, ids } = chain();
    g = updateNode(g, ids.touch, { params: { room: ROOM } });
    g = updateNode(g, ids.wall, { bypass: true });
    expect(await value(g, ids.touch, 'count')).toBe(0);
  });

  it('works with Screen Touch and the ring inside a group, the wall outside', async () => {
    const s = room(ROOM);
    tap(s, 'a', 0.5, 0.5);
    const { g, ids } = chain();
    const grouped = makeGroup(g, t.registry, [ids.touch, ids.ring, ids.stack]);
    expect(withoutIllegalCycles(grouped.graph, t.registry).removed).toBe(0);
    const r = await play(grouped.graph, ids.wall);
    expect(renderedNodes(r).some((x) => x.endsWith(`/${ids.touch}`))).toBe(true);
  });
});

describe('a wall without the wire', () => {
  it('is not live, and stays cached', async () => {
    room(ROOM);
    const { g, ids } = chain(false);
    expect([...liveNodeIds(g, t.registry)]).toEqual([ids.touch]);
    let only = createGraph('t');
    const n = addNode(only, t.registry, 'noise');
    const w = addNode(n.graph, t.registry, 'screen-wall', { x: 0, y: 0 }, { session: ROOM });
    only = connect(w.graph, t.registry, { node: n.node.id, port: 'image' }, { node: w.node.id, port: 'image' });
    expect(liveNodeIds(only, t.registry).size).toBe(0);
    expect(w.node.params).not.toHaveProperty('liveTick');
    await play(only, w.node.id);
    expect(renderedNodes(await play(only, w.node.id))).toEqual([]);
  });

  it('an older project that names the room is unchanged', async () => {
    const s = room(ROOM);
    tap(s, 'a', 0.5, 0.5);
    const { g, ids } = chain(false);
    expect((await value<number[]>(g, ids.touch, 'position'))[0]).toBeCloseTo(0.15, 5);
  });
});

describe('a hand-made file with the loop', () => {
  it('survives the file loader untouched', () => {
    const { g } = chain();
    expect(withoutIllegalCycles(g, t.registry)).toEqual({ graph: g, removed: 0 });
    const notes: string[] = [];
    const loaded = parseProjectText(JSON.stringify(g), 'x.json', { registry: t.registry, notes });
    expect(loaded.edges).toHaveLength(g.edges.length);
    expect(notes).toEqual([]);
  });
});
