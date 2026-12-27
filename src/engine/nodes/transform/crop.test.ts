import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';

describe('crop', () => {
  it('cuts a fractional rectangle with exact pixels', async () => {
    const t = await harness();
    const src = t.fromFn(16, 8, (x, y) => [x * 10, y * 20, 0, 255], 2);
    const out = await t.run('crop', { position: [0.25, 0.5], size: [0.5, 0.5] }, { image: src });
    const img = out.image as { width: number; height: number; unit: number };
    expect([img.width, img.height, img.unit]).toEqual([8, 4, 2]);
    const px = await t.pixels(out.image as never);
    expect(px.at(0, 0)).toEqual([40, 80, 0, 255]);
    expect(px.at(7, 3)).toEqual([110, 140, 0, 255]);
  });

  it('trims pixel margins and scales them with the image unit', async () => {
    const t = await harness();
    const src = t.solid(20, 10, [9, 9, 9, 255]);
    const out = await t.run('crop', { mode: 'margins', left: 2, right: 3, top: 1, bottom: 1 }, { image: src });
    expect([(out.image as { width: number }).width, (out.image as { height: number }).height]).toEqual([15, 8]);
    // same margins at 2x resolution with unit 2 trim twice the texels
    const big = t.solid(40, 20, [9, 9, 9, 255], 2);
    const out2 = await t.run('crop', { mode: 'margins', left: 2, right: 3, top: 1, bottom: 1 }, { image: big });
    expect([(out2.image as { width: number }).width, (out2.image as { height: number }).height]).toEqual([30, 16]);
  });

  it('keeps transparency and is a no-op by default', async () => {
    const t = await harness();
    const src = t.fromFn(8, 8, (x) => [255, 0, 0, x < 4 ? 0 : 255]);
    const same = await t.run('crop', {}, { image: src });
    expect(same.image).toBe(src);
    const out = await t.run('crop', { position: [0, 0], size: [0.5, 1] }, { image: src });
    const px = await t.pixels(out.image as never);
    expect(px.width).toBe(4);
    expect(px.at(2, 2)[3]).toBe(0);
  });
});

describe('crop with a fixed shape', () => {
  it('comes out 1080 px on the short side, with the unit of a picture that size, and effects keep it', async () => {
    const t = await harness();
    const wide = t.solid(192, 108, [200, 60, 30, 255], 5);
    const out = await t.run('crop', { shape: '9:16' }, { image: wide });
    const img = out.image as { width: number; height: number; unit: number };
    expect([img.width, img.height]).toEqual([1080, 1920]);
    // unit = short side / reference side of the project, not the unit the wide picture came with
    expect(img.unit).not.toBe(5);
    expect((await t.pixels(out.image as never)).at(540, 960)).toEqual([200, 60, 30, 255]);
    for (const id of ['blur', 'pixel-sort', 'slit-scan', 'directional-blur']) {
      const next = await t.run(id, {}, { image: out.image as never });
      const n = next.image as { width: number; height: number };
      expect([id, n.width, n.height]).toEqual([id, 1080, 1920]);
    }
  });
  it('keeps the slice as cut when asked', async () => {
    const t = await harness();
    const out = await t.run('crop', { shape: '9:16', outSize: 'cut' }, { image: t.solid(192, 108, [1, 2, 3, 255]) });
    const img = out.image as { width: number; height: number };
    expect([img.width, img.height]).toEqual([60, 108]);
  });
});
