import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import type { TerrainValue } from '../../types';
import { DEFAULT_SETTINGS } from '../../lib/terrain-export';
import { runTerrainExport } from '../../lib/terrain-export-run';
import { decodePng16 } from '../../lib/terrain-export-testutil';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

it('a 2 x 2 tiled 16-bit export of Mountains: tiles share edge rows and the PNGs are 16-bit', async () => {
  const t = await H();
  const terrain = (await t.run('terrain-mountains', { detail: '256' }, {})).terrain as TerrainValue;
  const px = 129;
  const res = await runTerrainExport(t.gpu.facade(), { terrain }, { ...DEFAULT_SETTINGS, tiles: 2, heightFile: 'png16' }, { px });
  const png = (n: string) => decodePng16(res.files.find((f) => f.name === n)!.data as Uint8Array);
  const a = png('terrain_x0_y0.png');
  const b = png('terrain_x1_y0.png');
  const c = png('terrain_x0_y1.png');
  const d = png('terrain_x1_y1.png');
  for (const x of [a, b, c, d]) expect([x.width, x.height, x.depth, x.type]).toEqual([px, px, 16, 0]);
  const col = (p: typeof a, x: number) => Array.from({ length: px }, (_, y) => p.values[y * px + x]);
  const row = (p: typeof a, y: number) => Array.from(p.values.subarray(y * px, (y + 1) * px));
  expect(col(a, px - 1)).toEqual(col(b, 0));
  expect(col(c, px - 1)).toEqual(col(d, 0));
  expect(row(a, px - 1)).toEqual(row(c, 0));
  expect(row(b, px - 1)).toEqual(row(d, 0));
  // one range for all tiles: it is used from black to white, and the land is not flat
  const all = [a, b, c, d].flatMap((p) => Array.from(p.values));
  expect(Math.min(...all)).toBe(0);
  expect(Math.max(...all)).toBe(65535);
  expect(res.max).toBeGreaterThan(res.min);
  const readme = new TextDecoder().decode(res.files.find((f) => f.name === 'readme.txt')!.data as Uint8Array);
  expect(readme).toContain('2 x 2 tiles');
});

it('one tile with a model, colours and a splat map', async () => {
  const t = await H();
  const terrain = (await t.run('terrain-hills', { detail: '256' }, {})).terrain as TerrainValue;
  const pic = { width: 4, height: 4, data: new Uint8Array(64).fill(200) };
  const res = await runTerrainExport(t.gpu.facade(), { terrain, colors: pic, splat: pic }, { ...DEFAULT_SETTINGS, heightFile: 'exr', model: 'glb', modelDetail: 'low' }, { px: 65 });
  expect(res.files.map((f) => f.name).sort()).toEqual(['readme.txt', 'terrain.exr', 'terrain.glb', 'terrain_colors.png', 'terrain_splat.png']);
});

it('Splat Map layers add up to 1 and use the masks', async () => {
  const t = await H();
  const terrain = (await t.run('terrain-mountains', { detail: '256' }, {})).terrain as TerrainValue;
  const out = await t.run('terrain-splat', {}, { terrain } as never);
  const img = out.splat as { texture: GPUTexture; width: number; height: number };
  const px = await t.gpu.readRaw(img);
  let worst = 0;
  const sums = new Set<number>();
  for (let i = 0; i < px.length; i += 4) {
    worst = Math.max(worst, Math.abs(px[i] + px[i + 1] + px[i + 2] + px[i + 3] - 255));
    sums.add(px[i + 1] > 0 ? 1 : 0);
  }
  expect(worst).toBeLessThanOrEqual(3); // 8-bit rounding of four numbers
  expect(sums.size).toBe(2); // there is rock and there is not
});
