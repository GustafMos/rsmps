/**
 * One picture channel as a mask (brightness, alpha, red, green or blue). Shared by the Image to Mask node and by the wiring rulebook's
 * "picture → mask" ways (convert-run.ts), so both give the same pixels. Colour is read un-premultiplied; alpha is the coverage itself.
 */
import type { ImageValue, MaskValue, NodeGpu } from '../types';

/** Below this 8-bit alpha a texel counts as see-through (the threshold of `pictureMask` in lib/points.ts). */
const SOLID_ALPHA = 250;

export const PICTURE_CHANNELS = [
  { value: 'luma', label: 'Brightness' },
  { value: 'alpha', label: 'Alpha' },
  { value: 'r', label: 'Red' },
  { value: 'g', label: 'Green' },
  { value: 'b', label: 'Blue' },
] as const;
export type PictureChannel = (typeof PICTURE_CHANNELS)[number]['value'];

export function pictureToMask(gpu: Pick<NodeGpu, 'passMask'>, image: ImageValue, channel: PictureChannel, invert = false): MaskValue {
  return gpu.passMask({
    label: 'image-to-mask',
    size: image,
    textures: { src: image },
    uniforms: { ch: PICTURE_CHANNELS.findIndex((c) => c.value === channel), inv: invert },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smpNearest, uv, 0.0);
  let s = unpremul(c);
  var v = luma(s.rgb);
  let ch = i32(u.ch);
  if (ch == 1) { v = c.a; }
  else if (ch == 2) { v = s.r; }
  else if (ch == 3) { v = s.g; }
  else if (ch == 4) { v = s.b; }
  if (u.inv > 0.5) { v = 1.0 - v; }
  return vec4f(v, v, v, 1.0);
}`,
  });
}

/**
 * The lowest alpha of the whole picture as a 1x1 texture (in red). Each pass takes the minimum of 4x4 blocks and reads every texel
 * with `textureLoad` (a sampled shrink would miss a single see-through pixel). Stays on the GPU: a readback would stall video.
 * The caller recycles the result.
 */
function lowestAlpha(gpu: Pick<NodeGpu, 'pass' | 'recycle'>, image: ImageValue): ImageValue {
  let low = image;
  do {
    const prev = low;
    low = gpu.pass({
      label: 'lowest-alpha',
      size: { width: Math.ceil(prev.width / 4), height: Math.ceil(prev.height / 4) },
      textures: { src: prev },
      uniforms: { first: prev === image },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let top = vec2i(textureDimensions(src)) - vec2i(1);
  let base = vec2i(floor(px)) * 4;
  var v = 1.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let c = textureLoad(src, min(base + vec2i(i, j), top), 0);
      v = min(v, select(c.r, c.a, u.first > 0.5));
    }
  }
  return vec4f(v, v, v, 1.0);
}`,
    });
    if (prev !== image) gpu.recycle(prev);
  } while (low.width > 1 || low.height > 1);
  return low;
}

/** Alpha as the mask when the picture has any see-through texel, otherwise its brightness (the "auto" wiring way). */
export function pictureToAutoMask(gpu: Pick<NodeGpu, 'pass' | 'passMask' | 'recycle'>, image: ImageValue): MaskValue {
  const low = lowestAlpha(gpu, image);
  const mask = gpu.passMask({
    label: 'image-to-mask-auto',
    size: image,
    textures: { src: image, low },
    // half a step under the threshold, so float noise around the 8-bit value cannot flip it
    uniforms: { solid: (SOLID_ALPHA - 0.5) / 255 },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smpNearest, uv, 0.0);
  var v = luma(unpremul(c).rgb);
  if (textureLoad(low, vec2i(0), 0).r < u.solid) { v = c.a; }
  return vec4f(v, v, v, 1.0);
}`,
  });
  gpu.recycle(low);
  return mask;
}
