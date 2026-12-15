import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import type { ImageValue, MaskValue, TerrainValue } from '../../types';
import { LAND_LOOKS, landUniforms, layerColor, DEFAULT_LAND_COLORS } from '../../lib/terrain-land-colors';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const N = 128;

/** A cone terrain (peak in the middle, steep sides), or a flat ramp rising left to right. */
async function terrain(kind: 'cone' | 'ramp' | 'flat' | 'cliff'): Promise<TerrainValue> {
  const t = await H();
  const body = {
    cone: 'h = pow(max(0.0, 1.0 - length(uv - vec2f(0.5)) / 0.5), 1.0);',
    ramp: 'h = uv.x;',
    flat: 'h = 0.3;',
    // flat low plateau, a very steep wall in the middle, flat high plateau
    cliff: 'h = 0.35 + 0.0 + 0.3 * smoothstep(0.48, 0.52, uv.x);',
  }[kind];
  const img: ImageValue = t.gpu.pass({ label: 'tt', size: { width: N, height: N, unit: 1 }, format: 'rgba16float', wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { var h = 0.0; ${body} return vec4f(h, 0.0, 0.0, 0.0); }` });
  t.gpu.retain(img.texture);
  return { kind: 'terrain', texture: img.texture, size: N };
}
async function paint(v: TerrainValue, params: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const t = await H();
  const out = await t.run('land-colors', params, { terrain: v, ...extra } as never);
  return { out, px: await t.pixels(out.image as never) };
}
const at = (px: { data: Uint8ClampedArray; width: number }, x: number, y: number) => Array.from(px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 3));
const near = (c: number[], rgb: readonly number[], tol = 22) => c.every((v, i) => Math.abs(v - rgb[i] * 255) <= tol);

it('is deterministic and as big as the terrain', async () => {
  const v = await terrain('cone');
  const a = await paint(v);
  const b = await paint(v);
  expect(a.px.width).toBe(N);
  expect(Array.from(a.px.data)).toEqual(Array.from(b.px.data));
});

it('snow only above the snow line, sand only at the bottom', async () => {
  const v = await terrain('ramp');
  const { px } = await paint(v, { look: 'alpine', edge: 0 });
  const snow = LAND_LOOKS.alpine.colors.snow;
  const sand = LAND_LOOKS.alpine.colors.sand;
  for (let x = 0; x < N; x++) {
    const h = (x + 0.5) / N;
    const c = at(px, x, N / 2);
    if (h < LAND_LOOKS.alpine.snowLine - 0.06) expect(near(c, snow, 30), `no snow at h=${h.toFixed(2)}`).toBe(false);
    if (h > LAND_LOOKS.alpine.snowLine + 0.06) expect(near(c, snow), `snow at h=${h.toFixed(2)}`).toBe(true);
    if (h < LAND_LOOKS.alpine.sandTop - 0.06) expect(near(c, sand), `sand at h=${h.toFixed(2)}`).toBe(true);
    if (h > LAND_LOOKS.alpine.sandTop + 0.06) expect(near(c, sand, 12), `no sand at h=${h.toFixed(2)}`).toBe(false);
  }
  // raising the snow line removes the snow
  const hi = await paint(v, { look: 'alpine', edge: 0, snowShift: 0.5 });
  expect(near(at(hi.px, N - 2, N / 2), snow)).toBe(false);
});

it('rock where the slope is steep, grass where it is flat', async () => {
  const v = await terrain('cliff');
  const { px } = await paint(v, { look: 'hills', edge: 0, forest: 0 });
  const rock = LAND_LOOKS.hills.colors.rock;
  const grass = LAND_LOOKS.hills.colors.grass;
  // the wall is slope ~ 0.3 * (N / 4) * 0.25 -> steep; the plateaus are flat
  expect(near(at(px, N / 2, 40), rock)).toBe(true);
  expect(near(at(px, 10, 40), grass)).toBe(true);
  expect(near(at(px, N - 10, 40), grass)).toBe(true);
  // no rock at all when Rock on slopes is 0
  const none = await paint(v, { look: 'hills', edge: 0, forest: 0, rock: 0 });
  expect(near(at(none.px, N / 2, 40), rock, 12)).toBe(false);
});

it('the River mask paints water', async () => {
  const t = await H();
  const v = await terrain('flat');
  const m: MaskValue = t.gpu.passMask({ label: 'river', size: { width: N, height: N, unit: 1 }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let m = select(0.0, 1.0, uv.x > 0.5); return vec4f(vec3f(m), 1.0); }' });
  t.gpu.retain(m.texture);
  const { px } = await paint(v, { look: 'alpine', edge: 0 }, { river: m });
  expect(near(at(px, N - 8, 20), LAND_LOOKS.alpine.colors.water)).toBe(true);
  expect(near(at(px, 8, 20), LAND_LOOKS.alpine.colors.water, 40)).toBe(false);
});

it('a wired picture tiles over the land and Bands quantise', async () => {
  const t = await H();
  const v = await terrain('flat');
  // a picture: left half red, right half blue
  const pic = t.fromFn(32, 32, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const run = await t.run('land-colors', { look: 'hills', edge: 0, tile: 0.25, forest: 0, sand: 0 }, { terrain: v, grassColor: pic } as never);
  const px = await t.pixels(run.image as never);
  // 4 tiles across: tile width 32 px; red in the left half of each tile, blue in the right half
  const isRed = (c: number[]) => c[0] > 200 && c[2] < 60;
  const isBlue = (c: number[]) => c[2] > 200 && c[0] < 60;
  for (const tile of [0, 1, 2, 3]) {
    expect(isRed(at(px, tile * 32 + 6, 90))).toBe(true);
    expect(isBlue(at(px, tile * 32 + 26, 90))).toBe(true);
  }
  const banded = await paint(v, { look: 'alpine', edge: 0, bands: 3 });
  for (const ch of at(banded.px, 40, 40)) expect([0, 128, 255].some((q) => Math.abs(q - ch) <= 1)).toBe(true);
});

it('Shade darkens the side facing away from the sun', async () => {
  const v = await terrain('cone');
  const flat = await paint(v, { look: 'hills', edge: 0 });
  const shaded = await paint(v, { look: 'hills', edge: 0, shade: true });
  const sum = (c: number[]) => c[0] + c[1] + c[2];
  // sun is upper left: the lower right slope is darker than the upper left slope
  expect(sum(at(shaded.px, 90, 90)) / sum(at(flat.px, 90, 90))).toBeLessThan(sum(at(shaded.px, 38, 38)) / sum(at(flat.px, 38, 38)));
});

it('own colours replace the Look, an unchanged colour follows the Look', () => {
  const s = { look: 'desert', colors: { grass: [1, 0, 0, 1], sand: DEFAULT_LAND_COLORS.sand } } as never;
  expect(Array.from(layerColor(s, 'grass'))).toEqual([1, 0, 0]);
  expect(Array.from(layerColor(s, 'sand'))).toEqual(Array.from(LAND_LOOKS.desert.colors.sand));
  expect(landUniforms({ look: 'alpine', snowShift: 0.1, rock: 0, sand: 1, edge: 0, forest: 1, snowSlope: 40, seed: 1, tile: 0.5, shade: false, bands: 0, colors: {} }).rockFrom).toBe(999);
});

// Pictures to look at: RSMPS_PREVIEW_DIR=... npx vitest run <this file> -t pictures
it('pictures: Mountains -> Terrain Colors -> Terrain 3D', async () => {
  if (!process.env.RSMPS_PREVIEW_DIR) return;
  const { writePng } = await import('../../lib/gen-3d-testutil');
  const t = await H();
  const mtn = (await t.run('terrain-mountains', { detail: '512' }, {})).terrain as TerrainValue;
  for (const look of ['alpine', 'desert', 'hills', 'autumn', 'snowy', 'volcanic']) {
    const lc = await t.run('land-colors', { look }, { terrain: mtn } as never);
    if (look === 'alpine' || look === 'desert') {
      writePng(`land-${look}-3d`, await t.pixels((await t.run('terrain-3d', { look: 'natural' }, { terrain: mtn, colors: lc.image } as never, { project: { width: 960, height: 600 } })).image as never), false);
    }
    writePng(`land-${look}-top`, await t.pixels(lc.image as never), false);
  }
  const shaded = await t.run('land-colors', { look: 'alpine', shade: true }, { terrain: mtn } as never);
  writePng('land-alpine-map-shaded', await t.pixels(shaded.image as never), false);
  const px = await t.run('land-colors', { look: 'hills', shade: true, bands: 5 }, { terrain: mtn } as never);
  writePng('land-hills-pixel-map', await t.pixels(px.image as never), false);
}, 120000);
