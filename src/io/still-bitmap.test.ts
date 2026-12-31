import { afterEach, describe, expect, it, vi } from 'vitest';
import { stillBitmap } from './still-bitmap';

const size = { bucket: 512, width: 512, height: 512 };
afterEach(() => vi.unstubAllGlobals());

describe('decoding a still picture', () => {
  it('falls back to full size when the resize is refused', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async (_b: Blob, o?: object) => {
      if (o) throw new Error('no');
      return 'full';
    }));
    const free = vi.fn(async () => undefined);
    expect(await stillBitmap(new Blob(), size, 'cat.jpg', free)).toBe('full');
    expect(free).toHaveBeenCalledOnce();
  });

  it('names the file that cannot be read', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
      throw new Error('The image could not be decoded');
    }));
    await expect(stillBitmap(new Blob(), size, 'cat.jpg', async () => undefined)).rejects.toThrow('"cat.jpg"');
  });
});
