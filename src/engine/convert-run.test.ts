import { describe, expect, it } from 'vitest';
import { runConversion } from './convert-run';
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
