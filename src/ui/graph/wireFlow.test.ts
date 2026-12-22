import { describe, expect, it } from 'vitest';
import { MAX_MOVING, bypassPasses, pickMoving, resolveWires, upstreamNodes, upstreamWires, viewedAtLevel, wireStates, type WireState } from './wireFlow';

const e = (id: string, a: string, b: string) => ({ id, from: { node: a, port: 'out' }, to: { node: b, port: 'in' } });
const base = { fullId: (id: string) => id, bypassed: new Set<string>(), active: new Set<string>(), frozen: new Set<string>(), playing: false, ran: new Set<string>() };

describe('wire states', () => {
  const edges = [e('w1', 'a', 'b'), e('w2', 'b', 'c')];
  it('plain wires are still', () => {
    expect([...wireStates({ ...base, edges }).values()]).toEqual(['still', 'still']);
  });
  it('a switched-off node at either end turns its wires off', () => {
    const s = wireStates({ ...base, edges, bypassed: new Set(['b']) });
    expect(s.get('w1')).toBe('off'); // goes INTO b
    expect(s.get('w2')).toBe('off'); // comes FROM b
  });
  it('a running job on the source node: computing (beats cached and live)', () => {
    const s = wireStates({ ...base, edges, active: new Set(['a']), frozen: new Set(['a']), playing: true, ran: new Set(['a']) });
    expect(s.get('w1')).toBe('computing');
  });
  it('a current bake node: its own wire is cached', () => {
    expect(wireStates({ ...base, edges, baked: new Set(['a']) }).get('w1')).toBe('cached');
  });
  it('frozen source: cached', () => {
    expect(wireStates({ ...base, edges, frozen: new Set(['a']) }).get('w1')).toBe('cached');
  });
  it('live only while playing AND the source ran; a node that did not run is still', () => {
    expect(wireStates({ ...base, edges, ran: new Set(['a']) }).get('w1')).toBe('still'); // not playing
    const s = wireStates({ ...base, edges, playing: true, ran: new Set(['a']) });
    expect(s.get('w1')).toBe('live');
    expect(s.get('w2')).toBe('still');
  });
  it('uses the full id (inside a group) to look up jobs and runs', () => {
    const s = wireStates({ ...base, edges, fullId: (id) => `g/${id}`, playing: true, ran: new Set(['g/a']) });
    expect(s.get('w1')).toBe('live');
  });
});

describe('moving wires', () => {
  it('caps the moving wires, upstream of the viewed node first', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `w${i}`);
    const states = new Map<string, WireState>(ids.map((id) => [id, 'live']));
    const up = new Set(['w90', 'w91']);
    const m = pickMoving(ids, states, up);
    expect(m.size).toBe(MAX_MOVING);
    expect(m.has('w90') && m.has('w91')).toBe(true);
    expect(m.has('w0')).toBe(true);
    expect(m.has('w60')).toBe(false);
  });
  it('only live and computing wires can move', () => {
    const states = new Map<string, WireState>([['a', 'cached'], ['b', 'still'], ['c', 'off'], ['d', 'computing']]);
    expect([...pickMoving(['a', 'b', 'c', 'd'], states, new Set())]).toEqual(['d']);
  });
  it('finds the wires leading into a node', () => {
    const edges = [e('w1', 'a', 'b'), e('w2', 'b', 'c'), e('w3', 'x', 'y'), e('w4', 'c', 'c2')];
    expect([...upstreamWires(edges, 'c')].sort()).toEqual(['w1', 'w2']);
    expect(upstreamWires(edges, null).size).toBe(0);
  });
});

describe('live without timings (the Speed panel is closed)', () => {
  const edges = [e('w1', 'a', 'b'), e('w2', 'b', 'c')];
  it('playing and upstream of the view: live, with nothing in `ran`', () => {
    const s = wireStates({ ...base, edges, playing: true, drawn: new Set(['a', 'b']) });
    expect([s.get('w1'), s.get('w2')]).toEqual(['live', 'live']);
  });
  it('not playing, or a still view (empty drawn set): still', () => {
    expect(wireStates({ ...base, edges, drawn: new Set(['a', 'b']) }).get('w1')).toBe('still');
    expect(wireStates({ ...base, edges, playing: true, drawn: new Set() }).get('w1')).toBe('still');
  });
  it('a node outside the drawn set stays still', () => {
    expect(wireStates({ ...base, edges, playing: true, drawn: new Set(['a']) }).get('w2')).toBe('still');
  });
  it('finds the nodes upstream of the view and the node of this level it sits in', () => {
    const es = [e('w1', 'a', 'b'), e('w2', 'b', 'c'), e('w3', 'x', 'y')];
    expect([...upstreamNodes(es, 'c')].sort()).toEqual(['a', 'b']);
    expect(upstreamNodes(es, null).size).toBe(0);
    expect(viewedAtLevel('g/n', '')).toBe('g');
    expect(viewedAtLevel('g/n', 'g/')).toBe('n');
    expect(viewedAtLevel('h/n', 'g/')).toBeNull();
    expect(viewedAtLevel(null, '')).toBeNull();
  });
});

