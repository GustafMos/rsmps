import { describe, expect, it } from 'vitest';
import { runConversion } from './convert-run';
import { conversionWay } from './conversions';
import { maskAmount, termNumbers } from './lib/surface-mask';
import type { SurfaceMaskValue } from './types';
import { harness } from './testing';

describe('picture → mask ways', () => {
  it('each way turns a picture into a mask of the same size, with the same pixels as Image to Mask', async () => {
    const t = await harness();
    const image = t.solid(4, 4, [200, 100, 50, 128]);
    const env = { gpu: t.gpu, key: 'p' };
    const px = async (way: string) => {
      const m = (await runConversion(way, image, env)) as never;
      expect((m as { kind: string }).kind).toBe('mask');
      expect((m as { width: number }).width).toBe(4);
      return (await t.pixels(m)).at(1, 1)[0];
    };
    expect(Math.abs((await px('picture-red')) - 200)).toBeLessThanOrEqual(3);
    expect(Math.abs((await px('picture-green')) - 100)).toBeLessThanOrEqual(3);
    expect(Math.abs((await px('picture-blue')) - 50)).toBeLessThanOrEqual(3);
    expect(Math.abs((await px('picture-alpha')) - 128)).toBeLessThanOrEqual(1);
    const ref = (await t.pixels((await t.run('image-to-mask', { channel: 'luma' }, { image })).mask as never)).at(1, 1)[0];
    expect(await px('picture-brightness')).toBe(ref);
  });
  it('a see-through pixel is left out by the alpha way and by brightness', async () => {
    const t = await harness();
    const clear = t.solid(2, 2, [255, 255, 255, 0]);
    for (const way of ['picture-alpha', 'picture-brightness']) {
      const m = (await runConversion(way, clear, { gpu: t.gpu, key: 'c' })) as never;
      expect((await t.pixels(m)).at(0, 0)[0]).toBe(0);
    }
  });
});

describe("picture → mask, 'picture-auto' (see-through parts first, else brightness)", () => {
  const run = async (t: Awaited<ReturnType<typeof harness>>, way: string | undefined, image: unknown) =>
    (await t.pixels((await runConversion(conversionWay('image', 'mask', way)!.id, image, { gpu: t.gpu, key: 'a' })) as never)).data;
  /** an opaque gradient, with one texel given `alpha` when `hole` is set */
  const picture = (t: Awaited<ReturnType<typeof harness>>, w: number, h: number, hole?: { x: number; y: number; alpha: number }) => {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([(i * 7) % 256, (i * 3) % 256, 90, 255], i * 4);
    if (hole) data[(hole.y * w + hole.x) * 4 + 3] = hole.alpha;
    return t.gpu.upload(data, w, h, 1);
  };

  it('gives an opaque picture the very mask brightness gives', async () => {
    const t = await harness();
    for (const [w, h] of [[1, 1], [16, 16], [37, 21]]) {
      const image = picture(t, w, h);
      expect(await run(t, 'picture-auto', image)).toEqual(await run(t, 'picture-brightness', image));
    }
  });

  it('gives the alpha when a single texel is see-through, wherever it is', async () => {
    const t = await harness();
    for (const [w, h, x, y] of [[64, 64, 30, 33], [37, 21, 36, 5], [37, 21, 7, 20], [37, 21, 36, 20], [130, 3, 129, 2], [1, 9, 0, 8]]) {
      const image = picture(t, w, h, { x, y, alpha: 100 });
      const got = await run(t, 'picture-auto', image);
      expect(got).toEqual(await run(t, 'picture-alpha', image));
      expect(got[(y * w + x) * 4]).toBeGreaterThanOrEqual(99);
      expect(got[(y * w + x) * 4]).toBeLessThanOrEqual(101);
      expect(got[0]).toBe(255); // the opaque first texel
    }
  });

  it('uses the same 250/255 threshold as the points nodes', async () => {
    const t = await harness();
    const solid = picture(t, 9, 9, { x: 4, y: 4, alpha: 250 });
    expect(await run(t, 'picture-auto', solid)).toEqual(await run(t, 'picture-brightness', solid));
    const clear = picture(t, 9, 9, { x: 4, y: 4, alpha: 249 });
    expect(await run(t, 'picture-auto', clear)).toEqual(await run(t, 'picture-alpha', clear));
  });

  it('a wire with no saved way is still brightness', async () => {
    const t = await harness();
    expect(conversionWay('image', 'mask')!.id).toBe('picture-brightness');
    const image = picture(t, 8, 8, { x: 1, y: 1, alpha: 0 });
    expect(await run(t, undefined, image)).toEqual(await run(t, 'picture-brightness', image));
  });
});

describe('painted → surface', () => {
  it('a picture becomes one picture term where mid grey is half', async () => {
    const t = await harness();
    const image = t.solid(2, 2, [255, 255, 255, 255]);
    for (const [from, way] of [['image', 'picture-surface'], ['mask', 'painted-surface']] as const) {
      expect(conversionWay(from, 'surface')!.id).toBe(way);
      const m = (await runConversion(way, image, { gpu: t.gpu, key: 's' })) as SurfaceMaskValue;
      expect(m.terms.map((x) => x.where)).toEqual(['picture']);
      const n = termNumbers(m.terms[0], [0, 1, 0]);
      for (const [grey, out] of [[0, 0], [0.5, 0.5], [1, 1]]) expect(maskAmount(grey, n, [0, 0, 0])).toBeCloseTo(out, 3);
    }
  });
});
