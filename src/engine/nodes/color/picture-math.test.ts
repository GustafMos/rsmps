import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

describe('picture-math', () => {
  it('passes the picture through when nothing is changed (Multiply, B value 1)', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [100, 150, 200, 255]);
    const out = (await t.run('picture-math', {}, { image })).image as never;
    expect(out).toBe(image);
  });

  it('every operation on two solid pictures', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [200, 100, 50, 255]); // 0.784, 0.392, 0.196
    const b = t.solid(4, 4, [100, 100, 100, 255]); // 0.392
    const px = async (op: string, extra: Record<string, unknown> = {}, bb = b) => (await t.pixels((await t.run('picture-math', { op, ...extra }, { image, b: bb })).image as never)).at(1, 1);
    expect(near((await px('add'))[0], 255)).toBe(true); // clamped
    expect(near((await px('add'))[2], 50 + 100)).toBe(true);
    expect(near((await px('subtract'))[0], 100)).toBe(true);
    expect(near((await px('subtract'))[2], 0)).toBe(true);
    expect(near((await px('multiply'))[0], (200 * 100) / 255)).toBe(true);
    expect(near((await px('divide'))[2], 127.5, 3)).toBe(true); // 0.196 / 0.392 = 0.5
    expect(near((await px('difference'))[0], 100)).toBe(true);
    expect(near((await px('difference'))[2], 50)).toBe(true);
    expect(near((await px('smaller'))[0], 100)).toBe(true);
    expect(near((await px('smaller'))[2], 50)).toBe(true);
    expect(near((await px('larger'))[0], 200)).toBe(true);
    expect(near((await px('larger'))[2], 100)).toBe(true);
    expect(near((await px('power'))[0], 255 * Math.pow(200 / 255, 100 / 255), 3)).toBe(true);
    expect(near((await px('average'))[0], 150)).toBe(true);
    expect(near((await px('average'))[2], 75)).toBe(true);
  });

  it('uses B value when B is not wired, and divides safely by zero', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [100, 100, 100, 255]);
    const run = async (params: Record<string, unknown>) => (await t.pixels((await t.run('picture-math', params, { image })).image as never)).at(1, 1);
    expect(near((await run({ op: 'add', amount: 0.2 }))[0], 100 + 51)).toBe(true);
    expect(near((await run({ op: 'multiply', amount: 2 }))[0], 200)).toBe(true);
    expect((await run({ op: 'divide', amount: 0 }))[0]).toBe(255);
  });

  it('keeps A alpha unless asked, and stretches a B of another size', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [200, 0, 0, 128]);
    const b = t.solid(2, 2, [0, 0, 0, 255]);
    const kept = (await t.pixels((await t.run('picture-math', { op: 'add' }, { image, b })).image as never)).at(0, 0);
    expect(kept[3]).toBe(128);
    expect(near(kept[0], 200, 3)).toBe(true);
    const out = await t.run('picture-math', { op: 'add' }, { image, b });
    expect((out.image as { width: number }).width).toBe(4);
    // alpha on: A.a (0.5) + B.a (1) clamps to 1
    const changed = (await t.pixels((await t.run('picture-math', { op: 'add', alpha: true }, { image, b })).image as never)).at(0, 0);
    expect(changed[3]).toBe(255);
  });

  it('summary says what it is doing', async () => {
    const t = await harness();
    const d = t.registry.get('picture-math')!;
    const p = (o: Record<string, unknown>) => ({ ...Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, (v as { default: unknown }).default])), ...o }) as never;
    expect(d.summary!(p({}), new Set(['image']))).toBe('A × 1');
    expect(d.summary!(p({ op: 'subtract' }), new Set(['image', 'b']))).toBe('A − B');
  });
});
