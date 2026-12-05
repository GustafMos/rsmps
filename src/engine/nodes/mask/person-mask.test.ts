import { afterEach, describe, expect, it } from 'vitest';
import { setPersonMaskService } from '../../lib/person-mask-bridge';
import { harness } from '../../testing';

/** A fake finder that says "person" in the left half of a 32 x 32 mask. */
const leftHalf = () => {
  const data = new Float32Array(32 * 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) data[y * 32 + x] = 1;
  return { data, width: 32, height: 32 };
};

afterEach(() => setPersonMaskService(null));

describe('person-mask', () => {
  it('is 1 where the finder sees a person and 0 elsewhere, at the picture size', async () => {
    const calls: { w: number; h: number; key: string }[] = [];
    setPersonMaskService({ open: async () => ({ provider: 'fake', segment: async (_r, w, h, _t, key) => { calls.push({ w, h, key }); return leftHalf(); } }) });
    const t = await harness();
    const out = await t.run('person-mask', { edges: 0, softness: 0, invert: false }, { image: t.solid(64, 64, [128, 128, 128, 255]) });
    const px = await t.pixels(out.mask as never);
    expect(px.width).toBe(64);
    const at = (x: number, y: number) => px.data[(y * px.width + x) * 4];
    expect(at(8, 32)).toBeGreaterThan(240);
    expect(at(56, 32)).toBeLessThan(15);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0].w).toBeLessThanOrEqual(256);
  });

  it('Invert swaps person and background', async () => {
    setPersonMaskService({ open: async () => ({ provider: 'fake', segment: async () => leftHalf() }) });
    const t = await harness();
    const out = await t.run('person-mask', { edges: 0, softness: 0, invert: true }, { image: t.solid(64, 64, [128, 128, 128, 255]) });
    const px = await t.pixels(out.mask as never);
    expect(px.data[(32 * px.width + 8) * 4]).toBeLessThan(15);
    expect(px.data[(32 * px.width + 56) * 4]).toBeGreaterThan(240);
  });

  it('without the app (no service) outputs an empty mask and says why', async () => {
    const t = await harness();
    const out = await t.run('person-mask', {}, { image: t.solid(32, 32, [128, 128, 128, 255]) });
    const px = await t.pixels(out.mask as never);
    expect(Math.max(...Array.from({ length: 32 * 32 }, (_, i) => px.data[i * 4]))).toBe(0);
    const def = t.registry.get('person-mask')!;
    expect(def.summary!({} as never, new Set(['image']))).toMatch(/only runs in the app/);
    expect(def.summary!({} as never, new Set())).toMatch(/Wire a video or camera into Video or camera/);
  });
});
