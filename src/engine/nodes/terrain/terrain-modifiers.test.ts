import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import type { MaskValue, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const shape = async (params: Record<string, unknown> = {}) => (await (await H()).run('terrain-shape', { detail: '256', ...params })).terrain as TerrainValue;
const mountains = async () => (await (await H()).run('terrain-mountains', { detail: '256' })).terrain as TerrainValue;
const op = async (id: string, params: Record<string, unknown>, inputs: Record<string, unknown>) => (await (await H()).run(id, params, inputs as never)) as Record<string, unknown>;
/** Steepest step between neighbours along a row and a column, in height units per texel. */
async function roughness(t: Harness, v: TerrainValue) {
  const h = await readHeights(t, v);
  let worst = 0;
  let sum = 0;
  for (let y = 1; y < v.size - 1; y += 3) for (let x = 1; x < v.size - 1; x += 3) {
    const d = Math.max(Math.abs(h.at(x + 1, y) - h.at(x, y)), Math.abs(h.at(x, y + 1) - h.at(x, y)));
    worst = Math.max(worst, d);
    sum += Math.abs(h.at(x + 1, y) + h.at(x - 1, y) - 2 * h.at(x, y));
  }
  return { worst, bumps: sum, h };
}

it('erosion: changes the land, keeps it in range, no needles, deterministic; Time 0 is a pass-through', async () => {
  const t = await H();
  const src = await mountains();
  const a = (await op('terrain-erosion', {}, { terrain: src })).terrain as TerrainValue;
  const b = (await op('terrain-erosion', {}, { terrain: src })).terrain as TerrainValue;
  const before = await readHeights(t, src);
  const ha = await readHeights(t, a);
  const hb = await readHeights(t, b);
  let diff = 0;
  let same = 0;
  for (let y = 0; y < 256; y += 4) for (let x = 0; x < 256; x += 4) {
    diff += Math.abs(ha.at(x, y) - before.at(x, y));
    same += Math.abs(ha.at(x, y) - hb.at(x, y));
  }
  expect(diff / 4096, 'land changed').toBeGreaterThan(0.002);
  expect(same).toBe(0);
  expect(ha.min).toBeGreaterThan(before.min - 0.3);
  expect(ha.max).toBeLessThan(before.max + 0.05);
  const r = await roughness(t, a);
  expect(r.worst, 'no needles').toBeLessThan(0.08);
  const zero = (await op('terrain-erosion', { time: 0 }, { terrain: src })).terrain as TerrainValue;
  expect(zero.texture).toBe(src.texture);
});

it('crumble: nothing ends up much steeper than the limit, gentle land is left alone', async () => {
  const t = await H();
  const steep = await shape({ shape: 'plateau', softness: 0 });
  const out = (await op('terrain-crumble', { slope: 30, amount: 1 }, { terrain: steep })).terrain as TerrainValue;
  const limit = Math.tan((30 * Math.PI) / 180) / (256 / 4); // height units per texel
  const before = await roughness(t, steep);
  const after = await roughness(t, out);
  expect(before.worst).toBeGreaterThan(limit * 3);
  expect(after.worst).toBeLessThan(before.worst * 0.6);
  // a flat area stays where it is
  expect(Math.abs(after.h.at(128, 128) - before.h.at(128, 128))).toBeLessThan(0.02);
});

it('combine: Add on top sums, Highest wins takes the max, a mask limits it', async () => {
  const t = await H();
  const a = await shape({ shape: 'ramp', shapeSize: 1 });
  const b = await shape({ shape: 'mountain', shapeSize: 0.4, posX: 0.25 });
  const add = await readHeights(t, (await op('terrain-combine', { mode: 'add', amount: 1 }, { base: a, add: b })).terrain as TerrainValue);
  const ha = await readHeights(t, a);
  const hb = await readHeights(t, b);
  expect(add.at(64, 128)).toBeCloseTo(ha.at(64, 128) + hb.at(64, 128), 2);
  const mx = await readHeights(t, (await op('terrain-combine', { mode: 'max', amount: 1 }, { base: a, add: b })).terrain as TerrainValue);
  expect(mx.at(200, 128)).toBeCloseTo(Math.max(ha.at(200, 128), hb.at(200, 128)), 2);
  const black = t.gpu.passMask({ label: 'black', size: { width: 64, height: 64, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }' });
  t.gpu.retain(black.texture);
  const masked = await readHeights(t, (await op('terrain-combine', { mode: 'add', amount: 1 }, { base: a, add: b, mask: black })).terrain as TerrainValue);
  expect(masked.at(64, 128)).toBeCloseTo(ha.at(64, 128), 2);
});

it('terraces, levels and smooth do what they say', async () => {
  const t = await H();
  const ramp = await shape({ shape: 'ramp', shapeSize: 1, softness: 0 });
  const ter = await readHeights(t, (await op('terrain-terraces', { steps: 4, sharpness: 1 }, { terrain: ramp })).terrain as TerrainValue);
  const levels = new Set<number>();
  for (let y = 0; y < 256; y += 2) levels.add(Math.round(ter.at(128, y) * 4));
  expect(levels.size).toBeLessThanOrEqual(5);
  const flatRows = [...Array(128).keys()].filter((y) => Math.abs(ter.at(128, y * 2 + 1) - ter.at(128, y * 2)) < 0.002).length;
  expect(flatRows).toBeGreaterThan(80);
  const lv = await readHeights(t, (await op('terrain-levels', { heightScale: 2, raise: 0.1 }, { terrain: ramp })).terrain as TerrainValue);
  const hr = await readHeights(t, ramp);
  expect(lv.at(128, 60)).toBeCloseTo(hr.at(128, 60) * 2 + 0.1, 2);
  const inv = await readHeights(t, (await op('terrain-levels', { invert: true }, { terrain: ramp })).terrain as TerrainValue);
  expect(inv.at(128, 250)).toBeGreaterThan(inv.at(128, 5));
  const cut = await readHeights(t, (await op('terrain-levels', { ceiling: 0.5 }, { terrain: ramp })).terrain as TerrainValue);
  expect(cut.max).toBeLessThan(0.51);
  const m = await mountains();
  const sm = (await op('terrain-smooth', { amount: 0.5 }, { terrain: m })).terrain as TerrainValue;
  expect((await roughness(t, sm)).bumps).toBeLessThan((await roughness(t, m)).bumps * 0.5);
});

it('height and slope masks; height map picture is black low and white high', async () => {
  const t = await H();
  const volcano = await shape({ shape: 'mountain', softness: 0.3 });
  const hm = (await op('terrain-height-mask', { from: 0.6, to: 1.5, softness: 0.02 }, { terrain: volcano })).mask as MaskValue;
  const hp = await t.pixels(hm as never);
  expect(hp.at(128, 128)[0]).toBeGreaterThan(200);
  expect(hp.at(5, 5)[0]).toBeLessThan(30);
  const ramp = await shape({ shape: 'ramp', shapeSize: 1, softness: 0 });
  const flat = (await op('terrain-slope-mask', { from: 0, to: 5, softness: 1 }, { terrain: ramp })).mask as MaskValue;
  const steepOnly = (await op('terrain-slope-mask', { from: 30, to: 90 }, { terrain: ramp })).mask as MaskValue;
  // the ramp rises 0.8 over the tile: about 11 degrees, so it is neither flat nor steep in the middle
  expect((await t.pixels(flat as never)).at(128, 128)[0]).toBeLessThan(30);
  expect((await t.pixels(steepOnly as never)).at(128, 128)[0]).toBeLessThan(30);
  const gentle = (await op('terrain-slope-mask', { from: 5, to: 20 }, { terrain: ramp })).mask as MaskValue;
  expect((await t.pixels(gentle as never)).at(128, 128)[0]).toBeGreaterThan(200);
  const pic = (await op('terrain-height-map', {}, { terrain: ramp })).image;
  const pp = await t.pixels(pic as never);
  expect(pp.at(128, 5)[0]).toBeGreaterThan(pp.at(128, 250)[0] + 100);
});
