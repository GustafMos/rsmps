import { expect, it } from 'vitest';
import { harness } from '../testing';
import { gaussianBlur } from '../nodes/filter/blur.node';
import { gaussianBlurLow } from './blur-low';

/** The cheaper blur (no blur-up pass) must give the same picture once sampled at full size: mean abs diff under 1/255 per channel. */
it('gaussianBlurLow sampled at full size equals gaussianBlur, with fewer passes', async () => {
  const t = await harness();
  const gpu = t.gpu as any;
  const src = t.fromFn(240, 135, (x, y) => (Math.hypot(x - 120, y - 67) < 20 || (x > 10 && x < 30 && y > 100) ? [255, 255, 255, 255] : [20, 40, 80, 255]));
  const up = { label: 'up', size: src, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }' };
  for (const r of [4, 24, 60]) {
    const a0 = gpu.stats().objects.submits;
    const old = gaussianBlur(gpu, src, r);
    const a1 = gpu.stats().objects.submits;
    const low = gaussianBlurLow(gpu, src, r);
    const a2 = gpu.stats().objects.submits;
    expect(a2 - a1).toBeLessThanOrEqual(a1 - a0);
    expect(a2 - a1).toBe(r < 16 ? 2 : 3);
    const full = gpu.pass({ ...up, textures: { src: low } });
    expect(await t.diff(old as never, full as never)).toBeLessThan(1);
  }
});
