import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

// a picture with detail in it, so moved copy boundaries show
const pic = (t: Awaited<ReturnType<typeof harness>>) =>
  t.fromFn(64, 64, (x, y) => [(x * 4) & 255, (y * 4) & 255, ((x ^ y) * 8) & 255, 255]);
const strip = (t: Awaited<ReturnType<typeof harness>>, f: (x: number) => number) =>
  t.fromFn(96, 1, (x) => {
    const g = Math.round(255 * f(x));
    return [g, g, g, 255];
  });
const P = { ratio: 3, arms: 1, shape: 'round' };

describe('droste, edge wobble', () => {
  it('draws exactly as before without a wave, and with a flat middle-grey wave', async () => {
    const t = await harness();
    const image = pic(t);
    const plain = (await t.run('droste', P, { image })).image as never;
    const flat = (await t.run('droste', P, { image, edge: strip(t, () => 0.5) })).image as never;
    expect(await t.diff(plain, flat)).toBeLessThan(0.6);
  });
  it('a wave that is not flat moves where the copies end, in both modes', async () => {
    const t = await harness();
    const image = pic(t);
    const plain = (await t.run('droste', P, { image })).image as never;
    const wave = strip(t, (x) => 0.5 + 0.5 * Math.sin((x / 96) * Math.PI * 2));
    const once = (await t.run('droste', { ...P, edgeAmount: 0.4 }, { image, edge: wave })).image as never;
    const whole = (await t.run('droste', { ...P, edgeAmount: 0.4, edgeWrap: 'spiral', edgeTurns: 3 }, { image, edge: wave })).image as never;
    expect(await t.diff(plain, once)).toBeGreaterThan(3);
    expect(await t.diff(plain, whole)).toBeGreaterThan(3);
    // nothing outside the picture: still opaque
    expect((await t.pixels(once)).at(10, 10)[3]).toBe(255);
  });
});
