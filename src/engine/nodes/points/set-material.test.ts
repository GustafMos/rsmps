import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { PointsValue } from '../../types';
import node, { MAT_IDS } from './set-material.node';
import { square } from './ops-testutil';

const run = async (params: Record<string, unknown>, pts: PointsValue = square()) => {
  const t = await harness();
  return (await t.run('set-material', params, { points: pts as never })).points as unknown as PointsValue;
};
const row = (v: PointsValue, i: number) => Array.from(v.attrs.mat.data.slice(i * 4, i * 4 + 4)).map((x) => +x.toFixed(3));

describe('set-material', () => {
  it('writes mat = (id, a, b, 0) on every point, with the sliders of that material in order', async () => {
    expect(MAT_IDS).toEqual({ liquid: 0, sand: 1, snow: 2, jelly: 3 });
    const l = await run({ material: 'liquid', splash: 0.9, thick: 0.3 });
    expect(l.attrs.mat.size).toBe(4);
    for (let i = 0; i < 4; i++) expect(row(l, i)).toEqual([0, 0.9, 0.3, 0]);
    expect(row(await run({ material: 'sand', steep: 0.2, clump: 0.7 }), 3)).toEqual([1, 0.2, 0.7, 0]);
    expect(row(await run({ material: 'snow', hardness: 0.8 }), 0)).toEqual([2, 0.8, 0, 0]);
    expect(row(await run({ material: 'jelly', stiff: 0.1, wobble: 0.9 }), 2)).toEqual([3, 0.1, 0.9, 0]);
    expect(Array.from(l.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('colours the points by material, or keeps their colours when Color the points is off', async () => {
    const on = await run({ material: 'snow' });
    expect(on.attrs.Cd.data[0]).toBeGreaterThan(0.9);
    const off = await run({ material: 'snow', color: false });
    expect(Array.from(off.attrs.Cd.data)).toEqual(Array.from(square().attrs.Cd.data));
  });

  it('says what is missing and what it does', () => {
    expect(node.summary!({ material: 'sand' } as never, new Set())).toContain('Fill the inside');
    expect(node.summary!({ material: 'sand', steep: 0.9, clump: 0 } as never, new Set(['points']))).toBe('Sand: steep piles');
  });
});
