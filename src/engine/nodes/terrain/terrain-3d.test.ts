import { expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness, type Harness } from '../../testing';
import { writePng } from '../../lib/gen-3d-testutil';
import type { ImageValue, TerrainValue, WaterValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 96, height: 96 };

/** A terrain texture (rgba16float, r = height 0..1) made by a test pass: row 0 is the far edge. */
async function makeTerrain(kind: 'cone' | 'ridge' | 'flat', size = 256): Promise<TerrainValue> {
  const t = await H();
  const body: Record<string, string> = {
    cone: `let d = length(uv - vec2f(0.5)); let n = vnoise(uv * 14.0);
  h = pow(max(0.0, 1.0 - d / 0.44), 1.3) * (0.85 + 0.3 * n);`,
    ridge: `let dx = uv.x - (0.5 + 0.14 * sin(uv.y * 6.0)); let n = vnoise(uv * 10.0); let n2 = vnoise(uv * 4.0);
  h = exp(-dx * dx / 0.018) * (0.75 + 0.3 * n) + 0.22 * n2 - 0.04;`,
    flat: 'h = 0.5;',
  };
  const img: ImageValue = t.gpu.pass({
    label: 'test terrain',
    size: { width: size, height: size, unit: 1 },
    format: 'rgba16float',
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var h = 0.0;
  ${body[kind]}
  return vec4f(h, 0.0, 0.0, 0.0);
}`,
  });
  t.gpu.retain(img.texture);
  return { kind: 'terrain', texture: img.texture, size };
}
const at = (px: { data: Uint8ClampedArray; width: number }, x: number, y: number) => Array.from(px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 4));
async function draw(v: TerrainValue, params: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, opts: { width?: number; height?: number; seconds?: number } = {}) {
  const t = await H();
  const out = await t.run('terrain-3d', params, { terrain: v, ...extra } as never, { project: { width: opts.width ?? proj.width, height: opts.height ?? proj.height }, seconds: opts.seconds ?? 0 });
  return { out, px: await t.pixels(out.image as never) };
}
const water = (level = -1): WaterValue => ({ kind: 'water', level, waves: { height: 0.05, size: 5, choppy: 0.1, windDeg: 20, speed: 1 }, phase: 0.3, depth: 2, endless: true, half: 6, center: [0, 0], deep: [0.03, 0.15, 0.2], shallow: [0.16, 0.4, 0.38], clarity: 0.5, foam: 0.3, foamColor: [0.93, 0.96, 0.98] });
const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

it('a cone renders as land under a sky: peak whiter than the grass in the valley (Natural)', async () => {
  const cone = await makeTerrain('cone');
  const { px } = await draw(cone, { look: 'natural', shadows: false, haze: 0 }, {}, { width: 160, height: 160 });
  const sky = at(px, 80, 4);
  expect(sky[3]).toBe(255);
  expect(sky[2]).toBeGreaterThan(sky[0]); // bluish
  // find the brightest pixel in the picture (the snowy peak) and a green low-ground pixel
  let best = -1;
  let bx = 0;
  let by = 0;
  for (let y = 20; y < 160; y++) for (let x = 0; x < 160; x++) {
    const c = at(px, x, y);
    if (c[0] > 200 && c[1] > 200 && c[2] > 200 && lum(c) > best) { best = lum(c); bx = x; by = y; }
  }
  expect(best, 'a snow-white spot exists').toBeGreaterThan(0);
  void bx;
  void by;
  // grass: a pixel where green clearly beats red and blue
  let grass = false;
  for (let y = 40; y < 160 && !grass; y++) for (let x = 0; x < 160; x++) {
    const c = at(px, x, y);
    if (c[1] > c[0] * 1.25 && c[1] > c[2] * 1.5 && c[1] > 40) { grass = true; break; }
  }
  expect(grass).toBe(true);
});

it('Sky behind off: transparent around the land', async () => {
  const cone = await makeTerrain('cone');
  const { px } = await draw(cone, { skyBehind: false });
  expect(at(px, 48, 2)[3]).toBe(0);
  let solid = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] === 255) solid++;
  expect(solid).toBeGreaterThan(500);
});

it('the depth output: nearer for the front of the land than the far side, a = 0 on the sky', async () => {
  const t = await H();
  const cone = await makeTerrain('cone');
  const { out } = await draw(cone);
  expect(out.depth).toBeTruthy();
  const half = await t.gpu.readFloat(out.depth as ImageValue);
  const f = (h: number) => {
    const e = (h >> 10) & 31;
    const m = h & 1023;
    return (h & 0x8000 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15));
  };
  const w = (out.depth as ImageValue).width;
  const a = (x: number, y: number) => f(half[(y * w + x) * 4 + 3]);
  expect(a(48, 1)).toBe(0);
  let near = 1e9;
  let far = 0;
  for (let i = 0; i < half.length; i += 4) if (f(half[i + 3]) > 0) { near = Math.min(near, f(half[i])); far = Math.max(far, f(half[i])); }
  expect(near).toBeGreaterThan(3);
  expect(far).toBeGreaterThan(near + 1);
});

it('is deterministic: the same picture twice', async () => {
  const t = await H();
  const cone = await makeTerrain('cone');
  const a = await draw(cone);
  const b = await draw(cone);
  expect(await t.diff(a.out.image as never, b.out.image as never)).toBe(0);
});

// Builds the terrain and two renders with their shaders; on a software GPU that shares the machine with other test files it can pass the 30 s default.
it('a wired Water Surface tints low ground', { timeout: 120_000 }, async () => {
  const t = await H();
  const ridge = await makeTerrain('ridge');
  const dry = await draw(ridge, { shadows: false });
  const wet = await draw(ridge, { shadows: false }, { water: water() });
  expect(await t.diff(dry.out.image as never, wet.out.image as never)).toBeGreaterThan(2);
  let changed = 0;
  for (let i = 0; i < dry.px.data.length; i += 4) if (Math.abs(wet.px.data[i] - dry.px.data[i]) + Math.abs(wet.px.data[i + 1] - dry.px.data[i + 1]) + Math.abs(wet.px.data[i + 2] - dry.px.data[i + 2]) > 60) changed++;
  expect(changed).toBeGreaterThan(300);
});

it('a wired Material changes the result', async () => {
  const t = await H();
  const cone = await makeTerrain('cone');
  const plain = await draw(cone);
  const withMat = await draw(cone, {}, { material: { node: 'material', params: { model: 'lambert', baseColor: [0.9, 0.1, 0.1, 1] } } });
  expect(await t.diff(plain.out.image as never, withMat.out.image as never)).toBeGreaterThan(3);
});

it('Colors from above paints the land', async () => {
  const t = await H();
  const cone = await makeTerrain('cone');
  const red = t.solid(32, 32, [230, 20, 20, 255]);
  const { px } = await draw(cone, { shadows: false, haze: 0 }, { colors: red });
  let redPx = 0;
  for (let i = 0; i < px.data.length; i += 4) if (px.data[i] > 100 && px.data[i + 1] < 70 && px.data[i + 2] < 70) redPx++;
  expect(redPx).toBeGreaterThan(300);
});

it('every look and quality renders', async () => {
  const cone = await makeTerrain('cone', 128);
  for (const look of ['natural', 'desert', 'snowy', 'volcanic', 'clay']) {
    const { px } = await draw(cone, { look });
    expect(at(px, 48, 90)[3], look).toBe(255);
  }
  for (const quality of ['draft', 'normal', 'high']) {
    const { px } = await draw(cone, { quality });
    expect(at(px, 48, 48)[3], quality).toBe(255);
  }
});

it('a wired Camera replaces the built-in view; Spin loops exactly', async () => {
  const t = await H();
  const cone = await makeTerrain('cone', 128);
  const a = await draw(cone);
  const b = await draw(cone, {}, { camera: { node: 'camera', params: { elevation: 70, distance: 9 } } });
  expect(await t.diff(a.out.image as never, b.out.image as never)).toBeGreaterThan(3);
  const r = await t.loopCheck('terrain-3d', { spin: 1, quality: 'draft' }, { terrain: cone as never }, { exact: true, size: 48 });
  expect(r.seam).toBeLessThan(LOOP_SEAM_OK);
  expect(r.motion).toBeGreaterThan(0.2);
  expect(r.exactDiff).toBe(0);
  const still = await t.loopCheck('terrain-3d', { spin: 0, quality: 'draft' }, { terrain: cone as never }, { size: 48 });
  expect(still.motion).toBe(0);
});

it('writes pictures to look at (phone and desktop)', async () => {
  const t = await H();
  const cone = await makeTerrain('cone', 512);
  const ridge = await makeTerrain('ridge', 512);
  const shots: [string, TerrainValue, Record<string, unknown>, Record<string, unknown>][] = [
    ['natural-cone', cone, {}, {}],
    ['natural-ridge-water', ridge, {}, { water: water() }],
    ['desert', ridge, { look: 'desert' }, {}],
    ['clay', cone, { look: 'clay' }, {}],
    ['snowy', cone, { look: 'snowy' }, {}],
    ['volcanic', ridge, { look: 'volcanic' }, {}],
  ];
  for (const [name, terr, params, extra] of shots) {
    for (const [tag, w, h] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
      if (tag === 'desktop' && !['natural-cone', 'natural-ridge-water'].includes(name)) continue;
      const t0 = performance.now();
      const { px } = await draw(terr, params, extra, { width: w, height: h });
      writePng(`b-${name}-${tag}`, px, true);
      if (name === 'natural-cone') console.log(`terrain-3d ${tag} ${w}x${h} normal: ${Math.round(performance.now() - t0)} ms`);
    }
  }
  void t;
}, 600_000);
