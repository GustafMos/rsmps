/**
 * The words of the Free Fall's opening scene, painted once per size: a title in yellow letters with a red depth behind them, and
 * a line of words on a cream band. Premultiplied pictures. Without a host that draws text (a plain test) there are none.
 */
import type { RenderCtx } from '../../types';
import { keptTexture, once, type Tex } from '../fall/gpu';

export interface Words {
  tex: Tex;
  aspect: number;
  width: number;
  height: number;
}

type Ctx = Pick<RenderCtx<any, any>, 'gpu' | 'host'>;
type Rgb = [number, number, number];

function paint(data: Uint8Array, width: number, bmp: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number, c: Rgb): void {
  for (let r = 0; r < bmp.height; r++) {
    for (let i = 0; i < bmp.width; i++) {
      const a = bmp.data[(r * bmp.width + i) * 4 + 3] / 255;
      if (!a) continue;
      const at = ((y + r) * width + x + i) * 4;
      for (let k = 0; k < 3; k++) data[at + k] = Math.round(c[k] * a + data[at + k] * (1 - a));
      data[at + 3] = Math.round(255 * a + data[at + 3] * (1 - a));
    }
  }
}

function upload(ctx: Ctx, key: string, data: Uint8Array, width: number, height: number): Words {
  const tex = once(ctx.gpu, key, () => {
    const t = keptTexture(ctx.gpu, width, height);
    ctx.gpu.device.queue.writeTexture({ texture: t }, data as unknown as BufferSource, { bytesPerRow: width * 4 }, [width, height]);
    return t;
  });
  return { tex, aspect: width / height, width, height };
}

const made = new WeakMap<GPUDevice, Map<string, Words>>();
function kept(ctx: Ctx, key: string, make: () => Words | undefined): Words | undefined {
  let cache = made.get(ctx.gpu.device);
  if (!cache) made.set(ctx.gpu.device, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const words = make();
  if (words) cache.set(key, words);
  return words;
}

function raster(ctx: Ctx, text: string, font: string, sizePx: number, weight: number, maxWidthPx = 0) {
  const bmp = ctx.host.rasterizeText?.({ text, font, sizePx: Math.round(sizePx), weight, italic: false, align: 'center', lineHeight: 1.06, maxWidthPx });
  // (words the host has not drawn yet are asked for again, never kept)
  return bmp && !(bmp as { pending?: boolean }).pending ? trimmed(bmp) : null;
}

/** Without the empty margins to the left and right (words wrapped to a width come as wide as that). */
export function trimmed(bmp: { data: Uint8ClampedArray; width: number; height: number }): { data: Uint8ClampedArray; width: number; height: number } {
  let from = bmp.width;
  let to = -1;
  for (let y = 0; y < bmp.height; y++) {
    for (let x = 0; x < bmp.width; x++) {
      if (!bmp.data[(y * bmp.width + x) * 4 + 3]) continue;
      from = Math.min(from, x);
      to = Math.max(to, x);
    }
  }
  if (to < from || (from === 0 && to === bmp.width - 1)) return bmp;
  const width = to - from + 1;
  const data = new Uint8ClampedArray(width * bmp.height * 4);
  for (let y = 0; y < bmp.height; y++) data.set(bmp.data.subarray((y * bmp.width + from) * 4, (y * bmp.width + to + 1) * 4), y * width * 4);
  return { data, width, height: bmp.height };
}

/** Big title: on a tall picture each word has its own line. */
export function titlePicture(ctx: Ctx, title: string, font: string, width: number, height: number): Words | undefined {
  const tall = width < height;
  const text = title.split(/\s+/).join('\n');
  return kept(ctx, `freefall title ${text}|${font}|${width}x${height}`, () => {
    let size = tall ? width * 0.14 : Math.min(width * 0.1, height * 0.16);
    let bmp = raster(ctx, text, font, size, 400);
    if (bmp && bmp.width > width * 0.95) bmp = raster(ctx, text, font, (size *= (width * 0.95) / bmp.width), 400);
    if (!bmp) return undefined;
    const deep = Math.max(2, Math.round(size * 0.06));
    const w = Math.min(4096, bmp.width + deep);
    const h = bmp.height + deep;
    const data = new Uint8Array(w * h * 4);
    for (let i = deep; i > 0; i = i - Math.max(1, deep >> 3)) paint(data, w, bmp, i, i, [179, 24, 13]);
    paint(data, w, bmp, 0, 0, [255, 210, 26]);
    return upload(ctx, `freefall title ${text}|${font}|${w}x${h}`, data, w, h);
  });
}

/** A line of words on a cream band. */
export function tagPicture(ctx: Ctx, text: string, width: number, height: number): Words | undefined {
  return kept(ctx, `freefall tag ${text}|${width}x${height}`, () => {
    const tall = width < height;
    const size = tall ? width * 0.042 : Math.max(width * 0.015, height * 0.019);
    const bmp = raster(ctx, text, 'sans-serif', size, 700, width - size * 3);
    if (!bmp) return undefined;
    const pad = Math.round(size * 0.55);
    const w = Math.min(4096, bmp.width + pad * 2);
    const h = bmp.height + pad;
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < data.length; i += 4) data.set([255, 245, 220, 255], i);
    paint(data, w, bmp, pad, pad >> 1, [6, 33, 47]);
    return upload(ctx, `freefall tag ${text}|${w}x${h}`, data, w, h);
  });
}
