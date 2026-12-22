/** Cells too far away to paint a pixel are skipped early. The picture must stay byte for byte what the shader without that early exit gives. */
import { describe, expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import type { ImageValue } from '../../types';

const EARLY_EXIT = 'if (dot2(px - c) > u.reach * u.reach) { return vec4f(0.0); }';

async function withoutEarlyExit<T>(t: Harness, run: () => Promise<T>): Promise<T> {
  const original = t.gpu.pass.bind(t.gpu);
  let swapped = 0;
  t.gpu.pass = (o) => {
    if (o.label !== 'shape-dither') return original(o);
    expect(o.wgsl).toContain(EARLY_EXIT);
    swapped++;
    return original({ ...o, wgsl: o.wgsl.replace(EARLY_EXIT, '') });
  };
  try {
    return await run();
  } finally {
    t.gpu.pass = original;
    expect(swapped).toBeGreaterThan(0);
  }
}

describe('shape dither: same bytes with the early exit', () => {
  it('every built-in shape and a picture stamp, at the largest sizes, turned, offset and soft', async () => {
    const t = await harness();
    const image = t.fromFn(160, 96, (x, y) => [(x * 255) / 159, (x * 255) / 159, ((y * 5) & 255), x < 20 && y < 20 ? 0 : 255]);
    const stamp = t.fromFn(32, 24, (x, y) => [255, 255, 255, (x + y) % 9 ? 255 : 0]);
    const all = ['circle', 'square', 'rounded', 'octagon', 'diamond', 'triangle', 'star', 'star4', 'cross', 'heart', 'shapeA'];
    const bands = (size: number, width: number) => all.slice(0, 8).map((shape, i) => ({ upTo: (i + 1) * 31 + 7, shape, size, width }));
    const more = (size: number, width: number) => all.slice(5).map((shape, i) => ({ upTo: (i + 1) * 42 + 3, shape, size, width }));
    const settings: Record<string, unknown>[] = [
      {},
      { bands: bands(100, 100), cell: 16 },
      { bands: more(100, 100), cell: 16, rotation: 37, jitter: 180 },
      { bands: bands(300, 100), sizePct: 200, cell: 12, rotation: 45, feather: 1, layout: 'offset' },
      { bands: more(300, 300), sizePct: 200, cell: 10, jitter: 90, feather: 1, toneScale: 1 },
      { bands: more(100, 10), sizePct: 100, cell: 3, feather: 0, layout: 'offset' },
      { bands: bands(5, 300), sizePct: 10, cell: 40, toneScale: 0 },
    ];
    const problems: string[] = [];
    for (const params of settings) {
      const stamped = JSON.stringify(params).includes('shapeA');
      const run = async () => t.pixels((await t.run('shape-dither', params, stamped ? { image, shapeA: stamp } : { image })).image as ImageValue);
      const got = await run();
      const want = await withoutEarlyExit(t, run);
      let max = 0;
      for (let k = 0; k < want.data.length; k++) max = Math.max(max, Math.abs(got.data[k] - want.data[k]));
      if (max > 0) problems.push(`${JSON.stringify(params).slice(0, 80)}: max diff ${max}`);
    }
    expect(problems).toEqual([]);
  }, 300000);
});
