/** The shift search skips windows that cannot win. The picture must stay byte for byte what the full search gave (kept here as the reference). */
import { describe, expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const REFERENCE_SHIFT = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.sub);
  var best = vec2f(0.0);
  var bestScore = 1e9;
  for (var sy = -2; sy <= 2; sy++) {
    for (var sx = -2; sx <= 2; sx++) {
      let off = vec2f(f32(sx), f32(sy)) * 0.21 * u.align;
      var sum = 0.0;
      for (var j = 0; j < n; j++) {
        for (var i = 0; i < n; i++) {
          let q = px + off + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) * 0.98;
          sum += textureSampleLevel(edge, smpNearest, q / u.size, 0.0).r;
        }
      }
      let score = sum / f32(n * n) + 0.055 * dot(off, off);
      if (score < bestScore) { bestScore = score; best = off; }
    }
  }
  return vec4f(best, 0.0, 1.0);
}`;

/** Runs the node with its shift pass swapped for the reference one. */
async function withReference<T>(t: Harness, run: () => Promise<T>): Promise<T> {
  const original = t.gpu.pass.bind(t.gpu);
  let swapped = 0;
  t.gpu.pass = (o) => {
    if (o.label !== 'pixelate-shift') return original(o);
    swapped++;
    return original({ ...o, wgsl: REFERENCE_SHIFT });
  };
  try {
    return await run();
  } finally {
    t.gpu.pass = original;
    expect(swapped).toBeGreaterThan(0);
  }
}

describe('pixelate: same bytes as the full shift search', () => {
  it('flat, gradient, noisy and see-through pictures across the edge settings', async () => {
    const t = await harness();
    const mixed = t.fromFn(160, 96, (x, y) => {
      const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 3;
      if ((x - 40) ** 2 + (y - 48) ** 2 < 900) return [200, 60, 60, 255];
      if (x > 110) return [h & 255, (h >> 8) & 255, (h >> 16) & 255, y < 20 ? 0 : 255];
      if (y > 70) return [(x * 255) / 160, (x * 255) / 160, 128, 255];
      return [(x >> 5) * 60, 40, 90, x < 20 && y < 20 ? 90 : 255];
    });
    const pictures = [mixed, t.scene(128, 96), t.checker(96, 96, 7)];
    const settings: Record<string, unknown>[] = [
      { value: 24 },
      { value: 48 },
      { value: 24, alignment: 1, edgeThreshold: 1 },
      { value: 31, alignment: 0.31, edgeThreshold: 0, smoothing: 0 },
      { mode: 'block-size', blockSize: 2.5, smoothing: 4 },
    ];
    const problems: string[] = [];
    for (const [i, image] of pictures.entries())
      for (const params of settings) {
        const got = await t.pixels((await t.run('pixelate', params, { image })).image as ImageValue);
        const want = await withReference(t, async () => t.pixels((await t.run('pixelate', params, { image })).image as ImageValue));
        let max = 0;
        for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
        if (max > 0 || got.data.length !== want.data.length) problems.push(`picture ${i} ${JSON.stringify(params)}: max diff ${max}`);
      }
    expect(problems).toEqual([]);
  }, 300000);
});
