/**
 * What the gas is fed: a steady depth picture and how it moves. This is the shape of the Depth Stabilizer's API (lib/depth-stable.ts); until that is
 * wired in, `stableRun` here is a stand-in that copies the depth and reports no motion. To swap: import `stableRun` from '../depth-stable' in the
 * node and delete this file.
 *
 *   depth   rgba16float: r = stable depth, g = valid (0..1), b = mask, a = raw depth
 *   motion  rgba16float: xy = lateral speed in picture HEIGHTS per second (x right, y DOWN), z = depth units per second (+ = nearer),
 *           w = confidence 0..1
 */
import type { NodeGpu } from '../../types';

export interface StableAsk {
  depth: GPUTexture;
  mask?: GPUTexture | null;
  grid: { width: number; height: number };
  aspect: number;
  near: number;
  far: number;
  steady: number;
  fillHoles: boolean;
  frame: number;
  dt: number;
  live: boolean;
  still: boolean;
  sig: string;
}

export interface Stable {
  depth: GPUTexture;
  motion: GPUTexture;
  normals?: GPUTexture;
}

/** Tests give the stand-in a motion picture: RGBA floats in the encoding above, or null for none. */
export type MotionHook = (frame: number) => { data: Float32Array; width: number; height: number } | null;
let hook: MotionHook | null = null;
export const setMotionHook = (h: MotionHook | null): void => {
  hook = h;
};

export function stableRun(gpu: NodeGpu, _key: string): { advance(ask: StableAsk): Stable } {
  return {
    advance(ask) {
      const size = { width: ask.grid.width, height: ask.grid.height, unit: 1 };
      const textures: Record<string, { texture: GPUTexture }> = { depthMap: { texture: ask.depth } };
      if (ask.mask) textures.onlyHere = { texture: ask.mask };
      const depth = gpu.pass({
        label: 'depth-gas-stable',
        size,
        format: 'rgba16float',
        textures,
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = textureSampleLevel(depthMap, smp, uv, 0.0).r;
  return vec4f(d, 1.0, ${ask.mask ? 'textureSampleLevel(onlyHere, smp, uv, 0.0).r' : '1.0'}, d);
}`,
      }).texture;
      const moved = hook?.(ask.frame);
      const data = moved ?? { data: new Float32Array(4 * 4 * 4), width: 4, height: 4 };
      return { depth, motion: gpu.dataTexture(data.data, data.width, data.height).texture };
    },
  };
}
