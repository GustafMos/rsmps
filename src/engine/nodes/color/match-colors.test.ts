import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

const near = (a: number, b: number, tol = 3) => Math.abs(a - b) <= tol;

describe('match-colors', () => {
  it('a grey picture takes on the color of a tinted reference (the output mean equals the reference mean)', async () => {
    const t = await harness();
    const image = t.solid(16, 16, [128, 128, 128, 255]);
    const reference = t.solid(16, 16, [200, 120, 60, 255]);
    const px = (await t.pixels((await t.run('match-colors', {}, { image, reference })).image as never)).at(8, 8);
    expect(near(px[0], 200, 4)).toBe(true);
    expect(near(px[1], 120, 4)).toBe(true);
    expect(near(px[2], 60, 4)).toBe(true);
  });

  it('stretches the spread too: two greys land on the reference two greys', async () => {
    const t = await harness();
    const image = t.fromFn(32, 8, (x) => (x < 16 ? [60, 60, 60, 255] : [140, 140, 140, 255]));
    const reference = t.fromFn(32, 8, (x) => (x < 16 ? [80, 80, 80, 255] : [200, 200, 200, 255]));
    const out = await t.pixels((await t.run('match-colors', {}, { image, reference })).image as never);
    expect(near(out.at(4, 4)[0], 80, 5)).toBe(true);
    expect(near(out.at(28, 4)[0], 200, 5)).toBe(true);
  });

  it('Match brightness off keeps the brightness; Match color off keeps the color', async () => {
    const t = await harness();
    const image = t.solid(16, 16, [100, 100, 100, 255]);
    const reference = t.solid(16, 16, [240, 80, 80, 255]);
    const colorOnly = (await t.pixels((await t.run('match-colors', { brightness: false }, { image, reference })).image as never)).at(8, 8);
    expect(colorOnly[0]).toBeGreaterThan(colorOnly[1] + 20); // got the red tint
    expect(colorOnly[0] + colorOnly[1] + colorOnly[2]).toBeLessThan(500); // but not the reference's brightness
    const lightOnly = (await t.pixels((await t.run('match-colors', { color: false }, { image, reference })).image as never)).at(8, 8);
    expect(Math.abs(lightOnly[0] - lightOnly[1])).toBeLessThanOrEqual(3); // still grey
    expect(lightOnly[0]).toBeGreaterThan(100);
  });

  it('Amount 0 leaves the picture as it is, and half is in between', async () => {
    const t = await harness();
    const image = t.solid(16, 16, [100, 100, 100, 255]);
    const reference = t.solid(16, 16, [220, 220, 220, 255]);
    const same = (await t.run('match-colors', { amount: 0 }, { image, reference })).image;
    expect((await t.pixels(same as never)).at(8, 8)[0]).toBe(100);
    const half = (await t.pixels((await t.run('match-colors', { amount: 0.5 }, { image, reference })).image as never)).at(8, 8)[0];
    expect(half).toBeGreaterThan(110);
    expect(half).toBeLessThan(210);
  });

  it('with nothing wired into the reference the picture passes through', async () => {
    const t = await harness();
    const image = t.solid(8, 8, [10, 90, 200, 255]);
    expect((await t.run('match-colors', {}, { image })).image).toBe(image);
  });

  it('keeps the see-through parts, and ignores transparent pixels when measuring', async () => {
    const t = await harness();
    // left half is fully see-through red noise that must not count; right half is solid grey
    const image = t.fromFn(32, 8, (x) => (x < 16 ? [255, 0, 0, 0] : [128, 128, 128, 255]));
    const reference = t.solid(16, 16, [200, 200, 200, 255]);
    const out = await t.pixels((await t.run('match-colors', {}, { image, reference })).image as never);
    expect(out.at(4, 4)[3]).toBe(0);
    expect(near(out.at(28, 4)[0], 200, 4)).toBe(true);
    const half = t.solid(16, 16, [128, 128, 128, 128]);
    const o2 = (await t.pixels((await t.run('match-colors', {}, { image: half, reference })).image as never)).at(8, 8);
    expect(o2[3]).toBe(128);
  });

  it('summary says what it is doing or what is missing', async () => {
    const t = await harness();
    const def = t.registry.get('match-colors')!;
    expect(def.summary!({ amount: 1, brightness: true, color: true } as never, new Set() as never)).toMatch(/Wire the picture to look like into Reference/);
    expect(def.summary!({ amount: 1, brightness: true, color: true } as never, new Set(['reference']) as never)).toMatch(/Matching brightness and color/);
  });
});
