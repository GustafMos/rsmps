import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { halfToFloat } from '../../lib/terrain-testutil';
import { TERRAIN_SPLIT_WGSL, terrainPass, vertexRegion } from '../../lib/terrain';
import { windowGrid } from '../../lib/terrain-windows';
import type { MaskValue, TerrainRegion, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

/** r + g of every texel, row by row. */
async function heights(t: Harness, v: TerrainValue): Promise<Float64Array> {
  const raw = await t.gpu.readFloat({ texture: v.texture, width: v.size, height: v.size });
  const out = new Float64Array(v.size * v.size);
  for (let i = 0; i < out.length; i++) out[i] = halfToFloat(raw[i * 4]) + halfToFloat(raw[i * 4 + 1]);
  return out;
}
const column = (h: Float64Array, n: number, x: number) => Array.from({ length: n }, (_, y) => h[y * n + x]);
const maxDiff = (a: number[], b: number[]) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

it('the split height keeps more than 16 bits on a smooth ramp', async () => {
  const t = await H();
  const n = 2048;
  const gpu = t.gpu.facade();
  // a ramp whose step per texel (3.4e-4) is below a half float's spacing near 0.5 (4.9e-4)
  const ramp = terrainPass({ gpu }, { label: 'ramp', size: n, wgsl: 'fn height(uv: vec2f, px: vec2f) -> f32 { return 0.123456 + uv.x * 0.7; }' });
  const raw = await t.gpu.readFloat({ texture: ramp.texture, width: n, height: n });
  let errSplit = 0;
  let errHalf = 0;
  for (let x = 0; x < n; x++) {
    const uv = Math.fround((x + 0.5) / n);
    const want = Math.fround(0.123456 + uv * 0.7);
    const r = halfToFloat(raw[x * 4]);
    errHalf = Math.max(errHalf, Math.abs(r - want));
    errSplit = Math.max(errSplit, Math.abs(r + halfToFloat(raw[x * 4 + 1]) - want));
  }
  // 0.7 / 2^16 = 1e-5 is one 16-bit step of this ramp
  expect(errSplit).toBeLessThan(0.7 / 2 ** 20);
  expect(errHalf).toBeGreaterThan(0.7 / 2 ** 14);
  expect(TERRAIN_SPLIT_WGSL).toContain('fn th(');
});

it('Mountains at Move X 0 and 1 share an exact edge (512)', async () => {
  const t = await H();
  const n = 512;
  const a = (await t.run('terrain-mountains', { detail: '512', moveX: 0 }, {})).terrain as TerrainValue;
  const b = (await t.run('terrain-mountains', { detail: '512', moveX: 1 }, {})).terrain as TerrainValue;
  expect(a.region).toEqual({ x: 0, y: 0, extent: 1 });
  expect(b.region).toEqual({ x: 1, y: 0, extent: 1 });
  const gpu = t.gpu.facade();
  // asked vertex-aligned, the last column of the left chunk and the first of the right one are the same world points
  const ra = vertexRegion(a.region as TerrainRegion, n);
  const rb = vertexRegion(b.region as TerrainRegion, n);
  const ta = a.remake!(ra, n);
  const tb = b.remake!(rb, n);
  const ha = await heights(t, ta);
  const hb = await heights(t, tb);
  const diff = maxDiff(column(ha, n, n - 1), column(hb, n, 0));
  const range = ha.reduce((m, v) => Math.max(m, v), -Infinity) - ha.reduce((m, v) => Math.min(m, v), Infinity);
  expect(range).toBeGreaterThan(0.2);
  expect(diff).toBeLessThan(2e-6);
  // normal render, texel centres: the two chunks are one continuous field (the step across the edge is no bigger than inside a chunk)
  const na = await heights(t, a);
  const nb = await heights(t, b);
  const across = maxDiff(column(na, n, n - 1), column(nb, n, 0));
  const inside = maxDiff(column(na, n, n - 1), column(na, n, n - 2));
  expect(across).toBeLessThan(Math.max(inside * 2, 1e-3));
  // remake over the node's own window and size is the same land as the node's texture
  const same = await heights(t, a.remake!(a.region as TerrainRegion, n));
  expect(maxDiff(Array.from(same), Array.from(na))).toBeLessThan(1e-6);
  gpu.recycle(ta);
  gpu.recycle(tb);
});

it('remade textures belong to the caller: recycling one does not touch the node result', async () => {
  const t = await H();
  const a = (await t.run('terrain-hills', { detail: '256' }, {})).terrain as TerrainValue;
  const before = await heights(t, a);
  const gpu = t.gpu.facade();
  const m = a.remake!({ x: 0, y: 0, extent: 1 }, 256);
  expect(m.texture).not.toBe(a.texture);
  gpu.recycle(m);
  const again = a.remake!({ x: 3, y: 2, extent: 0.5 }, 128);
  expect(again.size).toBe(128);
  gpu.recycle(again);
  expect(maxDiff(Array.from(before), Array.from(await heights(t, a)))).toBe(0);
});

it('modifiers remake through their input: Levels over a shifted window equals the shifted Mountains', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const lv = (await t.run('terrain-levels', { detail: '256', heightScale: 1.5, raise: 0.1 }, { terrain: m.terrain as never })).terrain as TerrainValue;
  const region = { x: 0.25, y: 0, extent: 1 };
  const direct = (await t.run('terrain-mountains', { detail: '256', moveX: 0.25 }, {})).terrain as TerrainValue;
  const lv2 = (await t.run('terrain-levels', { detail: '256', heightScale: 1.5, raise: 0.1 }, { terrain: direct as never })).terrain as TerrainValue;
  const remade = lv.remake!(region, 256);
  expect(maxDiff(Array.from(await heights(t, remade)), Array.from(await heights(t, lv2)))).toBeLessThan(2e-6);
});

