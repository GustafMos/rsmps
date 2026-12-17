import { describe, expect, it } from 'vitest';
import { childrenOf, delayChanged, directMaxOf, emptyPlan, forwarding, pathDelays, planTree, routingOf, syncDelays, viaLabel, screenInput, type TreeScreen } from './wall-tree';

const scr = (n: number, o: Partial<TreeScreen> = {}): TreeScreen[] => Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, hopMs: 20, lan: true, bad: false, ...o }));
const depth = (p: Map<string, string | null>, id: string) => { let d = 1; let q = p.get(id) ?? null; while (q) { d++; q = p.get(q) ?? null; } return d; };

describe('forwarding', () => {
  it('passes on only above directMax, and never in direct mode', () => {
    expect(forwarding('auto', 4, 4)).toBe(false);
    expect(forwarding('auto', 5, 4)).toBe(true);
    expect(forwarding('tree', 3, 4)).toBe(false);
    expect(forwarding('tree', 5, 4)).toBe(true);
    expect(forwarding('direct', 30, 4)).toBe(false);
  });
  it('reads the settings safely', () => {
    expect(routingOf('x')).toBe('auto');
    expect(routingOf('tree')).toBe('tree');
    expect(directMaxOf(99)).toBe(16);
    expect(directMaxOf(0)).toBe(1);
    expect(directMaxOf('a')).toBe(4);
  });
});

describe('planTree', () => {
  it('feeds everyone directly when not forwarding', () => {
    const p = planTree(scr(10), emptyPlan(), 0, false);
    expect([...p.parent.values()].every((v) => v === null)).toBe(true);
  });
  it('feeds directMax screens, the rest hang below with at most 2 children and depth 3', () => {
    const p = planTree(scr(20), emptyPlan(), 0, true);
    expect([...p.parent.values()].filter((v) => v === null).length).toBe(4);
    for (const id of p.parent.keys()) expect(depth(p.parent, id)).toBeLessThanOrEqual(3);
    for (const k of childrenOf(p, [...p.parent.keys()]).values()) expect(k.length).toBeLessThanOrEqual(2);
  });
  it('sends the overflow direct (as new roots) when the tree is full, above 28 screens', () => {
    const p = planTree(scr(40), emptyPlan(), 0, true);
    expect([...p.parent.values()].filter((v) => v === null).length).toBe(6); // 4 trees of 7, then 12 more: two more roots with 6 below them
    for (const id of p.parent.keys()) expect(depth(p.parent, id)).toBeLessThanOrEqual(3);
  });
  it('prefers a parent with low delay on the same network', () => {
    const s: TreeScreen[] = [
      { id: 'a', hopMs: 200, lan: true, bad: false },
      { id: 'b', hopMs: 10, lan: true, bad: false },
      { id: 'c', hopMs: 10, lan: false, bad: false },
      { id: 'd', hopMs: 10, lan: false, bad: false },
      { id: 'e', hopMs: 30, lan: true, bad: false },
    ];
    const p = planTree(s, emptyPlan(), 0, true, { directMax: 4, childMax: 2, maxDepth: 3, moveCooldownMs: 20000 });
    expect(p.parent.get('e')).toBe('b');
    const t = planTree([...s.slice(0, 4), { ...s[4], lan: false }], emptyPlan(), 0, true, { directMax: 4, childMax: 2, maxDepth: 3, moveCooldownMs: 20000 });
    expect(['c', 'd']).toContain(t.parent.get('e'));
  });
  it('keeps the plan while nothing changes', () => {
    const s = scr(9);
    const a = planTree(s, emptyPlan(), 0, true);
    const b = planTree(s, a, 5000, true);
    expect([...b.parent]).toEqual([...a.parent]);
  });
  it('moves a bad forwarded screen to another parent, once per 20 s', () => {
    const s = scr(8);
    const a = planTree(s, emptyPlan(), 0, true);
    const id = [...a.parent].find(([, v]) => v !== null)![0];
    const old = a.parent.get(id)!;
    const bad = s.map((x) => (x.id === id ? { ...x, bad: true } : x));
    const b = planTree(bad, a, 1000, true); // 1 s after being placed: too soon
    expect(b.parent.get(id)).toBe(old);
    const c = planTree(bad, b, 25_000, true);
    expect(c.parent.get(id)).not.toBe(old);
    const d = planTree(bad, c, 30_000, true); // moved 5 s ago, still bad: stays
    expect(d.parent.get(id)).toBe(c.parent.get(id));
  });
  it('sends a bad screen direct, above directMax, when nobody else can take it', () => {
    const s = scr(5);
    const a = planTree(s, emptyPlan(), 0, true);
    const id = 's5';
    expect(a.parent.get(id)).not.toBeNull();
    // every other screen is bad as a parent
    const bad = s.map((x) => ({ ...x, bad: true }));
    const b = planTree(bad, a, 40_000, true);
    expect(b.parent.get(id)).toBeNull();
    expect([...b.parent.values()].filter((v) => v === null).length).toBe(5);
    const c = planTree(bad, b, 90_000, true);
    expect(c.parent.get(id)).toBeNull(); // stays
  });
  it('places the children of a screen that left, at once', () => {
    const s = scr(9);
    const a = planTree(s, emptyPlan(), 0, true);
    const parentId = [...a.parent.values()].find((v) => v !== null)!;
    const rest = s.filter((x) => x.id !== parentId);
    const b = planTree(rest, a, 1000, true);
    expect([...b.parent.keys()].sort()).toEqual(rest.map((x) => x.id).sort());
    for (const [id, p] of b.parent) { if (p) expect(b.parent.has(p)).toBe(true); expect(depth(b.parent, id)).toBeLessThanOrEqual(3); }
  });
  it('goes back to direct when the wall shrinks to directMax', () => {
    const a = planTree(scr(8), emptyPlan(), 0, true);
    const b = planTree(scr(4), a, 100, forwarding('auto', 4, 4));
    expect([...b.parent.values()].every((v) => v === null)).toBe(true);
  });
  it('moves extra direct screens under others when the wall grows past directMax', () => {
    const a = planTree(scr(4), emptyPlan(), 0, false);
    const b = planTree(scr(6), a, 100, true);
    expect([...b.parent.values()].filter((v) => v === null).length).toBe(4);
  });
});

