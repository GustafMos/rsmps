import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import type { MaskValue, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const mountains = async () => (await (await H()).run('terrain-mountains', { detail: '256' })).terrain as TerrainValue;
const flat = async (): Promise<TerrainValue> => {
  const t = await H();
  const img = t.gpu.pass({ label: 'flat', size: { width: 256, height: 256, unit: 1 }, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.3, 0.0, 0.0, 0.0); }' });
  t.gpu.retain(img.texture);
  return { kind: 'terrain', texture: img.texture, size: 256 };
};
const rivers = async (terrain: TerrainValue, params: Record<string, unknown> = {}) => (await (await H()).run('terrain-rivers', params, { terrain } as never)) as { terrain: TerrainValue; river: MaskValue; wet: MaskValue };
const maskPixels = async (m: MaskValue) => await (await H()).gpu.read(m, false);

it('rivers: carved terrain is lower where the river mask is white, rivers exist on mountains, deterministic', async () => {
  const t = await H();
  const src = await mountains();
  const a = await rivers(src);
  const b = await rivers(src);
  const before = await readHeights(t, src);
  const after = await readHeights(t, a.terrain);
  const px = await maskPixels(a.river);
  const px2 = await maskPixels(b.river);
  expect(Buffer.from(px).equals(Buffer.from(px2))).toBe(true);
  const n = src.size;
  let white = 0;
  let dropWhite = 0;
  let dropOther = 0;
  let other = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = before.at(x, y) - after.at(x, y);
    if (px[(y * n + x) * 4] > 200) { white++; dropWhite += d; } else { other++; dropOther += d; }
  }
  expect(white / (n * n), 'some river').toBeGreaterThan(0.01);
  expect(white / (n * n), 'not everything').toBeLessThan(0.4);
  expect(dropWhite / white, 'river bed lower').toBeGreaterThan(0.01);
  expect(dropWhite / white).toBeGreaterThan((dropOther / other) * 3);
  expect(after.max).toBeLessThanOrEqual(before.max + 1e-3);
});

it('rivers: more Amount means more river; none on flat land; Depth 0 leaves the land alone', async () => {
  const src = await mountains();
  const few = await maskPixels((await rivers(src, { amount: 0.1 })).river);
  const many = await maskPixels((await rivers(src, { amount: 0.9 })).river);
  const sum = (p: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i]; return s; };
  expect(sum(many)).toBeGreaterThan(sum(few) * 1.3);
  const f = await flat();
  const fr = await rivers(f);
  expect(sum(await maskPixels(fr.river))).toBe(0);
  const zero = await rivers(src, { depth: 0 });
  expect(zero.terrain.texture).toBe(src.texture);
});
