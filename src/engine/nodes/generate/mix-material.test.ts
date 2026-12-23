/**
 * Mix Material: 0 is A and 1 is B, a mask puts B at the right places in both renderers, mixes nest, two texture scales still wrap,
 * and the older material kinds keep their look when they are turned into Physical ones.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { MAX_LAYERS, mixLayered, mixMaterials, toPhysical } from '../../lib/mat-mix';
import { MASK_DEFAULTS } from '../../lib/surface-mask';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { rtPipeline } from '../../lib/raytrace/rt-trace';
import type { Edge, GraphDoc, ImageValue, MaterialValue, NodeInstance, SurfaceMaskValue } from '../../types';

const T = { timeout: 600_000 };
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const SIZE = 128;

async function render(g: GraphDoc, target = 's', port = 'image'): Promise<unknown> {
  const h = await H();
  for (let i = 0; ; i++) {
    const r = await h.engine.evaluate({ graph: g, node: target, port, quality: 'final' });
    if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
    if (!r.provisional?.size || i > 60) return r.value;
    await rtPipeline(h.gpu.facade());
  }
}

interface Mat { params?: Record<string, unknown>; pictures?: Record<string, ImageValue> }
interface Shot {
  /** A node `m` of the material graph to wire into the object. */
  mats: Record<string, Mat>;
  mixes?: Record<string, { a: string; b: string; params?: Record<string, unknown>; mask?: ImageValue }>;
  use: string;
  obj?: Record<string, unknown>;
  scene?: Record<string, unknown>;
  cam?: Record<string, unknown>;
  rt?: boolean;
  sky?: boolean;
}
async function graph({ mats, mixes = {}, use, obj = {}, scene = {}, cam = {}, rt = false, sky = false }: Shot): Promise<GraphDoc> {
  const h = await H();
  const nodes: NodeInstance[] = [
    node('o', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, ...obj }),
    node('c', 'camera', { projection: 'orthographic', orthoSize: 4, azimuth: 0, elevation: 0, ...cam }),
    node('s', 'scene-3d', { shadowSoftness: 0, ambient: 0, sun: 1, lightAzimuth: 30, lightElevation: 30, ...(rt ? { raytraced: true, rtViewSamples: 256, rtRenderSamples: 256 } : {}), ...scene }),
  ];
  let n = 0;
  const edges: Edge[] = [wire(n++, use, 'material', 'o', 'material'), wire(n++, 'o', 'model', 's', 'models'), wire(n++, 'c', 'camera', 's', 'camera')];
  const picture = (image: ImageValue, to: string, port: string) => {
    const id = `p${n}`;
    nodes.push(node(id, h.source(image)));
    edges.push(wire(n++, id, 'out', to, port));
  };
  for (const [id, m] of Object.entries(mats)) {
    nodes.push(node(id, 'material', m.params ?? {}));
    for (const [port, image] of Object.entries(m.pictures ?? {})) picture(image, id, port);
  }
  for (const [id, m] of Object.entries(mixes)) {
    nodes.push(node(id, 'mix-material', m.params ?? {}));
    edges.push(wire(n++, m.a, 'material', id, 'a'), wire(n++, m.b, 'material', id, 'b'));
    if (m.mask) picture(m.mask, id, 'mask');
  }
  if (sky) {
    nodes.push(node('k', 'sky'));
    edges.push(wire(n++, 'k', 'sky', 's', 'sky'));
  }
  return { ...base, project: { ...base.project, width: SIZE, height: SIZE, loop: false }, nodes, edges };
}
async function shot(s: Shot): Promise<Uint8ClampedArray> {
  const h = await H();
  rtResetForTests();
  return new Uint8ClampedArray((await h.pixels((await render(await graph(s))) as ImageValue)).data);
}
/** Mean difference (of 255) over the pixels the object covers in either. */
function diff(a: Uint8ClampedArray, b: Uint8ClampedArray, keep: (x: number, y: number) => boolean = () => true): number {
  let sum = 0, n = 0;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4;
    if (!keep(x, y) || (a[i + 3] < 250 && b[i + 3] < 250)) continue;
    for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] - b[i + c]);
    n += 3;
  }
  return sum / Math.max(n, 1);
}