describe('delays', () => {
  it('adds hops up the tree', () => {
    const parent = new Map<string, string | null>([['a', null], ['b', 'a'], ['c', 'b']]);
    const d = pathDelays(parent, (id) => ({ a: 10, b: 20, c: 30 })[id] ?? null);
    expect(d.get('a')).toBe(10);
    expect(d.get('b')).toBe(10 + 40 + 20);
    expect(d.get('c')).toBe(70 + 40 + 30);
  });
  it('does not loop on a broken tree', () => {
    const d = pathDelays(new Map<string, string | null>([['a', 'b'], ['b', 'a']]), () => 5);
    expect(d.size).toBe(2);
  });
  it('makes everyone wait up to the slowest, capped', () => {
    const d = syncDelays(new Map([['a', 20], ['b', 100], ['c', 300]]));
    expect([d.get('a'), d.get('b'), d.get('c')]).toEqual([280, 200, 0]);
    const e = syncDelays(new Map([['a', 20], ['b', 900]]));
    expect([e.get('a'), e.get('b')]).toEqual([380, 0]);
  });
  it('only resends a delay when it moved enough', () => {
    expect(delayChanged(undefined, 0)).toBe(false);
    expect(delayChanged(undefined, 50)).toBe(true);
    expect(delayChanged(100, 110)).toBe(false);
    expect(delayChanged(100, 130)).toBe(true);
  });
});

describe('words and input', () => {
  it('says how a forwarded screen is fed', () => {
    expect(viaLabel(null, 40)).toBe('');
    expect(viaLabel('Screen 2', 80.4)).toBe('via Screen 2 · 80 ms');
    expect(viaLabel('Screen 2', null)).toBe('via Screen 2');
  });
  it('builds planner input from the screen report first', () => {
    const h = { route: 'unknown' as const, rttMs: 600, lossPct: 0, fps: 30, stalledMs: 0, sameLan: false };
    expect(screenInput('s1', { health: h, lan: true }, null, true)).toEqual({ id: 's1', hopMs: 300, lan: true, bad: true });
    expect(screenInput('s2', null, { ...h, rttMs: 20, sameLan: true }, false)).toEqual({ id: 's2', hopMs: 10, lan: true, bad: false });
  });
});
