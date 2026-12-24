import { describe, expect, it } from 'vitest';
import { harness, testGpu } from '../../testing';
import type { Host, ImageValue } from '../../types';
import { wrapIndex } from './media-pick.node';

describe('Media Switcher', () => {
  it('wraps the index both ways', () => {
    expect([wrapIndex(0, 3), wrapIndex(4, 3), wrapIndex(-1, 3), wrapIndex(2.9, 3)]).toEqual([0, 1, 2, 2]);
  });

  it('shows made-up pictures without files, and Next is the one after', async () => {
    const t = await harness();
    const project = { width: 96, height: 64 };
    const a = await t.run('media-pick', { index: 0 }, {}, { project });
    const b = await t.run('media-pick', { index: 1 }, {}, { project });
    expect(await t.diff(a.next as ImageValue, b.image as ImageValue)).toBe(0);
    expect(await t.diff(a.image as ImageValue, b.image as ImageValue)).toBeGreaterThan(10);
  });

  it('picks the file the number asks for', async () => {
    const gpu = await testGpu();
    const colour = (r: number) => {
      const img = gpu.upload(new Uint8ClampedArray([r, 0, 0, 255]), 1, 1, 1, true);
      gpu.retain(img.texture);
      return img.texture;
    };
    const files: Record<string, GPUTexture> = { a: colour(10), b: colour(200) };
    const host: Host = {
      assetInfo: (id) => ({ id, name: id, kind: 'image', width: 1, height: 1, duration: 0, fps: 0 }) as never,
      assetFrame: async (id) => ({ texture: files[id], width: 1, height: 1 }),
    };
    const t = await harness([], host);
    const out = await t.run('media-pick', { assets: ['a', 'b'], index: 3 });
    expect((await t.pixels(out.image as ImageValue)).at(0, 0)[0]).toBe(200);
    expect((await t.pixels(out.next as ImageValue)).at(0, 0)[0]).toBe(10);
  });
});
