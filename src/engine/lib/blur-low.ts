import type { ImageValue, NodeGpu } from '../types';

/**
 * The source box-averaged down by `down` to `w` x `h`, for the big-radius blurs. Both blur passes must read THIS picture, so
 * that their one-texel step is one output pixel in x and in y (reading the full-size source made the sideways blur `down`
 * times too narrow). `ceil(down / 2)` bilinear taps each way cover every source texel; about a quarter of a fetch per source pixel.
 */
export function boxDown(gpu: NodeGpu, src: ImageValue, w: number, h: number, down: number): ImageValue {
  return gpu.pass({
    label: 'blur-down',
    size: { width: w, height: h, unit: src.unit / down },
    textures: { src },
    uniforms: { taps: Math.ceil(down / 2) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.taps);
  let cell = 1.0 / u.size;
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5;
      acc += textureSampleLevel(src, smp, uv + o * cell, 0.0);
    }
  }
  return acc / f32(n * n);
}`,
  });
}

/**
 * Separable gaussian blur that STOPS at the reduced size: the caller samples the result with linear filtering at full-size
 * coordinates, so the "blur-up" pass of `gaussianBlur` (a full-size copy that is only ever sampled once more) is not needed.
 * Same kernel and sigma as `gaussianBlur`, so pictures match to rounding. Used by Bloom and Glow (no blur-up pass).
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
  const small = down === 1 ? src : boxDown(gpu, src, w, h, down);
  const horizontal = gpu.pass({ label: 'blur-h', size, textures: { src: small }, uniforms: { dir: [1, 0], sigma }, wgsl });
  return gpu.pass({ label: 'blur-v', size, textures: { src: horizontal }, uniforms: { dir: [0, 1], sigma }, wgsl });
}