it('Mix 0 is A and 1 is B, by the slider and by a black or white mask', T, async () => {
  const h = await H();
  const stripes = h.fromFn(64, 64, (x) => (x % 32 < 16 ? [255, 255, 255, 255] : [40, 40, 40, 255]));
  const bumps = h.fromFn(64, 64, (x, y) => { const v = 128 + 100 * Math.sin((x / 64) * Math.PI * 4) * Math.sin((y / 64) * Math.PI * 4); return [v, v, v, 255]; });
  const mats: Record<string, Mat> = {
    ma: { params: { model: 'physical', baseColor: [0.8, 0.3, 0.2, 1], roughness: 0.6, mapScale: 1 }, pictures: { colorMap: stripes, heightMap: bumps } },
    mb: { params: { model: 'physical', baseColor: [0.6, 0.65, 0.7, 1], roughness: 0.25, metallic: 1, mapScale: 1 } },
  };
  for (const rt of [false, true]) {
    const a = await shot({ mats, use: 'ma', rt });
    const b = await shot({ mats, use: 'mb', rt });
    expect(diff(a, b)).toBeGreaterThan(8);
    for (const [want, v] of [[a, 0], [b, 1]] as const) {
      const slider = await shot({ mats, mixes: { x: { a: 'ma', b: 'mb', params: { mask: v } } }, use: 'x', rt });
      const g = v ? 255 : 0;
      const mask = await shot({ mats, mixes: { x: { a: 'ma', b: 'mb', mask: h.solid(64, 64, [g, g, g, 255]) } }, use: 'x', rt });
      console.log(`mix ${v} rt=${rt}: slider ${diff(want, slider).toFixed(3)}, mask ${diff(want, mask).toFixed(3)} of 255`);
      expect(diff(want, slider)).toBeLessThanOrEqual(1);
      expect(diff(want, mask)).toBeLessThanOrEqual(1);
    }
  }
});