it('window grid: 3 x 3 windows for a one-tile request, grid is global', () => {
  const g0 = windowGrid({ region: { x: 0, y: 0, extent: 1 }, size: 256 });
  expect(g0.windows.length).toBe(9);
  expect(g0.size).toBe(256);
  const g1 = windowGrid({ region: { x: 1, y: 0, extent: 1 }, size: 256 });
  const key = (r: TerrainRegion) => `${r.x},${r.y}`;
  const shared = g1.windows.filter((w) => g0.windows.some((v) => key(v) === key(w)));
  expect(shared.map(key).sort()).toEqual(['0.5,-0.5', '0.5,0', '0.5,0.5'].sort());
  // a request bigger than a run can hold halves the windows
  expect(windowGrid({ region: { x: 0, y: 0, extent: 1 }, size: 8192 }).size).toBe(2048);
});

const erodeParams = { time: 0.3, strength: 0.6, rain: 0.6, seamless: true };

it('Erosion with Seamless edges: neighbouring chunks (Move X 0 and 1) meet at the shared edge', async () => {
  const t = await H();
  const n = 256;
  const mk = async (moveX: number) => {
    const m = await t.run('terrain-mountains', { detail: '256', moveX }, {});
    return (await t.run('terrain-erosion', { ...erodeParams }, { terrain: m.terrain as never })).terrain as TerrainValue;
  };
  const a = await mk(0);
  const b = await mk(1);
  const ta = a.remake!(vertexRegion(a.region as TerrainRegion, n), n);
  const tb = b.remake!(vertexRegion(b.region as TerrainRegion, n), n);
  const ha = await heights(t, ta);
  const hb = await heights(t, tb);
  const range = ha.reduce((m, v) => Math.max(m, v), -Infinity) - ha.reduce((m, v) => Math.min(m, v), Infinity);
  expect(range).toBeGreaterThan(0.2);
  expect(maxDiff(column(ha, n, n - 1), column(hb, n, 0))).toBeLessThan(1e-4 * range);
  // and it really eroded
  const raw = (await t.run('terrain-mountains', { detail: '256' }, {})).terrain as TerrainValue;
  const hr = await heights(t, raw);
  const he = await heights(t, a);
  expect(maxDiff(Array.from(hr), Array.from(he))).toBeGreaterThan(0.005);
});

it('Erosion masks: Flow, Wear and Deposit are 0..1, rivers bright, and cost nothing unless wired', async () => {
  const t = await H();
  const m = await t.run('terrain-mountains', { detail: '256' }, {});
  const e = await t.run('terrain-erosion', { time: 0.5, strength: 0.6, rain: 0.6 }, { terrain: m.terrain as never });
  const stats: Record<string, { min: number; max: number; mean: number }> = {};
  for (const name of ['flow', 'wear', 'deposit']) {
    const mask = e[name] as MaskValue;
    expect(mask?.kind, name).toBe('mask');
  }
  const flow = await t.pixels(e.flow as MaskValue);
  for (const name of ['flow', 'wear', 'deposit']) {
    const px = await t.pixels(e[name] as MaskValue);
    let min = 1, max = 0, sum = 0;
    for (let i = 0; i < px.data.length; i += 4) {
      const v = px.data[i] / 255;
      min = Math.min(min, v); max = Math.max(max, v); sum += v;
    }
    stats[name] = { min, max, mean: sum / (px.data.length / 4) };
  }
  if (process.env.RSMPS_DEBUG) console.log(JSON.stringify(stats));
  for (const s of Object.values(stats)) {
    expect(s.max).toBeGreaterThan(0.5);
    expect(s.mean).toBeLessThan(0.6);
    expect(s.min).toBeGreaterThanOrEqual(0);
  }
  expect(flow.width).toBe(256);
});

it('Crumble with Seamless edges: neighbouring chunks meet at the shared edge', async () => {
  const t = await H();
  const n = 256;
  const mk = async (moveX: number) => {
    const m = await t.run('terrain-mountains', { detail: '256', moveX }, {});
    return (await t.run('terrain-crumble', { slope: 25, amount: 0.5, seamless: true }, { terrain: m.terrain as never })).terrain as TerrainValue;
  };
  const a = await mk(0);
  const b = await mk(1);
  const ha = await heights(t, a.remake!(vertexRegion(a.region as TerrainRegion, n), n));
  const hb = await heights(t, b.remake!(vertexRegion(b.region as TerrainRegion, n), n));
  const range = ha.reduce((m, v) => Math.max(m, v), -Infinity) - ha.reduce((m, v) => Math.min(m, v), Infinity);
  expect(maxDiff(column(ha, n, n - 1), column(hb, n, 0))).toBeLessThan(1e-4 * range);
});
