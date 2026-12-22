/** One block colour is computed once per block, not once per pixel. The picture must stay byte for byte the same as the one-pass shader (kept here). */
import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';

const REFERENCE = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let cell = floor(px / u.block);
  let lo = cell * u.block;
  let hi = min(lo + vec2f(u.block), dims);
  if (u.center > 0.5) {
    return textureSampleLevel(src, smp, (lo + hi) * 0.5 / dims, 0.0);
  }
  let n = i32(clamp(ceil(u.block), 1.0, 12.0));
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let p = lo + (vec2f(f32(i), f32(j)) + 0.5) / f32(n) * (hi - lo);
      acc += textureSampleLevel(src, smp, p / dims, 0.0);
    }
  }
  return acc / f32(n * n);
}`;

describe('mosaic: same bytes as the one-pass shader', () => {
  it('whole and fractional block sizes, both colour modes, odd picture sizes, see-through parts', async () => {
    const t = await harness();
    const picture = (w: number, h: number) =>
      t.fromFn(w, h, (x, y) => {
        const n = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3;
        return [n & 255, (n >> 8) & 255, (x * 255) / w, x < w / 4 ? (y * 7) & 255 : 255];
      });
    const problems: string[] = [];
    for (const image of [picture(128, 72), picture(101, 67)])
      for (const [block, align] of [[1, false], [2, false], [3, false], [8, false], [13, false], [200, false], [1.3, true], [2.5, true], [7.3, true]] as const)
        for (const mode of ['average', 'center']) {
          const got = await t.pixels((await t.run('mosaic', { block, align, mode }, { image })).image as ImageValue);
          const want = await t.pixels(t.gpu.pass({ label: 'mosaic-reference', size: image, textures: { src: image }, uniforms: { block: align ? block : Math.round(block), center: mode === 'center' }, wgsl: REFERENCE }));
          let max = 0;
          for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
          if (max > 0 || got.data.length !== want.data.length) problems.push(`${image.width}x${image.height} block ${block} ${mode}: max diff ${max}`);
        }
    expect(problems).toEqual([]);
  }, 300000);
});
