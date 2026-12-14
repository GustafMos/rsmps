import { describe, expect, it } from 'vitest';
import { packShape } from '../../lib/region-shape';
import { regionsSource } from '../../lib/track-testutil';
import { harness } from '../../testing';
import type { MaskValue, Region } from '../../types';

const SIZE = 64;
const DISC = packShape(Array.from({ length: 32 * 32 }, (_, i) => (Math.hypot((i % 32) + 0.5 - 16, Math.floor(i / 32) + 0.5 - 16) <= 15 ? 1 : 0)), 32, 32)!;
let list: Region[] = [];

async function mask(params: Record<string, unknown>) {
  const t = await harness([regionsSource('rtm-regions', () => list)]);
  const out = await t.run('regions-to-mask', params, { regions: { node: 'rtm-regions' }, image: t.solid(SIZE, SIZE, [0, 0, 0, 255]) } as never);
  return t.pixels(out.mask as MaskValue);
}
const v = (p: { at(x: number, y: number): number[] }, x: number, y: number) => p.at(x, y)[0];

describe('regions-to-mask: Object shape (GPU)', () => {
  it('a round shape in a square box makes a round mask', async () => {
    list = [{ id: 1, label: 'blob', score: 1, box: [0.1, 0.1, 0.9, 0.9], shape: DISC }];
    const m = await mask({ shape: 'object' });
    expect(v(m, 32, 32)).toBe(255);
    expect(v(m, 32, 9)).toBe(255);
    expect(v(m, 9, 9)).toBe(0);
    expect(v(m, 55, 55)).toBe(0);
    expect(v(m, 3, 32)).toBe(0);
    const inv = await mask({ shape: 'object', invert: true });
    expect(v(inv, 9, 9)).toBe(255);
    expect(v(inv, 32, 32)).toBe(0);
  });

  it('a region without a shape stays a rectangle, and projects without shapes are pixel-identical to Rectangle', async () => {
    list = [
      { id: 1, label: 'a', score: 1, box: [0.1, 0.1, 0.4, 0.4] },
      { id: 2, label: 'b', score: 1, box: [0.5, 0.5, 0.9, 0.9] },
    ];
    const rect = await mask({ shape: 'rect', feather: 2 });
    const obj = await mask({ shape: 'object', feather: 2 });
    expect(Array.from(obj.data)).toEqual(Array.from(rect.data));
    expect(v(obj, 9, 9)).toBe(255);
  });

  it('mixes round and plain regions; the old shapes are unchanged', async () => {
    list = [
      { id: 1, label: 'a', score: 1, box: [0.05, 0.05, 0.5, 0.5], shape: DISC },
      { id: 2, label: 'b', score: 1, box: [0.55, 0.55, 0.95, 0.95] },
    ];
    const m = await mask({ shape: 'object' });
    expect(v(m, 5, 5)).toBe(0); // corner of the round one
    expect(v(m, 38, 38)).toBe(255); // corner of the plain one
    const e = await mask({ shape: 'ellipse' });
    expect(v(e, 38, 38)).toBe(0); // ellipse still cuts the corner as before
  });
});
