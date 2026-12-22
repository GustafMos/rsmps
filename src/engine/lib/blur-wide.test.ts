import { expect, it } from 'vitest';
import { harness } from '../testing';
import { gaussianBlur } from '../nodes/filter/blur.node';
import { gaussianBlurLow } from './blur-low';
import type { ImageValue } from '../types';

/** The blur as it was before big radii were made as wide sideways as up and down. Radii under 16 (no downscale) must not change. */
const OLD_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let texel = u.dir / vec2f(textureDimensions(src));
  var acc = textureSampleLevel(src, smp, uv, 0.0);
  var total = 1.0;
  let n = i32(ceil(u.sigma * 3.0));
  for (var i = 1; i <= n; i += 2) {
    // two taps per fetch using linear filtering
    let w1 = exp(-0.5 * f32(i * i) / (u.sigma * u.sigma));
    let w2 = exp(-0.5 * f32((i + 1) * (i + 1)) / (u.sigma * u.sigma));
    let wsum = w1 + w2;
    let off = (f32(i) * w1 + f32(i + 1) * w2) / wsum;
    acc += (textureSampleLevel(src, smp, uv + texel * off, 0.0) + textureSampleLevel(src, smp, uv - texel * off, 0.0)) * wsum;
    total += 2.0 * wsum;
  }
  return acc / total;
}`;

it('radius 8 is byte for byte what it was', async () => {
  const t = await harness();
  const src = t.fromFn(192, 108, (x, y) => [(x * 7) & 255, (y * 5) & 255, (x ^ y) & 255, 255]);
  const gpu = t.gpu;
  const h = gpu.pass({ label: 'old-h', size: src, textures: { src }, uniforms: { dir: [1, 0], sigma: 4 }, wgsl: OLD_WGSL });
  const old = gpu.pass({ label: 'old-v', size: src, textures: { src: h }, uniforms: { dir: [0, 1], sigma: 4 }, wgsl: OLD_WGSL });
  const a = await t.pixels(old);
  const b = await t.pixels(gaussianBlur(gpu as never, src, 8));
  expect(Buffer.from(b.data).equals(Buffer.from(a.data))).toBe(true);
});

it('a big blur spreads a small square as far sideways as up and down', async () => {
  const t = await harness();
  const size = 384;
  const c = size / 2;
  const src = t.fromFn(size, size, (x, y) => (Math.abs(x + 0.5 - c) < 4 && Math.abs(y + 0.5 - c) < 4 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const up = 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }';
  for (const r of [16, 24, 40, 80]) {
    for (const [name, blur] of [['blur', gaussianBlur], ['blur-low', gaussianBlurLow]] as const) {
      let out = blur(t.gpu as never, src, r) as ImageValue;
      if (out.width !== size) out = t.gpu.pass({ label: 'up', size: src, textures: { src: out }, wgsl: up });
      const px = await t.pixels(out);
      let sum = 0;
      let xx = 0;
      let yy = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const w = px.at(x, y)[0];
          sum += w;
          xx += w * (x + 0.5 - c) ** 2;
          yy += w * (y + 0.5 - c) ** 2;
        }
      const ratio = Math.sqrt(xx / sum) / Math.sqrt(yy / sum);
      console.log(`${name} r=${r}: sigma x ${Math.sqrt(xx / sum).toFixed(2)}, y ${Math.sqrt(yy / sum).toFixed(2)}`);
      expect(Math.abs(ratio - 1)).toBeLessThan(0.1);
    }
  }
});
