import type { ImageValue, NodeGpu } from '../types';

/**
 * The cross-fade of Make Loop and Loop Sync: `k` = 0 shows `head` (the footage that follows the end), `k` = 1 shows `current`
 * (the real start). One shader, shared so the two nodes fade the same way.
 */
export function crossfadePass(gpu: NodeGpu, current: ImageValue, head: ImageValue, k: number): ImageValue {
  return gpu.pass({
    label: 'loop-blend',
    size: current,
    textures: { ta: head, tb: current },
    uniforms: { k },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(ta, smp, uv, 0.0);
  let b = textureSampleLevel(tb, smpNearest, uv, 0.0);
  return mix(a, b, u.k);
}`,
  });
}
