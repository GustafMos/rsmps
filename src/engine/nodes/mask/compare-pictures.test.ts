import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

describe('compare-pictures', () => {
  it('with only A wired it is the bright half', async () => {
    const t = await harness();
    const image = t.fromFn(8, 2, (x) => (x < 4 ? [30, 30, 30, 255] : [220, 220, 220, 255]));
    const m = await t.pixels((await t.run('compare-pictures', {}, { image })).mask as never);
    expect(m.at(1, 0)[0]).toBe(0);
    expect(m.at(6, 0)[0]).toBe(255);
  });
  it('brighter, darker and about the same against a wired B', async () => {
    const t = await harness();
    const grey = (v: number) => t.solid(6, 1, [v, v, v, 255]);
    const a = t.fromFn(6, 1, (x) => { const v = x < 2 ? 50 : x < 4 ? 128 : 220; return [v, v, v, 255]; });
    const run = async (params: Record<string, unknown>) => await t.pixels((await t.run('compare-pictures', params, { image: a, b: grey(128) })).mask as never);
    const bright = await run({ test: 'brighter' });
    expect([bright.at(0, 0)[0], bright.at(5, 0)[0]]).toEqual([0, 255]);
    const dark = await run({ test: 'darker' });
    expect([dark.at(0, 0)[0], dark.at(5, 0)[0]]).toEqual([255, 0]);
    const same = await run({ test: 'same', tolerance: 0.1 });
    expect([same.at(0, 0)[0], same.at(2, 0)[0], same.at(5, 0)[0]]).toEqual([0, 255, 0]);
  });
  it('B value is used when B is not wired; summary names it', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [100, 100, 100, 255]);
    const lo = await t.pixels((await t.run('compare-pictures', { value: 0.2 }, { image })).mask as never);
    const hi = await t.pixels((await t.run('compare-pictures', { value: 0.8 }, { image })).mask as never);
    expect(lo.at(0, 0)[0]).toBe(255);
    expect(hi.at(0, 0)[0]).toBe(0);
    const d = t.registry.get('compare-pictures')!;
    const base = Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, (v as { default: unknown }).default]));
    expect(d.summary!(base as never, new Set(['image']))).toBe('Where A is brighter than 0.5');
    expect(d.summary!(base as never, new Set(['image', 'b']))).toBe('Where A is brighter than B');
  });
});
