import type { ImageValue, NodeGpu } from '../types';

/**
 * Separable gaussian blur that STOPS at the reduced size: the caller samples the result with linear filtering at full-size
 * coordinates, so the "blur-up" pass of `gaussianBlur` (a full-size copy that is only ever sampled once more) is not needed.
 * Same kernel and sigma as `gaussianBlur`, so pictures match to rounding. Used by Bloom and Glow (2 passes per blur, not 3).
 */
export function gaussianBlurLow(gpu: NodeGpu, src: ImageValue, radiusTexels: number): ImageValue {
  if (radiusTexels < 0.05) return src;
  const down = Math.max(1, Math.floor(radiusTexels / 8));
  const w = Math.max(1, Math.round(src.width / down));
  const h = Math.max(1, Math.round(src.height / down));
  const sigma = radiusTexels / down / 2;
  const wgsl = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let texel = u.dir / vec2f(textureDimensions(src));
  var acc = textureSampleLevel(src, smp, uv, 0.0);
  var total = 1.0;
  let n = i32(ceil(u.sigma * 3.0));
  for (var i = 1; i <= n; i += 2) {
    let w1 = exp(-0.5 * f32(i * i) / (u.sigma * u.sigma));
    let w2 = exp(-0.5 * f32((i + 1) * (i + 1)) / (u.sigma * u.sigma));
    let wsum = w1 + w2;
    let off = (f32(i) * w1 + f32(i + 1) * w2) / wsum;
    acc += (textureSampleLevel(src, smp, uv + texel * off, 0.0) + textureSampleLevel(src, smp, uv - texel * off, 0.0)) * wsum;
    total += 2.0 * wsum;
  }
  return acc / total;
}`;
  const size = { width: w, height: h, unit: src.unit / down };
  const horizontal = gpu.pass({ label: 'blur-h', size, textures: { src }, uniforms: { dir: [1, 0], sigma }, wgsl });
  return gpu.pass({ label: 'blur-v', size, textures: { src: horizontal }, uniforms: { dir: [0, 1], sigma }, wgsl });
}
