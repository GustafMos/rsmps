import { describe, expect, it } from 'vitest';
import { valueSig } from '../engine';
import type { Region, RegionsValue } from '../types';
import { SHAPE_MAX, packRegions, packShape, resampleShape, shapeAt, shapeContains, shapeFromLabels, unpackRegions } from './region-shape';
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
    const dict = {};
    const packed = JSON.parse(JSON.stringify({ shapes: dict, regions: packRegions(items, dict) }));
    const back = unpackRegions(packed.regions, packed.shapes);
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

describe('region shapes: resample and dedupe', () => {
  const disc = packShape(Array.from({ length: 20 * 20 }, (_, i) => (Math.hypot((i % 20) + 0.5 - 10, Math.floor(i / 20) + 0.5 - 10) <= 9.5 ? 1 : 0)), 20, 20)!;
  it('growing the box keeps the disc the same size in the picture', () => {
    const old: [number, number, number, number] = [0.4, 0.4, 0.6, 0.6];
    const grown: [number, number, number, number] = [0.3, 0.4, 0.7, 0.6]; // twice as wide, same height
    const r = resampleShape(disc, old, grown)!;
    expect(r.w).toBe(40);
    expect(r.h).toBe(20);
    // picture x 0.5 is the middle; the disc spans 0.4..0.6 in the picture
    expect(shapeContains(r, (0.5 - 0.3) / 0.4, 0.5)).toBe(true);
    expect(shapeContains(r, (0.42 - 0.3) / 0.4, 0.5)).toBe(true);
    expect(shapeContains(r, (0.35 - 0.3) / 0.4, 0.5)).toBe(false); // outside the old box: empty
    expect(shapeContains(r, (0.65 - 0.3) / 0.4, 0.5)).toBe(false);
    // box corner of the old box is still outside the disc
  });
  it('a box that no longer overlaps the outline gives no shape', () => {
    expect(resampleShape(disc, [0.4, 0.4, 0.6, 0.6], [0.7, 0.7, 0.9, 0.9])).toBeUndefined();
  });
  it('packRegions stores each shape once and unpackRegions gives the same object back; old stores still load', () => {
    const a = packShape([1, 0, 0, 1], 2, 2)!;
    const dict: Record<string, import('./region-shape').PackedShape> = {};
    const frames = [0, 1, 2].map((f) => packRegions([{ id: 1, label: 'a', score: 1, box: [0, 0, 1, 1], shape: a }], dict));
    expect(Object.keys(dict)).toEqual([a.key]);
    const json = JSON.parse(JSON.stringify({ shapes: dict, frames }));
    const cache = new Map();
    const x = unpackRegions(json.frames[0], json.shapes, cache)[0].shape!;
    const y = unpackRegions(json.frames[2], json.shapes, cache)[0].shape!;
    expect(x).toBe(y);
    expect(x).toEqual(a);
    // an old store: the whole shape on each region
    const old = unpackRegions([{ id: 1, label: 'a', score: 1, box: [0, 0, 1, 1], shape: { w: 2, h: 2, b64: btoa(String.fromCharCode(a.bits[0])), key: 'z' } }])[0];
    expect(old.shape).toEqual(a);
    // a key with no entry gives no shape
    expect(unpackRegions(json.frames[0], {}, new Map())[0].shape).toBeUndefined();
  });
});