it('the baked halves of a black and white mask are A and B themselves (normal view)', T, async () => {
  const h = await H();
  const stripes = h.fromFn(64, 64, (x) => (x % 32 < 16 ? [255, 255, 255, 255] : [40, 40, 40, 255]));
  const bumps = h.fromFn(64, 64, (x, y) => { const v = 128 + 100 * Math.sin((x / 64) * Math.PI * 4) * Math.sin((y / 64) * Math.PI * 4); return [v, v, v, 255]; });
  const mats: Record<string, Mat> = {
    ma: { params: { model: 'physical', baseColor: [0.8, 0.3, 0.2, 1], roughness: 0.6, mapScale: 0.5 }, pictures: { colorMap: stripes, heightMap: bumps } },
    mb: { params: { model: 'physical', baseColor: [0.6, 0.65, 0.7, 1], roughness: 0.25, metallic: 1, mapScale: 0.5 } },
  };
  const half = h.fromFn(64, 64, (x) => (x >= 32 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const a = await shot({ mats, use: 'ma' });
  const b = await shot({ mats, use: 'mb' });
  const d = await shot({ mats, mixes: { x: { a: 'ma', b: 'mb', mask: half } }, use: 'x' });
  const left = diff(a, d, (x) => x >= 50 && x < 62), right = diff(b, d, (x) => x >= 66 && x < 78);
  console.log(`baked halves: left against A ${left.toFixed(3)}, right against B ${right.toFixed(3)} of 255`);
  expect(left).toBeLessThanOrEqual(1);
  expect(right).toBeLessThanOrEqual(1);
});

it('a mask places B at the right pixels in both renderers, also nested', T, async () => {
  const h = await H();
  const flat = (c: number[]) => ({ params: { model: 'physical', baseColor: [...c, 1], roughness: 1, specularLevel: 0, mapScale: 0.5 } });
  const mats = { red: flat([0.9, 0.05, 0.05]), green: flat([0.05, 0.9, 0.05]), blue: flat([0.05, 0.05, 0.9]) };
  // one tile is 2 units = the cube's face: left half black (A), right half white (B)
  const half = h.fromFn(64, 64, (x) => (x >= 32 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const low = h.fromFn(64, 64, (_x, y) => (y >= 32 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const rt of [false, true]) {
    const d = await shot({ mats, mixes: { x: { a: 'red', b: 'green', mask: half }, y: { a: 'x', b: 'blue', mask: low } }, use: 'y', rt });
    const who = (x: number, y: number) => { const i = (y * SIZE + x) * 4; return ['red', 'green', 'blue'][[d[i], d[i + 1], d[i + 2]].indexOf(Math.max(d[i], d[i + 1], d[i + 2]))]; };
    // the face covers pixels 48..80
    expect([who(55, 55), who(73, 55), who(55, 73), who(73, 73)], `rt=${rt}`).toEqual(['red', 'green', 'blue', 'blue']);
    let right = 0, all = 0;
    for (let y = 50; y < 62; y++) for (let x = 50; x < 78; x++) { if (Math.abs(x - 64) < 2) continue; all++; if (who(x, y) === (x < 64 ? 'red' : 'green')) right++; }
    console.log(`mask rt=${rt}: ${((right / all) * 100).toFixed(1)}% of the pixels as the mask says`);
    expect(right / all).toBeGreaterThan(0.98);
  }
});

it('Blend by height lets the higher surface through at the edge', T, async () => {
  const h = await H();
  // A has tall ridges across the middle columns, B is flat and low
  const ridges = h.fromFn(64, 64, (x) => (x % 16 < 8 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const mats = {
    red: { params: { model: 'physical', baseColor: [0.9, 0.05, 0.05, 1], roughness: 1, specularLevel: 0, bumpHeight: 0 }, pictures: { heightMap: ridges } },
    green: { params: { model: 'physical', baseColor: [0.05, 0.9, 0.05, 1], roughness: 1, specularLevel: 0, bumpHeight: 0 }, pictures: { heightMap: h.solid(64, 64, [60, 60, 60, 255]) } },
  };
  const share = async (heightBlend: number) => {
    const d = await shot({ mats, mixes: { x: { a: 'red', b: 'green', params: { mask: 0.5, heightBlend } } }, use: 'x' });
    let pure = 0, all = 0;
    for (let y = 52; y < 76; y++) for (let x = 52; x < 76; x++) { const i = (y * SIZE + x) * 4; all++; if (Math.abs(d[i] - d[i + 1]) > 0.6 * Math.max(d[i], d[i + 1])) pure++; }
    return pure / all;
  };
  const without = await share(0), with_ = await share(1);
  console.log(`one material alone on ${(without * 100).toFixed(0)}% of the pixels without the height blend, ${(with_ * 100).toFixed(0)}% with it`);
  expect(without).toBeLessThan(0.1);
  expect(with_).toBeGreaterThan(0.8);
});

it('Fill low spots: B lies at the level of the mix, so the joints fill before the tops', T, async () => {
  const h = await H();
  const joints = h.fromFn(64, 64, (x) => (x % 16 < 8 ? [230, 230, 230, 255] : [0, 0, 0, 255]));
  const flat = { model: 'physical', roughness: 1, specularLevel: 0, bumpHeight: 0 };
  const mats = {
    stone: { params: { ...flat, baseColor: [0.9, 0.05, 0.05, 1] }, pictures: { heightMap: joints } },
    water: { params: { ...flat, baseColor: [0.05, 0.9, 0.05, 1] } },
  };
  /** Share of the ground under water at a level. */
  const wet = async (mask: number, fill = 1) => {
    const d = await shot({ mats, mixes: { x: { a: 'stone', b: 'water', params: { mask, heightBlend: 0, fill } } }, use: 'x' });
    let water = 0, all = 0;
    for (let y = 52; y < 76; y++) for (let x = 48; x < 80; x++) { const i = (y * SIZE + x) * 4; all++; if (d[i + 1] > 3 * d[i]) water++; }
    return water / all;
  };
  expect(await wet(0.03)).toBe(0);
  const half = await wet(0.4);
  expect(half).toBeGreaterThan(0.35);
  expect(half).toBeLessThan(0.65);
  expect(await wet(1)).toBe(1);
  expect(await wet(0.4, 0)).toBe(0); // off: an even blend everywhere
});

it('two texture scales give one tile that wraps, with the finer side repeated a whole number of times', T, async () => {
  const h = await H();
  const fine = h.fromFn(64, 64, (x, y) => { const v = 128 + 100 * Math.sin((x / 64) * Math.PI * 2) * Math.cos((y / 64) * Math.PI * 2); return [v, v, v, 255]; });
  const g = await graph({
    mats: {
      ma: { params: { model: 'physical', mapScale: 0.5 }, pictures: { colorMap: fine } },
      mb: { params: { model: 'physical', mapScale: 1.4, mapTurn: 90 }, pictures: { colorMap: fine, roughness: fine } },
    },
    mixes: { x: { a: 'ma', b: 'mb', params: { mask: 0.5 } } },
    use: 'x',
  });
  const m = (await render(g, 'x', 'material')) as MaterialValue;
  // nothing changed: nothing is baked again
  const again = await (await H()).engine.evaluate({ graph: g, node: 'x', port: 'material', quality: 'final' });
  expect([...again.timings.keys()]).toEqual([]);
  expect(m.d[0]).toBe(0.5);
  const map = m.maps.colorMap!;
  expect([map.width, map.height]).toEqual([192, 192]); // 1.4 / 0.5 rounds to 3 repeats of 64
  for (const picture of [map, m.maps.packA!]) {
    const px = await h.pixels(picture);
    const step = (a: number, b: number, column: boolean) => {
      let s = 0;
      for (let i = 0; i < 192; i++) s += Math.abs(px.data[(column ? i * 192 + a : a * 192 + i) * 4] - px.data[(column ? i * 192 + b : b * 192 + i) * 4]);
      return s / 192;
    };
    for (const column of [true, false]) {
      let inner = 0;
      for (let k = 0; k < 191; k++) inner = Math.max(inner, step(k, k + 1, column));
      expect(step(191, 0, column)).toBeLessThanOrEqual(inner);
    }
  }
});

/**
 * The raytraced picture is what is held to 5 %. The NORMAL view is not within it, and cannot be by choosing numbers: there the older
 * kinds are shaded in display colours and already differ from their own raytraced picture by 30 to 70 % under a sky, while Physical
 * follows its raytraced picture. The test logs those figures.
 */
it('matte, plastic and metal keep their raytraced look under a sky when turned into Physical', T, async () => {
  const h = await H();
  const kinds: [string, Record<string, unknown>][] = [
    ['matte', { model: 'matte', baseColor: [0.7, 0.35, 0.2, 1] }],
    ['plastic', { model: 'plastic', baseColor: [0.2, 0.45, 0.8, 1], roughness: 0.35 }],
    ['metal', { model: 'metal', baseColor: [0.9, 0.7, 0.35, 1], roughness: 0.3 }],
  ];
  const results: string[] = [];
  let worst = 0;
  for (const [name, params] of kinds) {
    for (const rt of [false, true]) {
      const view = { obj: { shape: 'sphere' }, cam: { orthoSize: 2.6 }, rt, sky: true, scene: { skyBehind: false } };
      const old = await shot({ mats: { m: { params } }, use: 'm', ...view });
      // the same material through toPhysical: a Mix whose two sides are it, half way, converts both
      const g = await graph({ mats: { m: { params } }, mixes: { x: { a: 'm', b: 'm' } }, use: 'x', ...view });
      rtResetForTests();
      const now = new Uint8ClampedArray((await h.pixels((await render(g)) as ImageValue)).data);
      let mean = 0, n = 0;
      for (let i = 0; i < old.length; i += 4) if (old[i + 3] > 250) { mean += old[i] + old[i + 1] + old[i + 2]; n += 3; }
      const share = diff(old, now) / (mean / n);
      if (rt) worst = Math.max(worst, share);
      results.push(`${name} rt=${rt} ${(share * 100).toFixed(1)}%`);
    }
  }
  console.log(`old look against Physical, mean difference per pixel: ${results.join(', ')}`);
  expect(worst).toBeLessThanOrEqual(0.05);
});

it('toPhysical leaves a Physical material alone', () => {
  const m = { kind: 'material', model: 'physical', phys: {} } as unknown as MaterialValue;
  expect(toPhysical(m)).toBe(m);
});

const plain = (r: number): MaterialValue => toPhysical({
  kind: 'material', model: 'lambert', flags: { clay: false, triplanar: true, emission: false, rim: false, sky: false, envAmbient: false },
  base: [r, 0, 0], a: [0.5, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [3, 0.25, 10, 0], f: [3, 0.12, 1, 0],
  skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0],
  maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
});
const mark = (width: number): SurfaceMaskValue => ({ kind: 'surfaceMask', terms: [{ ...MASK_DEFAULTS, width }] });
const reds = (m: MaterialValue) => [m.base[0], ...(m.layers ?? []).map((l) => l.material.base[0])];

it('a Wear Mask wired into Where lays B over A as a layer, and mixes of mixes keep their order and both masks', T, async () => {
  const h = await H();
  const gpu = h.gpu.facade();
  const first = mixLayered(gpu, plain(0.1), plain(0.2), { mask: mark(1), heightBlend: 0.5 });
  expect(reds(first)).toEqual([0.1, 0.2]);
  const both = mixLayered(gpu, plain(0.3), first, { mask: mark(2), heightBlend: 0.5 });
  expect(reds(both)).toEqual([0.3, 0.1, 0.2]);
  expect(both.layers!.map((l) => l.mask.terms.map((t) => t.width))).toEqual([[2], [2, 1]]);
  const onTop = mixLayered(gpu, first, plain(0.4), { mask: mark(3), heightBlend: 0.5 });
  expect(reds(onTop)).toEqual([0.1, 0.2, 0.4]);
  const notes: string[] = [];
  let tall = plain(0);
  for (let i = 1; i <= MAX_LAYERS + 2; i++) tall = mixLayered(gpu, tall, plain(i / 100), { mask: mark(i), heightBlend: 0, note: (t) => notes.push(t) });
  expect(tall.layers).toHaveLength(MAX_LAYERS);
  expect(reds(tall)).toEqual([0, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08]);
  expect(notes.length).toBeGreaterThan(0);
});

it('a slider over layered materials mixes each pair and keeps the masks', T, async () => {
  const h = await H();
  const gpu = h.gpu.facade();
  const worn = mixLayered(gpu, plain(0.2), plain(0.4), { mask: mark(1), heightBlend: 0.5 });
  const other = plain(0.8);
  const opts = { mask: null, heightBlend: 0.5 };
  expect(reds(await mixMaterials(gpu, worn, other, { ...opts, amount: 0 }))).toEqual([0.2, 0.4]);
  expect(reds(await mixMaterials(gpu, worn, other, { ...opts, amount: 1 }))).toEqual([0.8]);
  const half = await mixMaterials(gpu, worn, other, { ...opts, amount: 0.5 });
  expect(reds(half).map((v) => Math.round(v * 10) / 10)).toEqual([0.5, 0.6]);
  expect(half.layers![0].mask.terms).toHaveLength(1);
  const black = h.solid(8, 8, [0, 0, 0, 255]);
  expect(reds(await mixMaterials(gpu, worn, other, { ...opts, amount: 0.5, mask: black }))).toEqual([0.2, 0.4]);
});