describe('bypassed nodes that pass the picture on', () => {
  // a -> b(bypassed) -> c, and x -> b's second input (not passed)
  const edges = [
    { id: 'w1', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'in' } },
    { id: 'w2', from: { node: 'b', port: 'out' }, to: { node: 'c', port: 'in' } },
    { id: 'w3', from: { node: 'x', port: 'out' }, to: { node: 'b', port: 'mask' } },
  ];
  const passes = new Map([['b', new Map([['in', 'out']])]]);
  const inp = { ...base, edges, bypassed: new Set(['b']), passes };
  it('the engine rule: each input goes to the first free output of its type', () => {
    const def = { inputs: { in: { type: 'color' }, mask: { type: 'mask' }, in2: { type: 'color' } }, outputs: { out: { type: 'color' }, side: { type: 'color', slot: true } } };
    expect([...bypassPasses(def)]).toEqual([['in', 'out']]);
    expect(bypassPasses({ inputs: {}, outputs: { out: { type: 'color' } } }).size).toBe(0);
  });
  it('pass-through wires are skip, the other input stays off', () => {
    const s = wireStates(inp);
    expect([s.get('w1'), s.get('w2'), s.get('w3')]).toEqual(['skip', 'skip', 'off']);
  });
  it('a bypassed node that passes nothing keeps off', () => {
    const s = wireStates({ ...inp, passes: new Map() });
    expect([s.get('w1'), s.get('w2')]).toEqual(['off', 'off']);
  });
  it('a bypassed source (no wired pass-through input) is off on its outgoing wire', () => {
    const s = wireStates({ ...inp, edges: [edges[1]] });
    expect(s.get('w2')).toBe('off');
  });
  it('skip wires follow the real source behind the switched-off node', () => {
    const live = resolveWires({ ...inp, playing: true, drawn: new Set(['a']) });
    expect([...live.skipLive].sort()).toEqual(['w1', 'w2']);
    const none = resolveWires({ ...inp, playing: true, drawn: new Set() });
    expect(none.skipLive.size).toBe(0);
    const comp = resolveWires({ ...inp, active: new Set(['a']) });
    expect(comp.skipLive.has('w2')).toBe(true);
  });
  it('wires further downstream are not touched', () => {
    const s = wireStates({ ...inp, edges: [...edges, e('w4', 'c', 'd')], playing: true, drawn: new Set(['a', 'c']) });
    expect(s.get('w4')).toBe('live');
  });
  it('a chain of two switched-off nodes is see-through', () => {
    const chain = [
      { id: 'p', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'in' } },
      { id: 'q', from: { node: 'b', port: 'out' }, to: { node: 'b2', port: 'in' } },
      { id: 'r', from: { node: 'b2', port: 'out' }, to: { node: 'c', port: 'in' } },
    ];
    const r = resolveWires({ ...base, edges: chain, bypassed: new Set(['b', 'b2']), passes: new Map([['b', new Map([['in', 'out']])], ['b2', new Map([['in', 'out']])]]), playing: true, drawn: new Set(['a']) });
    expect([...r.states.values()]).toEqual(['skip', 'skip', 'skip']);
    expect(r.skipLive.size).toBe(3);
  });
  it('only skip wires with a live source may move', () => {
    const states = new Map<string, WireState>([['w1', 'skip'], ['w2', 'skip']]);
    expect([...pickMoving(['w1', 'w2'], states, new Set(), MAX_MOVING, new Set(['w2']))]).toEqual(['w2']);
    expect(pickMoving(['w1', 'w2'], states, new Set()).size).toBe(0);
  });
});
