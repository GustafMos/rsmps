/** A surface mask's amount (lib/surface-mask.ts): the CPU sum and the WGSL one say the same. */
import { expect, it } from 'vitest';
import { testGpu } from '../testing';
import { MASK_DEFAULTS, maskAmount, SURFACE_MASK_WGSL, termNumbers, type V3 } from './surface-mask';
import type { SurfaceMaskTerm } from '../types';

const SIZE = 64;
const TERMS: [string, Partial<SurfaceMaskTerm>, V3, number][] = [
  ['as it comes', {}, [0, 1, 0], 0],
  ['ragged and hard', { strength: 0.4, breakup: 1, breakupSize: 0.15, softness: 0, seed: 12 }, [0, 1, 0], 0],
  ['streaks', { streaks: 1, strength: 0.7, seed: 5 }, [0, 1, 0], 0],
  ['streaks along a tilted up, inverted', { streaks: 0.5, invert: true, seed: 997, softness: 1 }, [0.6, 0.8, 0], 0],
  ['pushed by a height map', { strength: 0.5, breakup: 0.3 }, [0, 0, 1], 0.3],
  ['runs below a ledge', { where: 'under', streaks: 0.8, strength: 0.8, breakupSize: 0.07, seed: 3 }, [0, 1, 0], 0],
];

it('gives the same amount on the CPU and on the GPU', async () => {
  const gpu = await testGpu();
  for (const [name, more, up, push] of TERMS) {
    const n = termNumbers({ ...MASK_DEFAULTS, ...more }, up);
    const image = gpu.pass({
      label: 'surface mask test', size: { width: SIZE, height: SIZE, unit: 1 }, uniforms: { a: n.slice(0, 4), b: n.slice(4), push },
      wgsl: `${SURFACE_MASK_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let i = floor(px);
  let p = vec3f(i.x * 0.015625 - 0.40625, i.y * 0.0234375 - 0.5, (i.x + i.y) * 0.0078125);
  let v = maskAmount(fract(i.x * 0.140625 + i.y * 0.0703125), u.a, u.b, p, u.push);
  return vec4f(v, v, v, 1.0);
}`,
    });
    const px = await gpu.read(image, false);
    let worst = 0, sum = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const reach = (x * 0.140625 + y * 0.0703125) % 1;
      const v = maskAmount(reach, n, [x * 0.015625 - 0.40625, y * 0.0234375 - 0.5, (x + y) * 0.0078125], push);
      worst = Math.max(worst, Math.abs(v - px[(y * SIZE + x) * 4] / 255));
      sum += v;
    }
    expect(worst, name).toBeLessThan(0.02);
    // (the mask is neither empty nor full, or nothing was compared)
    expect(sum / (SIZE * SIZE), name).toBeGreaterThan(0.02);
    expect(sum / (SIZE * SIZE), name).toBeLessThan(0.98);
    console.log(name, 'worst', worst.toFixed(4));
  }
});
