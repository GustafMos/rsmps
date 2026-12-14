import { describe, expect, it } from 'vitest';
import { valueSig } from '../engine';
import type { Region, RegionsValue } from '../types';
import { SHAPE_MAX, packRegions, packShape, shapeAt, shapeContains, shapeFromLabels, unpackRegions } from './region-shape';
import { componentsToRegions, labelComponentsEx, DETECT_PARAMS } from './track-core';

/** A `size` x `size` rgba grid with a white disc (radius r, centre c) and optionally more discs. */
function discs(size: number, list: [number, number, number][]): Uint8Array {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const on = list.some(([cx, cy, r]) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r);
      d.set([on ? 255 : 0, 0, 0, 255], (y * size + x) * 4);
    }
  }
  return d;
}
const OPTS = { minSize: 0, maxSize: 100, maxCount: 8, mergeDistance: 0, padding: 0, sort: 'left' };

describe('region shapes: packing', () => {
  it('packs cells into bits, row 0 on top, and reads them back', () => {
    const s = packShape([1, 0, 0, 0, 0, 1], 3, 2)!;
    expect(s.w).toBe(3);
    expect(s.h).toBe(2);
    expect(shapeAt(s, 0, 0)).toBe(true);
    expect(shapeAt(s, 1, 0)).toBe(false);
    expect(shapeAt(s, 2, 1)).toBe(true);
    expect(shapeAt(s, 99, 99)).toBe(true); // clamped to the nearest cell
    expect(shapeContains(s, 0.1, 0.1)).toBe(true);
    expect(shapeContains(s, 0.9, 0.1)).toBe(false);
    expect(shapeContains(s, 1.2, 0.1)).toBe(false);
  });
  it('an empty grid is no shape; the key names the bits', () => {
    expect(packShape([0, 0, 0, 0], 2, 2)).toBeUndefined();
    const a = packShape([1, 0, 0, 1], 2, 2)!;
    const b = packShape([1, 0, 0, 1], 2, 2)!;
    const c = packShape([0, 1, 1, 0], 2, 2)!;
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
  });
  it('a disc in a square box becomes a round shape (corners out, middle in)', () => {
    const grid = discs(64, [[32, 32, 20]]);
    const { comps, labels } = labelComponentsEx(grid, 64, 64, 128);
    const [r] = componentsToRegions(comps, 64, 64, OPTS, 'blob', labels);
    expect(r.shape).toBeDefined();
    const s = r.shape!;
    expect(s.w).toBeLessThanOrEqual(SHAPE_MAX);
    expect(shapeContains(s, 0.5, 0.5)).toBe(true);
    expect(shapeContains(s, 0.03, 0.03)).toBe(false);
    expect(shapeContains(s, 0.97, 0.97)).toBe(false);
    expect(shapeContains(s, 0.5, 0.03)).toBe(true);
  });
  it('a region holds only its own islands: a ring around a dot is a ring, not a disc', () => {
    const grid = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const d = Math.hypot(x + 0.5 - 32, y + 0.5 - 32);
        const on = (d <= 28 && d >= 18) || d <= 6;
        grid.set([on ? 255 : 0, 0, 0, 255], (y * 64 + x) * 4);
      }
    }
    const { comps, labels } = labelComponentsEx(grid, 64, 64, 128);
    const regions = componentsToRegions(comps, 64, 64, { ...OPTS, mergeDistance: -1 }, 'blob', labels); // below 0: never join
    expect(regions).toHaveLength(2);
    const ring = regions.find((r) => r.box[2] - r.box[0] > 0.8)!;
    expect(shapeContains(ring.shape!, 0.5, 0.5)).toBe(false); // the dot in the middle is another region
    expect(shapeContains(ring.shape!, 0.5, 0.05)).toBe(true);
    const merged = componentsToRegions(comps, 64, 64, { ...OPTS, mergeDistance: 0 }, 'blob', labels);
    expect(merged).toHaveLength(1);
    expect(shapeContains(merged[0].shape!, 0.5, 0.5)).toBe(true); // joined: the shape holds both
  });
  it('shapeFromLabels with nothing inside gives no shape', () => {
    expect(shapeFromLabels(new Int32Array(16), 4, 4, [0, 0, 1, 1], [1])).toBeUndefined();
  });
  it('regions without outlines are plain objects as before', () => {
    const grid = new Uint8Array(16 * 16 * 4);
    const { comps } = labelComponentsEx(grid, 16, 16, 128);
    expect(componentsToRegions(comps, 16, 16, OPTS, 'x')).toEqual([]);
    const one = componentsToRegions([{ x0: 1, y0: 1, x1: 3, y1: 3, area: 9, sum: 9 }], 16, 16, OPTS, 'x');
    expect('shape' in one[0]).toBe(false);
    expect(DETECT_PARAMS.sort.default).toBe('score');
  });
});

describe('region shapes: JSON and cache keys', () => {
  const shape = packShape(Array.from({ length: 100 }, (_, i) => (i % 3 === 0 ? 1 : 0)), 10, 10)!;
  const items: Region[] = [
    { id: 1, label: 'a', score: 0.5, box: [0, 0, 0.5, 0.5], shape },
    { id: 2, label: 'b', score: 0.5, box: [0.5, 0.5, 1, 1] },
  ];
  it('survives packRegions / JSON / unpackRegions', () => {
    const back = unpackRegions(JSON.parse(JSON.stringify(packRegions(items))));
    expect(back[0].shape).toEqual(shape);
    expect(back[1]).toEqual(items[1]);
    expect('shape' in back[1]).toBe(false);
  });
  it('results stored without shapes, or with a damaged shape, just have none', () => {
    expect(unpackRegions([{ id: 1, label: 'a', score: 1, box: [0, 0, 1, 1] }])[0].shape).toBeUndefined();
    expect(unpackRegions([{ id: 1, label: 'a', score: 1, box: [0, 0, 1, 1], shape: { w: 10, h: 10, b64: 'AA==', key: 'x' } }])[0].shape).toBeUndefined();
    expect(unpackRegions([{ id: 1, label: 'a', score: 1, box: [0, 0, 1, 1], shape: { w: 9999, h: 1, b64: '', key: 'x' } }])[0].shape).toBeUndefined();
  });
  it('the cache key sees a different shape, and reads the key not the bits', () => {
    const other = packShape(Array.from({ length: 100 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 10, 10)!;
    const a: RegionsValue = { kind: 'regions', items };
    const b: RegionsValue = { kind: 'regions', items: [{ ...items[0], shape: other }, items[1]] };
    const same: RegionsValue = { kind: 'regions', items: [{ ...items[0], shape: { ...shape, bits: new Uint8Array(shape.bits) } }, items[1]] };
    expect(valueSig(a, '')).not.toBe(valueSig(b, ''));
    expect(valueSig(a, '')).toBe(valueSig(same, ''));
    expect(valueSig(a, '')).toContain(shape.key);
    // regions without shapes keep the plain signature
    const plain: RegionsValue = { kind: 'regions', items: [items[1]] };
    expect(valueSig(plain, '')).not.toContain('shape');
  });
});
