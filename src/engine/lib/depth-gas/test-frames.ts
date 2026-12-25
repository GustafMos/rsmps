/** Test helper: a depth source that changes with the frame, as a video or a camera does (a plain `source` counts as a still). */
import { defineNode } from '../../define';

let frames: ((frame: number) => { texture: GPUTexture; width: number; height: number }) | null = null;
export const setFrames = (f: typeof frames): void => {
  frames = f;
};

export const framesNode = defineNode({
  id: 'test-depth-frames',
  title: 'Frames',
  category: 'input',
  description: 'test source',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    const src = frames!(Math.round(ctx.time.frame));
    return { image: ctx.gpu.pass({ label: 'test-depth-frames', size: { width: src.width, height: src.height, unit: 1 }, textures: { src: { texture: src.texture } }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureLoad(src, vec2i(px), 0); }' }) };
  },
});
