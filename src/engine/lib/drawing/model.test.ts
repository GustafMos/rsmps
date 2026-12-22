import { describe, expect, it } from 'vitest';
import { bounds, makeEllipse, makeLine, makeRect, MAX_ITEMS, MAX_POINTS, readItems, sampleItems, simplify, transform, type Item } from './model';

describe('drawing model', () => {
  it('cleans whatever a file holds', () => {
    expect(readItems(null)).toEqual([]);
    expect(readItems('x')).toEqual([]);
    const got = readItems([null, 3, { subs: 'no' }, { subs: [{ p: [] }] }, { subs: [{ p: [0, 0, NaN, 1, 0.5, 0.5, 7], w: [2, 0.5, -1], closed: 1 }], stroke: [2, 0, 0], fill: 'red', width: -1, rule: 'x' }]);
    expect(got).toEqual([{ id: 'i0', subs: [{ p: [0, 0, 0.5, 0.5], w: [1, 0] }], stroke: [1, 0, 0, 1], width: 0 }]);
  });

  it('applies the item and point caps', () => {
    const one = { subs: [{ p: [0, 0] }] };
    expect(readItems(Array(MAX_ITEMS + 10).fill(one))).toHaveLength(MAX_ITEMS);
    const long = { subs: [{ p: Array(MAX_POINTS).fill(0) }] };
    const got = readItems([long, long, long]);
    expect(got.reduce((n, i) => n + i.subs[0].p.length / 2, 0)).toBe(MAX_POINTS);
  });

  it('keeps the sample inside the frame, and it survives a round trip', () => {
    const items = sampleItems();
    const b = bounds(items)!;
    for (const v of [b.x0, b.y0, b.x1, b.y1]) expect(Math.abs(v)).toBeLessThan(0.5);
    expect(readItems(JSON.parse(JSON.stringify(items)))).toEqual(items);
    expect(new Set(items.flatMap((i) => (i.stroke ? [i.stroke.join()] : []))).size).toBeGreaterThanOrEqual(3);
  });

  it('makes shapes from a box, moves them and boxes them', () => {
    const box = { x0: -0.2, y0: -0.1, x1: 0.2, y1: 0.1 };
    expect(makeLine(box, { id: 'a' }).subs[0].p).toEqual([-0.2, -0.1, 0.2, 0.1]);
    expect(makeRect(box, { id: 'a' }).subs[0].closed).toBe(true);
    const e = makeEllipse(box, { id: 'a', width: 0.02, stroke: [1, 1, 1, 1] });
    expect(e.subs[0].p).toHaveLength(128);
    for (const [k, v] of Object.entries({ x0: -0.21, y0: -0.11, x1: 0.21, y1: 0.11 })) expect(bounds([e])![k as 'x0']).toBeCloseTo(v);
    const moved = transform([e], [2, 0, 0, 2, 1, 0])[0];
    expect(moved.width).toBe(0.04);
    expect(bounds([moved])!.x0).toBeCloseTo(0.58);
    expect(bounds([])).toBeNull();
  });

  it('simplifies a line but keeps corners and pressure', () => {
    const p = Array.from({ length: 101 }, (_, i) => [i / 100, 0]).flat();
    expect(simplify({ p }, 0.001).p).toEqual([0, 0, 1, 0]);
    const w: Item['subs'][0]['w'] = Array.from({ length: 101 }, (_, i) => (i === 50 ? 1 : 0.2));
    expect(simplify({ p, w }, 0.001).w).toContain(1);
    expect(simplify({ p: [0, 0, 0.5, 0.5, 1, 0] }, 0.001).p).toHaveLength(6);
  });
});
