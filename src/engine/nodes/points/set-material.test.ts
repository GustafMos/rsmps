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
    expect(MAT_IDS).toEqual({ liquid: 0, sand: 1, snow: 2, jelly: 3, metal: 4, foam: 5 });
    const l = await run({ material: 'liquid', splash: 0.9, thick: 0.3 });
    expect(l.attrs.mat.size).toBe(4);
    for (let i = 0; i < 4; i++) expect(row(l, i)).toEqual([0, 0.9, 0.3, 0]);
    expect(row(await run({ material: 'sand', steep: 0.2, clump: 0.7 }), 3)).toEqual([1, 0.2, 0.7, 0]);
    expect(row(await run({ material: 'snow', hardness: 0.8 }), 0)).toEqual([2, 0.8, 0, 0]);
    expect(row(await run({ material: 'jelly', stiff: 0.1, wobble: 0.9 }), 2)).toEqual([3, 0.1, 0.9, 0]);
    expect(Array.from(l.tris!)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(l.attrs.matTo).toBeUndefined();
  });

  it('metal and foam write their two sliders, with the colours light grey and white', async () => {
    expect(row(await run({ material: 'metal', metalStiff: 0.7, give: 0.2 }), 1)).toEqual([4, 0.7, 0.2, 0]);
    expect(row(await run({ material: 'foam', foamStiff: 0.3, sticky: 0.9 }), 2)).toEqual([5, 0.3, 0.9, 0]);
    const m = (await run({ material: 'metal' })).attrs.Cd.data;
    expect(Array.from(m.slice(0, 3)).every((v) => v > 0.6 && v < 0.85)).toBe(true);
    const f = (await run({ material: 'foam' })).attrs.Cd.data;
    expect(Array.from(f.slice(0, 3)).every((v) => v > 0.9)).toBe(true);
  });

  it('Changes into writes matTo = (to, rule + 4 if recoloured, threshold, spread); Nothing writes none and drops an old one', async () => {
    const at = (v: PointsValue, i: number) => Array.from(v.attrs.matTo.data.slice(i * 4, i * 4 + 4)).map((x) => +x.toFixed(3));
    const melt = await run({ material: 'snow', changeTo: 'liquid', changeWhen: 'age', changeAt: 1, changeSpread: 0.4 });
    expect(melt.attrs.matTo.size).toBe(4);
    for (let i = 0; i < 4; i++) expect(at(melt, i)).toEqual([0, 4, 1, 0.4]);
    expect(at(await run({ material: 'snow', changeTo: 'liquid', changeAt: 2, color: false }), 0)).toEqual([0, 0, 2, 0.3]);
    const hit = at(await run({ material: 'jelly', changeTo: 'sand', changeWhen: 'hit', changeHard: 0.5 }), 0);
    expect(hit[0]).toBe(1);
    expect(hit[1]).toBe(7);
    expect(hit[2]).toBeGreaterThan(at(await run({ material: 'jelly', changeTo: 'sand', changeWhen: 'hit', changeHard: 0.1 }), 0)[2]);
    expect(at(await run({ material: 'jelly', changeTo: 'sand', changeWhen: 'stretch' }), 0)[1]).toBe(6);
    expect(at(await run({ material: 'jelly', changeTo: 'metal', changeWhen: 'speed' }), 0)[0]).toBe(4);
    // nothing, or the same material: no attribute, and a matTo that came in is dropped
    expect((await run({ material: 'snow', changeTo: 'none' })).attrs.matTo).toBeUndefined();
    expect((await run({ material: 'snow', changeTo: 'snow' })).attrs.matTo).toBeUndefined();
    const t = await harness();
    const first = (await t.run('set-material', { material: 'snow', changeTo: 'liquid' }, { points: square() as never })).points as unknown as PointsValue;
    const second = (await t.run('set-material', { material: 'sand' }, { points: first as never })).points as unknown as PointsValue;
    expect(second.attrs.matTo).toBeUndefined();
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
    const melt = { material: 'snow', hardness: 0.5, changeTo: 'liquid', changeWhen: 'age', changeAt: 1 } as never;
    expect(node.summary!(melt, new Set(['points']))).toBe('Snow: loose snow, melts into liquid after 1 s');
    expect(node.summary!({ material: 'jelly', stiff: 0.8, wobble: 0.1, changeTo: 'sand', changeWhen: 'hit' } as never, new Set(['points']))).toBe('Jelly: firm, crumbles into sand when hit hard');
    expect(node.summary!({ material: 'metal', give: 0.5, metalStiff: 0.6 } as never, new Set(['points']))).toBe('Metal: dents and stays dented');
    expect(node.summary!({ material: 'foam', foamStiff: 0.4, sticky: 0.8 } as never, new Set(['points']))).toBe('Foam: light foam, sticky');
  });

  it('the Changes into settings only show when they matter', () => {
    const vis = (k: string, p: Record<string, unknown>) => ((node.params as Record<string, unknown>)[k] as { visibleIf?: (p: Record<string, unknown>) => boolean }).visibleIf?.(p) ?? true;
    expect(vis('changeWhen', { material: 'snow', changeTo: 'none' })).toBe(false);
    expect(vis('changeWhen', { material: 'snow', changeTo: 'liquid' })).toBe(true);
    expect(vis('changeAt', { material: 'snow', changeTo: 'liquid', changeWhen: 'age' })).toBe(true);
    expect(vis('changeAt', { material: 'snow', changeTo: 'liquid', changeWhen: 'hit' })).toBe(false);
    expect(vis('changeHard', { material: 'snow', changeTo: 'liquid', changeWhen: 'hit' })).toBe(true);
    expect(vis('give', { material: 'metal' })).toBe(true);
    expect(vis('give', { material: 'foam' })).toBe(false);
    for (const [k, d] of Object.entries(node.params as Record<string, unknown>)) if (/[()]/.test((d as { label?: string }).label ?? '')) throw new Error(`no brackets in the label of ${k}`);
  });
});
