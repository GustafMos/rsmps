/**
 * Simulate Points, "Slow down on picture": the picture's brightness (brightness x transparency, 0..1) as a small grid in the z = 0
 * picture plane (4 scene units wide, centred, row 0 at the top: the same mapping as collider.ts). The step shader samples it at every
 * point and adds drag where it is bright, and more where the picture gets brighter just below (a bright contour), so points falling
 * from dark into bright pile up there. Pure maths first (`slowFromPixels`), then the texture.
 */
import { PICTURE_WIDTH } from '../points';
import type { ImageValue } from '../../types';

export interface SlowData {
  gw: number;
  gh: number;
  /** Scene units per cell. */
  cell: number;
  halfW: number;
  halfH: number;
  /** Brightness 0..1, row 0 on top. */
  field: Float32Array;
}

/** The brightness grid of straight RGBA8 pixels (cells average their pixels). `maxSide` = most cells on the long side. Pure. */
export function slowFromPixels(data: Uint8ClampedArray, width: number, height: number, maxSide = 768): SlowData {
  const block = Math.max(1, Math.ceil(Math.max(width, height) / maxSide));
  const gw = Math.ceil(width / block);
  const gh = Math.ceil(height / block);
  const sum = new Float64Array(gw * gh);
  const cnt = new Float64Array(gw * gh);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / block) * gw;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const i = row + Math.floor(x / block);
      sum[i] += ((0.2126 * data[s] + 0.7152 * data[s + 1] + 0.0722 * data[s + 2]) / 255) * (data[s + 3] / 255);
      cnt[i]++;
    }
  }
  const field = new Float32Array(gw * gh);
  for (let i = 0; i < field.length; i++) field[i] = cnt[i] > 0 ? sum[i] / cnt[i] : 0;
  const unit = PICTURE_WIDTH / width;
  return { gw, gh, cell: block * unit, halfW: PICTURE_WIDTH / 2, halfH: (height * unit) / 2, field };
}

/** What a followed picture starts as, before its first one arrives: black everywhere, with a frame so large that nothing leaves it. */
export const NO_SLOW: SlowData = { gw: 1, gh: 1, cell: 1, halfW: 1e9, halfH: 1e9, field: new Float32Array(1) };

const kept = new WeakMap<object, Promise<SlowData>>();

/** The brightness grid of a picture, built once per picture value (reads it back from the card). */
export function slowFrom(gpu: { read(image: { texture: GPUTexture; width: number; height: number }, straight?: boolean): Promise<Uint8ClampedArray> }, image: ImageValue): Promise<SlowData> {
  let p = kept.get(image);
  if (!p) {
    p = gpu.read(image, true).then((d) => slowFromPixels(d, image.width, image.height));
    kept.set(image, p);
  }
  return p;
}

/** Upload the grid as a one channel float texture through the allocator (the caller destroys it). */
export function slowTexture(device: GPUDevice, c: SlowData, alloc?: { createTexture?(d: GPUTextureDescriptor): GPUTexture }): GPUTexture {
  const desc: GPUTextureDescriptor = { label: 'points-sim slow field', size: [c.gw, c.gh], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST };
  if (!alloc?.createTexture) throw new Error('points-sim: the slow-down texture needs the app GPU allocator');
  const tex = alloc.createTexture(desc);
  device.queue.writeTexture({ texture: tex }, c.field as unknown as BufferSource, { bytesPerRow: c.gw * 4 }, [c.gw, c.gh]);
  return tex;
}
