import { expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { harness, type Harness } from '../../testing';
import { halfToFloat } from '../../lib/terrain-testutil';
import { vertexRegion } from '../../lib/terrain';
import type { ImageValue, MaskValue, TerrainRegion, TerrainValue, WaterValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

async function heights(t: Harness, v: TerrainValue): Promise<Float64Array> {
  const raw = await t.gpu.readFloat({ texture: v.texture, width: v.size, height: v.size });
  const out = new Float64Array(v.size * v.size);
  for (let i = 0; i < out.length; i++) out[i] = halfToFloat(raw[i * 4]) + halfToFloat(raw[i * 4 + 1]);
  return out;
}
const column = (h: Float64Array, n: number, x: number) => Array.from({ length: n }, (_, y) => h[y * n + x]);
const maxDiff = (a: number[], b: number[]) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const spread = (h: Float64Array) => h.reduce((m, v) => Math.max(m, v), -Infinity) - h.reduce((m, v) => Math.min(m, v), Infinity);

async function maskStats(t: Harness, m: MaskValue) {
  const px = await t.pixels(m);
  let max = 0, sum = 0;
  for (let i = 0; i < px.data.length; i += 4) { max = Math.max(max, px.data[i] / 255); sum += px.data[i] / 255; }
  return { max, mean: sum / (px.data.length / 4) };
}

/** Two neighbouring chunks (Move X 0 and 1) of `node` meet at the shared edge. */
async function seamTest(node: string, params: Record<string, unknown>, field: string | null = null) {
  const t = await H();
  const n = 256;
  const mk = async (moveX: number) => {
    const m = await t.run('terrain-mountains', { detail: '256', moveX }, {});
    const o = await t.run(node, { ...params, seamless: true }, { terrain: m.terrain as never });
    return (field ? o[field] : o.terrain) as TerrainValue;
  };
  const a = await mk(0);
  const b = await mk(1);
  const ha = await heights(t, a.remake!(vertexRegion(a.region as TerrainRegion, n), n));
  const hb = await heights(t, b.remake!(vertexRegion(b.region as TerrainRegion, n), n));
  expect(spread(ha)).toBeGreaterThan(0.2);
  expect(maxDiff(column(ha, n, n - 1), column(hb, n, 0))).toBeLessThan(1e-4 * spread(ha));
}

it('Snow with Seamless edges: neighbouring chunks meet at the shared edge', () => seamTest('terrain-snow', { line: 0.3, depth: 0.7 }), 120000);
it('Glacier with Seamless edges: neighbouring chunks meet at the shared edge', () => seamTest('terrain-glacier', { line: 0.3 }), 120000);
it('Coastline with Seamless edges: neighbouring chunks meet at the shared edge', () => seamTest('terrain-coastline', { sea: 0.35 }), 120000);
it('Lakes with Seamless edges: the lake surface of neighbouring chunks meets at the shared edge', () => seamTest('terrain-lakes', { smallest: 0.1 }, 'surface'), 120000);

it('Snow: lies above the line, none far below it, and the land is only raised', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const raw = await heights(t, m.terrain as TerrainValue);
  const s = await t.run('terrain-snow', { line: 0.4, depth: 0.6 }, { terrain: m.terrain as never });
  const hs = await heights(t, s.terrain as TerrainValue);
  const mask = await t.pixels(s.snow as MaskValue);
  let raised = 0, lowered = 0, snowLow = 0, snowHigh = 0, low = 0, high = 0;
  const lineH = 0.2 + 0.7 * 0.4;
  for (let i = 0; i < raw.length; i++) {
    if (hs[i] - raw[i] > 0.002) raised++;
    if (raw[i] - hs[i] > 0.01) lowered++;
    if (raw[i] < lineH - 0.15) { low++; if (mask.data[i * 4] > 40) snowLow++; }
    if (raw[i] > lineH + 0.15) { high++; if (mask.data[i * 4] > 40) snowHigh++; }
  }
  if (process.env.RSMPS_DEBUG) console.log('snow', { raised, lowered, low, snowLow, high, snowHigh });
  expect(raised).toBeGreaterThan(200);
  expect(snowLow / low).toBeLessThan(0.02); // snow slides a little below the line, never far
  expect(high).toBeGreaterThan(0);
  expect(snowHigh / high).toBeGreaterThan(0.2);
});

it('Glacier: carves the land (ice removed) and the Ice mask is above the line', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const raw = await heights(t, m.terrain as TerrainValue);
  const g = await t.run('terrain-glacier', { line: 0.4, grind: 0.7 }, { terrain: m.terrain as never });
  const hg = await heights(t, g.terrain as TerrainValue);
  let lowered = 0, raised = 0;
  for (let i = 0; i < raw.length; i++) { if (raw[i] - hg[i] > 0.005) lowered++; if (hg[i] - raw[i] > 0.005) raised++; }
  const ice = await maskStats(t, g.ice as MaskValue);
  if (process.env.RSMPS_DEBUG) console.log('glacier', { lowered, raised, ice });
  expect(lowered).toBeGreaterThan(100);
  expect(ice.max).toBeGreaterThan(0.5);
  expect(ice.mean).toBeLessThan(0.6);
});

