import { describe, expect, it } from 'vitest';
import { harness } from '../../lib/mask-test';
import { pathFromFrame } from '../../lib/path';

const square = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];

describe('polygon-mask', () => {
  it('fills the closed shape and leaves the outside empty', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const px = await t.pixels((await t.run('polygon-mask', { points: square }, { reference: ref })).mask as never);
    expect(px.at(32, 32)[0]).toBe(255);
    expect(px.at(4, 4)[0]).toBe(0);
    expect(px.at(32, 4)[0]).toBe(0);
    expect(px.at(60, 32)[0]).toBe(0);
  });

  it('a triangle is sharp-edged, a smooth outline rounds its corners', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const tri = [[0.1, 0.9], [0.9, 0.9], [0.5, 0.1]];
    const sharp = await t.pixels((await t.run('polygon-mask', { points: tri, corners: 'sharp' }, { reference: ref })).mask as never);
    const smooth = await t.pixels((await t.run('polygon-mask', { points: tri, corners: 'smooth' }, { reference: ref })).mask as never);
    expect(sharp.at(32, 40)[0]).toBe(255);
    expect(sharp.at(8, 12)[0]).toBe(0); // outside, left of the apex slope
    expect(sharp.at(8, 55)[0]).toBe(255); // the bottom left corner is filled
    const area = (px: typeof sharp) => { let a = 0; for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) a += px.at(x, y)[0]; return a; };
    expect(Math.abs(area(smooth) - area(sharp))).toBeGreaterThan(255 * 20); // the smooth outline is a different (curved) shape
  });

  it('fewer than 3 points is an empty mask, and invert fills everything', async () => {
    const t = await harness();
    const ref = t.solid(32, 32, [0, 0, 0, 255]);
    const none = await t.pixels((await t.run('polygon-mask', {}, { reference: ref })).mask as never);
    expect(none.at(16, 16)[0]).toBe(0);
    const two = await t.pixels((await t.run('polygon-mask', { points: [[0.2, 0.2], [0.8, 0.8]] }, { reference: ref })).mask as never);
    expect(two.at(16, 16)[0]).toBe(0);
    const inv = await t.pixels((await t.run('polygon-mask', { points: square, invert: true }, { reference: ref })).mask as never);
    expect(inv.at(16, 16)[0]).toBe(0);
    expect(inv.at(2, 2)[0]).toBe(255);
  });

  it('feather softens the edge, softness changes the curve, grow and shrink move it', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const run = async (params: Record<string, unknown>) => t.pixels((await t.run('polygon-mask', { points: square, ...params }, { reference: ref })).mask as never);
    const hard = await run({});
    const soft = await run({ feather: 12, softness: 0 });
    expect(hard.at(16, 32)[0]).toBeGreaterThan(200); // on the edge of the square (x = 16)
    expect(soft.at(16, 32)[0]).toBeGreaterThan(90);
    expect(soft.at(16, 32)[0]).toBeLessThan(170);
    expect(soft.at(12, 32)[0]).toBeGreaterThan(20); // fades out past the edge
    expect(soft.at(12, 32)[0]).toBeLessThan(soft.at(16, 32)[0]);
    const smooth = await run({ feather: 12, softness: 1 });
    expect(smooth.at(12, 32)[0]).toBeLessThan(soft.at(12, 32)[0]); // gentler tail at the outer end
    const grown = await run({ expand: 6 });
    expect(grown.at(12, 32)[0]).toBe(255);
    const shrunk = await run({ expand: -6 });
    expect(shrunk.at(20, 32)[0]).toBe(0);
    expect(shrunk.at(32, 32)[0]).toBe(255);
  });

  it('a wired path replaces the node points', async () => {
    const t = await harness();
    const ref = t.solid(64, 64, [0, 0, 0, 255]);
    const path = pathFromFrame([[0.5, 0.5], [0.95, 0.5], [0.95, 0.95], [0.5, 0.95]], true, 'sharp', 64);
    const px = await t.pixels((await t.run('polygon-mask', { points: square }, { reference: ref, path } as never)).mask as never);
    expect(px.at(48, 48)[0]).toBe(255);
    expect(px.at(20, 20)[0]).toBe(0);
  });

  it('feather length scales with the image unit', async () => {
    const t = await harness();
    const a = await t.pixels((await t.run('polygon-mask', { points: square, feather: 8 }, { reference: t.solid(64, 64, [0, 0, 0, 255], 1) })).mask as never);
    const b = await t.pixels((await t.run('polygon-mask', { points: square, feather: 8 }, { reference: t.solid(128, 128, [0, 0, 0, 255], 2) })).mask as never);
    expect(Math.abs(a.at(16, 32)[0] - b.at(32, 64)[0])).toBeLessThan(20);
  });
});
