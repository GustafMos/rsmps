/** Textures the book keeps between pictures. Thrown away only at the start of a picture, never while one is being drawn. */
import type { NodeGpu } from '../../types';
import { Frame, blit, buildMips, keptTexture, mipCount, once, type Tex } from '../fall/gpu';

const MOST = 220;
const cache = (gpu: NodeGpu) => once(gpu, 'book kept', () => new Map<string, Tex>());

export function trim(gpu: NodeGpu): void {
  const c = cache(gpu);
  while (c.size > MOST) {
    const [k, old] = c.entries().next().value as [string, Tex];
    c.delete(k);
    gpu.destroyTexture(old);
  }
}

export function find(gpu: NodeGpu, key: string): Tex | null {
  const c = cache(gpu);
  const t = c.get(key);
  if (t) {
    c.delete(key);
    c.set(key, t);
  }
  return t ?? null;
}

export function make(gpu: NodeGpu, key: string, build: () => Tex): Tex {
  const have = find(gpu, key);
  if (have) return have;
  const t = build();
  cache(gpu).set(key, t);
  return t;
}

/** A picture with its smaller copies. */
export function copied(gpu: NodeGpu, key: string, image: { texture: GPUTexture; width: number; height: number }): Tex {
  return make(gpu, `${key}|${image.width}x${image.height}`, () => {
    const t = keptTexture(gpu, image.width, image.height, 'rgba8unorm', mipCount(image.width, image.height));
    const frame = new Frame(gpu);
    blit(gpu, frame, image.texture, t);
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}

type Word = { data: Uint8ClampedArray; width: number; height: number };

/** A word without the empty room around it, so that it can be made as large as its place. */
function trimmed(b: Word): Word {
  let x0 = b.width, y0 = b.height, x1 = 0, y1 = 0;
  for (let y = 0; y < b.height; y++) {
    for (let x = 0; x < b.width; x++) {
      if (b.data[(y * b.width + x) * 4 + 3]! > 8) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
      }
    }
  }
  if (x1 <= x0) return b;
  x0 = Math.max(0, x0 - 3); y0 = Math.max(0, y0 - 3); x1 = Math.min(b.width, x1 + 3); y1 = Math.min(b.height, y1 + 3);
  const data = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++) data.set(b.data.subarray((y * b.width + x0) * 4, (y * b.width + x1) * 4), (y - y0) * (x1 - x0) * 4);
  return { data, width: x1 - x0, height: y1 - y0 };
}

/** A written word (straight RGBA, white) as a texture; null when words cannot be written. */
export function written(gpu: NodeGpu, key: string, raster: () => { data: Uint8ClampedArray; width: number; height: number } | null): Tex | null {
  const have = find(gpu, key);
  if (have) return have;
  const whole = raster();
  if (!whole) return null;
  const b = trimmed(whole);
  return make(gpu, key, () => {
    const t = keptTexture(gpu, b.width, b.height);
    gpu.device.queue.writeTexture({ texture: t }, b.data as unknown as BufferSource, { bytesPerRow: b.width * 4 }, [b.width, b.height]);
    return t;
  });
}
