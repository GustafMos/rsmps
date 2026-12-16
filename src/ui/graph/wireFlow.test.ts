import { describe, expect, it } from 'vitest';
import { MAX_MOVING, pickMoving, upstreamWires, wireStates, type WireState } from './wireFlow';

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
