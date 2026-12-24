/**
 * Disc Gallery's pictures. Every one is asked for small first; the large file only for the one in the middle, under the mouse
 * or open. While a large one is on its way the small one stands.
 */
import type { Host, ImageValue, NodeGpu } from '../../types';
import { demoPicture } from '../fall/demo';
import { Frame, blit, buildMips, keptTexture, mipCount, once } from '../fall/gpu';
import { mipped } from '../rooms/render';
import type { Pic } from './draw';

export const SMALL_SIDE = 480;
export const LARGE_SIDE = 1600;

/** The made-up gallery while no files are added: how many, and their shapes. */
export const DEMO_ASPECTS = [1.6, 1, 1.45, 1.78, 1.5, 1.33, 1.78, 1, 1.6];

export function demoPic(gpu: NodeGpu, i: number): Pic {
  const aspect = DEMO_ASPECTS[i % DEMO_ASPECTS.length];
  return once(gpu, `gallery demo ${i % DEMO_ASPECTS.length}`, () => {
    const w = SMALL_SIDE;
    const h = Math.round(w / aspect);
    const image = demoPicture(gpu, { width: w, height: h }, i);
    const tex = keptTexture(gpu, w, h, 'rgba8unorm', mipCount(w, h));
    const frame = new Frame(gpu);
    blit(gpu, frame, image.texture, tex);
    buildMips(gpu, frame, tex);
    frame.submit();
    return { tex, aspect };
  });
}

export async function loadPic(gpu: NodeGpu, host: Host, id: string, large: boolean, seconds: () => number): Promise<Pic | null> {
  const info = host.assetInfo(id);
  if (!info || !info.width || !info.height) return null;
  const aspect = info.width / info.height;
  if (info.kind === 'video') {
    const at = info.duration > 0 ? seconds() % info.duration : 0;
    const image = await host.assetFrame(id, at, large ? LARGE_SIDE : SMALL_SIDE);
    return image ? { tex: image.texture, aspect } : null;
  }
  // the first time a picture is waited for; later the host says when a better one has come
  const asked = once(gpu, 'gallery asked', () => new Set<string>());
  let image: Pick<ImageValue, 'texture' | 'width' | 'height'> | null = null;
  let tier = '';
  if (host.assetFrameNow && asked.has(id)) {
    if (large) image = host.assetFrameNow(id, LARGE_SIDE);
    if (image) tier = 'large';
    else image = host.assetFrameNow(id, SMALL_SIDE);
  } else {
    asked.add(id);
    image = await host.assetFrame(id, 0, large ? LARGE_SIDE : SMALL_SIDE);
    if (large) tier = 'large';
  }
  return image ? { tex: mipped(gpu, `asset ${id}|${host.assetVersion?.(id) ?? 0}|gallery${tier}`, image), aspect } : null;
}
