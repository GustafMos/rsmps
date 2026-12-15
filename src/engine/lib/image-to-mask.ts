/**
 * One picture channel as a mask (brightness, alpha, red, green or blue). Shared by the Image to Mask node and by the wiring rulebook's
 * "picture → mask" ways (convert-run.ts), so both give the same pixels. Colour is read un-premultiplied; alpha is the coverage itself.
 */
import type { ImageValue, MaskValue, NodeGpu } from '../types';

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
