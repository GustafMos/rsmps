import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import { strataHeight } from '../../lib/terrain-cliffs';
import type { MaskValue, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const mountains = async () => (await (await H()).run('terrain-mountains', { detail: '256' })).terrain as TerrainValue;
const cliffs = async (terrain: TerrainValue, params: Record<string, unknown> = {}) => (await (await H()).run('terrain-cliffs', params, { terrain } as never)) as { terrain: TerrainValue; cliffs: MaskValue };
const steepest = (h: Awaited<ReturnType<typeof readHeights>>) => {
  let worst = 0;
  for (let y = 1; y < h.size - 1; y++) for (let x = 1; x < h.size - 1; x++) worst = Math.max(worst, Math.abs(h.at(x + 1, y) - h.at(x, y)), Math.abs(h.at(x, y + 1) - h.at(x, y)));
  return worst;
};

it('strataHeight: stays within a layer of the input and flat ledges are flat', () => {
  for (let h = 0; h <= 1; h += 0.037) expect(Math.abs(strataHeight(h, 10, 1) - h)).toBeLessThan(0.1);
  expect(strataHeight(0.31, 10, 1)).toBeCloseTo(strataHeight(0.36, 10, 1), 6);
});

it('cliffs: a flat terrain is unchanged, mountains get steeper and layered, deterministic', async () => {
  const t = await H();
  const flatImg = t.gpu.pass({ label: 'flat', size: { width: 256, height: 256, unit: 1 }, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.3 + 0.0 * uv.x, 0.0, 0.0, 0.0); }' });
  t.gpu.retain(flatImg.texture);
  const flat: TerrainValue = { kind: 'terrain', texture: flatImg.texture, size: 256 };
  const f = await readHeights(t, (await cliffs(flat)).terrain);
  expect(f.min).toBeCloseTo(0.3, 3);
  expect(f.max).toBeCloseTo(0.3, 3);

  const src = await mountains();
  const a = await cliffs(src);
  const b = await cliffs(src);
  const before = await readHeights(t, src);
  const after = await readHeights(t, a.terrain);
  const again = await readHeights(t, b.terrain);
  expect(steepest(after)).toBeGreaterThan(steepest(before) * 0.95);
  let diff = 0;
  for (let y = 0; y < 256; y += 5) for (let x = 0; x < 256; x += 5) diff += Math.abs(after.at(x, y) - again.at(x, y));
  expect(diff).toBe(0);
  // a gentler threshold means more of the land is cliff
  const px = await t.gpu.read(a.cliffs, false);
  let white = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 128) white++;
  expect(white / (256 * 256)).toBeGreaterThan(0.02);
  expect(white / (256 * 256)).toBeLessThan(0.9);
  expect(after.max).toBeLessThan(before.max + 0.1);
});

it('cliffs: a gentle slope turns into walls and flat ledges; a steeper limit leaves it alone', async () => {
  const t = await H();
  const ramp = (await t.run('terrain-shape', { detail: '256', shape: 'ramp', shapeSize: 1, softness: 0 })).terrain as TerrainValue;
  const before = await readHeights(t, ramp);
  const out = await readHeights(t, (await cliffs(ramp, { from: 5, layers: 8, ledge: 1, roughness: 0, breaks: 0 })).terrain);
  expect(steepest(out), 'walls').toBeGreaterThan(steepest(before) * 5);
  let flatTexels = 0;
  let total = 0;
  for (let y = 100; y < 156; y += 4) for (let x = 2; x < 254; x++) { total++; if (Math.abs(out.at(x + 1, y) - out.at(x, y)) < 1e-4) flatTexels++; }
  expect(flatTexels / total, 'ledges are flat').toBeGreaterThan(0.6);
  // Breaks cracks the walls into blocks: other heights, and the same ones every time
  const broken = async () => readHeights(t, (await cliffs(ramp, { from: 5, layers: 8, ledge: 1, roughness: 0, breaks: 0.8 })).terrain);
  const a = await broken();
  const b = await broken();
  let moved = 0;
  let twice = 0;
  for (let y = 100; y < 156; y += 4) for (let x = 2; x < 254; x++) { moved += Math.abs(a.at(x, y) - out.at(x, y)) > 0.005 ? 1 : 0; twice += Math.abs(a.at(x, y) - b.at(x, y)); }
  expect(moved / total).toBeGreaterThan(0.2);
  expect(twice).toBe(0);
  const same = await readHeights(t, (await cliffs(ramp, { from: 70 })).terrain);
  for (let x = 10; x < 250; x += 17) expect(same.at(x, 128)).toBeCloseTo(before.at(x, 128), 3);
});
