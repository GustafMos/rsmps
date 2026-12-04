import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import { writePng } from '../../lib/gen-3d-testutil';
import type { ImageValue, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const gen = async (id: string, params: Record<string, unknown> = {}, inputs: Record<string, unknown> = {}) => {
  const t = await H();
  const out = await t.run(id, { detail: '256', ...params }, inputs as never);
  return { out, terrain: out.terrain as TerrainValue, preview: out.preview as ImageValue };
};

for (const id of ['terrain-mountains', 'terrain-hills', 'terrain-dunes', 'terrain-shape']) {
  it(`${id}: makes a square terrain with real relief, a preview, and is deterministic`, async () => {
    const t = await H();
    const a = await gen(id);
    expect(a.terrain.kind).toBe('terrain');
    expect(a.terrain.size).toBe(256);
    expect(a.terrain.texture.format).toBe('rgba16float');
    const h = await readHeights(t, a.terrain);
    expect(h.min).toBeGreaterThan(-0.4);
    expect(h.max).toBeLessThan(1.6);
    expect(h.max - h.min, 'relief').toBeGreaterThan(0.2);
    expect(a.preview.width).toBe(256);
    const b = await gen(id);
    expect(await t.diff(a.preview, b.preview)).toBe(0);
    if (process.env.RSMPS_PREVIEW_DIR) writePng(`c-preview-${id}`, await t.pixels(a.preview), false);
  });
}

it('mountains: Seed changes the land, Move slides it, Detail keeps the big shapes', async () => {
  const t = await H();
  const a = await readHeights(t, (await gen('terrain-mountains', { seed: 1 })).terrain);
  const b = await readHeights(t, (await gen('terrain-mountains', { seed: 2 })).terrain);
  let d = 0;
  for (let y = 0; y < 256; y += 16) for (let x = 0; x < 256; x += 16) d += Math.abs(a.at(x, y) - b.at(x, y));
  expect(d / 256).toBeGreaterThan(0.05);
  // Move X by a quarter tile: the land at x+64 now shows at x
  const m = await readHeights(t, (await gen('terrain-mountains', { seed: 1, moveX: 0.25 })).terrain);
  let e = 0;
  for (let y = 0; y < 256; y += 16) for (let x = 0; x < 192; x += 16) e += Math.abs(m.at(x, y) - a.at(x + 64, y));
  expect(e / 192).toBeLessThan(0.01);
  // Medium detail: the same land, only finer detail on top
  const hi = await readHeights(t, (await gen('terrain-mountains', { seed: 1, detail: '512' })).terrain);
  let f = 0;
  for (let y = 0; y < 256; y += 16) for (let x = 0; x < 256; x += 16) f += Math.abs(hi.at(x * 2, y * 2) - a.at(x, y));
  expect(f / 256).toBeLessThan(0.08);
});

it('terrain shape: a volcano is high on the slopes with a dip in the middle; a ramp rises to the far edge', async () => {
  const t = await H();
  const v = await readHeights(t, (await gen('terrain-shape', { shape: 'volcano' })).terrain);
  const centre = v.at(128, 128);
  const slope = v.at(128 + 30, 128);
  const outside = v.at(5, 5);
  expect(slope).toBeGreaterThan(centre);
  expect(centre).toBeGreaterThan(outside);
  const r = await readHeights(t, (await gen('terrain-shape', { shape: 'ramp', shapeSize: 1 })).terrain);
  expect(r.at(128, 10)).toBeGreaterThan(r.at(128, 245) + 0.5);
});

it('dunes: the slip face is steeper than the windward side', async () => {
  const t = await H();
  const h = await readHeights(t, (await gen('terrain-dunes', { windDeg: 0, wobble: 0 })).terrain);
  // wind from the far side (row 0) blowing toward you: walk down the rows and compare rises with falls
  let maxUp = 0;
  let maxDown = 0;
  for (let y = 1; y < 256; y++) {
    const d = h.at(128, y) - h.at(128, y - 1);
    maxUp = Math.max(maxUp, d);
    maxDown = Math.max(maxDown, -d);
  }
  expect(maxDown).toBeGreaterThan(maxUp * 1.8);
});

it('picture to terrain: bright is high, Invert flips, a wide picture is cropped to its middle', async () => {
  const t = await H();
  const pic = t.gpu.pass({ label: 'grad', size: { width: 128, height: 64, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(uv.x), 1.0); }' });
  t.gpu.retain(pic.texture);
  const a = await readHeights(t, (await gen('picture-to-terrain', { smooth: 0 }, { picture: pic })).terrain);
  expect(a.at(250, 128)).toBeGreaterThan(a.at(5, 128) + 0.3);
  // cropped: the left edge of the land is the picture's quarter mark, not black
  expect(a.at(0, 128)).toBeGreaterThan(0.15);
  const inv = await readHeights(t, (await gen('picture-to-terrain', { smooth: 0, invert: true }, { picture: pic })).terrain);
  expect(inv.at(5, 128)).toBeGreaterThan(inv.at(250, 128));
  const sm = await readHeights(t, (await gen('picture-to-terrain', { smooth: 1 }, { picture: pic })).terrain);
  expect(sm.max - sm.min).toBeGreaterThan(0.2);
});