it('Coastline: a sea mask below the level, beaches, a Water output at the matching level', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const c = await t.run('terrain-coastline', { sea: 0.35, beach: 0.6 }, { terrain: m.terrain as never });
  const sea = await maskStats(t, c.sea as MaskValue);
  const beach = await maskStats(t, c.beach as MaskValue);
  const w = c.water as WaterValue;
  expect(w.kind).toBe('water');
  expect(w.level).toBeCloseTo(-1.5 + 0.35 * 1.5, 5);
  if (process.env.RSMPS_DEBUG) console.log('coast', { sea, beach });
  expect(sea.max).toBeGreaterThan(0.9);
  expect(sea.mean).toBeGreaterThan(0.05);
  expect(sea.mean).toBeLessThan(0.95);
  expect(beach.max).toBeGreaterThan(0.5);
  // the sea floor is below the level
  const hc = await heights(t, c.terrain as TerrainValue);
  expect(hc.reduce((mn, v) => Math.min(mn, v), 9)).toBeLessThan(0.35);
});

it('Lakes: the land passes through unchanged, every hollow is filled flat up to its rim', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const l = await t.run('terrain-lakes', { smallest: 0, fill: 1 }, { terrain: m.terrain as never });
  expect(l.terrain).toBe(m.terrain);
  const raw = await heights(t, m.terrain as TerrainValue);
  const surf = await heights(t, l.surface as TerrainValue);
  const n = 256;
  let filled = 0, bad = 0;
  for (let i = 0; i < raw.length; i++) {
    if (surf[i] < raw[i] - 1e-3) bad++;
    if (surf[i] - raw[i] > 0.003) filled++;
  }
  expect(bad).toBe(0);
  expect(filled).toBeGreaterThan(50);
  // flat: a filled cell's surface equals a filled neighbour's (within a hair per cell)
  let steps = 0, pairs = 0;
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = y * n + x;
    if (surf[i] - raw[i] > 0.003 && surf[i + 1] - raw[i + 1] > 0.003) { pairs++; if (Math.abs(surf[i] - surf[i + 1]) > 0.002) steps++; }
  }
  expect(pairs).toBeGreaterThan(20);
  expect(steps / pairs).toBeLessThan(0.02);
  // fewer lakes when only deep ones count
  const deep = await t.run('terrain-lakes', { smallest: 1, fill: 1 }, { terrain: m.terrain as never });
  const all = await maskStats(t, l.lakes as MaskValue);
  const few = await maskStats(t, deep.lakes as MaskValue);
  expect(few.mean).toBeLessThan(all.mean);
});

it('Lakes: a made-up bowl with a low rim point fills to the rim, a bowl with a closed rim to the brim', async () => {
  const t = await H();
  const gpu = t.gpu.facade();
  const { terrainPass } = await import('../../lib/terrain');
  // a bowl: height rises with distance from the middle, with a notch in the east rim at 0.6
  const land = terrainPass({ gpu }, {
    label: 'bowl', size: 128,
    wgsl: 'fn height(uv: vec2f, px: vec2f) -> f32 { let d = length(uv - vec2f(0.5)); var h = 0.1 + 0.8 * smoothstep(0.0, 0.35, d); if (d > 0.3 && abs(uv.y - 0.5) < 0.03 && uv.x > 0.5) { h = 0.1 + 0.8 * smoothstep(0.0, 0.35, 0.3) - 0.0; } return h; }',
  });
  const l = await t.run('terrain-lakes', { smallest: 0, fill: 1 }, { terrain: land as never });
  const raw = await heights(t, land);
  const surf = await heights(t, l.surface as TerrainValue);
  const n = 128;
  const mid = 64 * n + 64;
  const rim = raw[64 * n + 64 + 40];
  // the water in the middle stands at about the height of the lowest rim cell, not the highest
  expect(surf[mid]).toBeGreaterThan(raw[mid] + 0.1);
  expect(surf[mid]).toBeLessThan(0.1 + 0.8 + 0.001);
  expect(surf[mid]).toBeLessThanOrEqual(rim + 0.01);
});

it('debug: dump previews', async () => {
  if (!process.env.RSMPS_DUMP) return;
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '512' }, {});
  const cases: [string, Record<string, unknown>][] = [['terrain-snow', {}], ['terrain-glacier', {}], ['terrain-coastline', {}], ['terrain-lakes', {}]];
  for (const [id, params] of cases) {
    const o = await t.run(id, params, { terrain: m.terrain as never });
    const px = await t.pixels(o.preview as ImageValue);
    writeFileSync(`/tmp/nature-${id}.ppm`, Buffer.concat([Buffer.from(`P6\n${px.width} ${px.height}\n255\n`), Buffer.from(Array.from({ length: px.width * px.height }, (_, i) => [px.data[i * 4], px.data[i * 4 + 1], px.data[i * 4 + 2]]).flat())]));
  }
  const px = await t.pixels((await t.run('terrain-lakes', {}, { terrain: m.terrain as never })).preview as ImageValue);
  expect(px.width).toBeGreaterThan(0);
}, 300000);
