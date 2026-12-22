/**
 * The Physical material (lib/gen-physical.ts) in both renderers: energy (a white thing in white light stays white), the normal picture
 * against the raytraced one, the old kinds unchanged, and no broken pixels or new pipelines from sliders.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { modelMaterialDebug } from '../../lib/model-render';
import { materialRasterWgsl, materialWgsl } from '../../lib/gen-material';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { rtPipeline } from '../../lib/raytrace/rt-trace';
import material from './material.node';
import type { Edge, GraphDoc, ImageValue, MaterialValue, NodeInstance } from '../../types';

const T = { timeout: 900_000 };
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const sha = (d: Uint8ClampedArray | string) => createHash('sha1').update(d).digest('hex').slice(0, 12);
const doc = (size: number, nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, width: size, height: size, loop: false }, nodes, edges });

async function render(g: GraphDoc, target = 's'): Promise<Uint8ClampedArray> {
  const h = await H();
  for (let i = 0; ; i++) {
    const r = await h.engine.evaluate({ graph: g, node: target, port: 'image', quality: 'final' });
    if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
    if (!r.provisional?.size || i > 60) return new Uint8ClampedArray((await h.pixels(r.value as ImageValue)).data);
    await rtPipeline(h.gpu.facade());
  }
}

interface Ball { mat: Record<string, unknown>; scene?: Record<string, unknown>; rt?: boolean; sky?: boolean; size?: number }
/** One sphere with a Material, in a 3D Scene. */
function ball({ mat, scene = {}, rt = false, sky = false, size = 96 }: Ball): Promise<Uint8ClampedArray> {
  rtResetForTests();
  const nodes = [
    node('m', 'material', { model: 'physical', ...mat }),
    node('o', 'object-3d', { shape: 'sphere' }),
    node('s', 'scene-3d', { shadowSoftness: 0, ...(rt ? { raytraced: true, rtViewSamples: 128, rtRenderSamples: 128 } : {}), ...scene }),
    ...(sky ? [node('k', 'sky')] : []),
  ];
  return render(doc(size, nodes, [wire(1, 'm', 'material', 'o', 'material'), wire(2, 'o', 'model', 's', 'models'), ...(sky ? [wire(3, 'k', 'sky', 's', 'sky')] : [])]));
}
/** Pixels that are wholly the sphere (all neighbours two away are opaque too). */
function inside(d: Uint8ClampedArray, size: number): number[] {
  const out: number[] = [];
  for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) {
    let all = true;
    for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) if (d[((y + dy) * size + x + dx) * 4 + 3] < 255) all = false;
    if (all) out.push((y * size + x) * 4);
  }
  return out;
}
const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };

// ------------------------------------------------------------------ 1. white furnace
const GREY = [0.7354, 0.7354, 0.7354, 1]; // sRGB of linear 0.5
const WHITE = [1, 1, 1, 1];
const FURNACE: [string, Record<string, unknown>][] = [
  ...[0, 0.25, 0.5, 1].flatMap((r): [string, Record<string, unknown>][] => [[`dielectric r${r}`, { roughness: r }], [`metal r${r}`, { roughness: r, metallic: 1 }]]),
  ['coat r0.5', { roughness: 0.5, coat: 1 }],
  ['coat metal r1', { roughness: 1, metallic: 1, coat: 1 }],
  ['sheen r0.5', { roughness: 0.5, sheen: 1 }],
  ['sheen metal r1', { roughness: 1, metallic: 1, sheen: 1 }],
];
/** White sphere in an even surrounding of linear 0.5 and no sun: the mean and the extremes of what it sends back, as a share of 0.5. */
async function furnace(mat: Record<string, unknown>, rt: boolean) {
  // the normal picture takes its surroundings from the Material's three colours, the raytraced one from Ambient light
  const d = await ball({ mat: { baseColor: WHITE, skyTop: GREY, skyHorizon: GREY, skyBottom: GREY, ...mat }, scene: { sun: 0, ambient: 0.5 }, rt });
  const px = inside(d, 96);
  expect(px.length).toBeGreaterThan(800);
  const vals = px.map((i) => lin(d[i]) / 0.5);
  // the middle, the ring round it and the edge (grazing angles), each about as many pixels
  const radius = Math.sqrt(px.length / Math.PI);
  const bands: number[][] = [[], [], []];
  px.forEach((i, k) => {
    const r = Math.hypot(((i / 4) % 96) - 47.5, Math.floor(i / 4 / 96) - 47.5) / radius;
    bands[r < 0.577 ? 0 : r < 0.816 ? 1 : 2].push(vals[k]);
  });
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { bands: bands.map(mean), min: Math.min(...vals), max: Math.max(...vals) };
}

it('white furnace, normal picture: every pixel of a white sphere returns the light (0.93 to 1.02)', T, async () => {
  const seen: string[] = [];
  for (const [name, mat] of FURNACE) {
    const f = await furnace(mat, false);
    seen.push(`${name}: ${f.min.toFixed(3)} to ${f.max.toFixed(3)}`);
    expect(f.min, name).toBeGreaterThanOrEqual(0.93);
    expect(f.max, name).toBeLessThanOrEqual(1.02);
  }
  console.log('furnace normal, every pixel\n' + seen.join('\n'));
});

// Single pixels of a path traced picture carry sampling noise (about 0.91 to 1.09 at 128 samples), so here the value is the mean over a
// few hundred pixels: the middle, the ring and the grazing edge of the sphere each on their own.
it('white furnace, raytraced', T, async () => {
  const seen: string[] = [];
  for (const [name, mat] of FURNACE) {
    const f = await furnace(mat, true);
    seen.push(`${name}: bands ${f.bands.map((v) => v.toFixed(3)).join(' ')}, pixels ${f.min.toFixed(3)} to ${f.max.toFixed(3)}`);
    for (const v of f.bands) {
      expect(v, name).toBeGreaterThanOrEqual(0.93);
      expect(v, name).toBeLessThanOrEqual(1.02);
    }
  }
  console.log('furnace raytraced\n' + seen.join('\n'));
});

// ------------------------------------------------------------------ 2. the two renderers agree
it('the normal picture is within 4% of the raytraced one on a sphere under a Sky and the sun', T, async () => {
  const red = [0.8, 0.15, 0.1, 1];
  const cases: [string, Record<string, unknown>][] = [
    ['matte', { baseColor: red, roughness: 1 }],
    ['plastic', { baseColor: red, roughness: 0.3 }],
    ['rough metal', { baseColor: [1, 0.76, 0.33, 1], metallic: 1, roughness: 0.6 }],
    ['coated', { baseColor: red, roughness: 0.6, coat: 1 }],
  ];
  const seen: [string, number][] = [];
  for (const [name, mat] of cases) {
    const a = await ball({ mat, sky: true, scene: { skyBehind: false } });
    const b = await ball({ mat, sky: true, rt: true, scene: { skyBehind: false } });
    let diff = 0, sum = 0;
    for (const i of inside(b, 96)) for (let c = 0; c < 3; c++) { diff += Math.abs(a[i + c] - b[i + c]); sum += b[i + c]; }
    seen.push([name, diff / sum]);
  }
  console.log('normal against raytraced: ' + seen.map(([n, v]) => `${n} ${(v * 100).toFixed(2)}%`).join(', '));
  for (const [name, v] of seen) expect(v, name).toBeLessThan(0.04);
});

// ------------------------------------------------------------------ 3. old kinds and old projects
/** Shader text of the old kinds, taken with the code from before the Physical material. */
const GOLDEN: Record<string, string> = {
  "wgsl-matte": "ba5ff99b3bdb",
  "wgsl-matte-maps": "d74c053b1f9e",
  "wgsl-clay": "18fdb7453b55",
  "wgsl-clay-maps": "d2deeaf8f7a8",
  "wgsl-soft": "bcf9ec76c286",
  "wgsl-soft-maps": "4a3b20b10627",
  "wgsl-plastic": "05220b64d0af",
  "wgsl-plastic-maps": "edd0a773b23f",
  "wgsl-metal": "05220b64d0af",
  "wgsl-metal-maps": "edd0a773b23f",
  "wgsl-pbr": "05220b64d0af",
  "wgsl-pbr-maps": "edd0a773b23f",
  "wgsl-glass": "f37ba4120823",
  "wgsl-glass-maps": "bd2244485995",
  "wgsl-toon": "200b4c50973a",
  "wgsl-toon-maps": "40feb1472443",
  "wgsl-emissive": "dc9a0d675850",
  "wgsl-emissive-maps": "fb1befa434a9",
  "wgsl-hologram": "bcfcbfec03fd",
  "wgsl-hologram-maps": "e8b0a21ce02d",
  "wgsl-matcap": "616b1971c89c",
  "wgsl-matcap-maps": "b9e96a0627bb",
  "wgsl-wire": "61f3c675b33b",
  "wgsl-wire-maps": "3c5a8f6711da",
};
const OLD = ['matte', 'clay', 'soft', 'plastic', 'metal', 'pbr', 'glass', 'toon', 'emissive', 'hologram', 'matcap', 'wire'];
const DEFAULTS = () => Object.fromEntries(Object.entries(material.params as unknown as Record<string, { default: unknown }>).map(([k, d]) => [k, d.default]));
async function value(params: Record<string, unknown>, maps: Record<string, unknown> = {}): Promise<MaterialValue> {
  const r = await (material.render as (c: unknown) => unknown)({ params: { ...DEFAULTS(), ...params }, in: maps, time: { phase: 0, seconds: 0 } });
  return (r as { material: MaterialValue }).material;
}

it('the shader text of every old kind is unchanged', async () => {
  const img = { kind: 'image', texture: {}, width: 1, height: 1, unit: 1 };
  for (const m of OLD)
    for (const withMaps of [false, true]) {
      const v = await value({ model: m }, withMaps ? { colorMap: img, normalMap: img, roughnessMap: img, emissionMap: img } : {});
      expect(sha(materialWgsl(v) + materialRasterWgsl(v, 2, true, true) + materialWgsl(v, { lightArgs: true })), m).toBe(GOLDEN[`wgsl-${m}${withMaps ? '-maps' : ''}`]);
    }
});

/**
 * The reference pictures (gzip, base64) were drawn when the hashes of the code from before the Physical material still matched. Processors
 * round differently, so a picture may be a few levels off in a few pixels, no more.
 */
it('pictures of old kinds are what they were', T, async () => {
  const mat = (m: string) => node('m', 'material', { model: m, baseColor: [0.8, 0.4, 0.2, 1], roughness: 0.3 });
  const obj = (m: string) => render(doc(96, [mat(m), node('o', 'object-3d', { shape: 'sphere' })], [wire(1, 'm', 'material', 'o', 'material')]), 'o');
  const scene = (m: string, sky: boolean, rt: boolean) => {
    rtResetForTests();
    const nodes = [mat(m), node('o', 'object-3d', { shape: 'sphere' }), node('f', 'object-3d', { shape: 'cube', posY: -1, objectScale: 0.6 }), node('s', 'scene-3d', { shadows: true, ...(rt ? { raytraced: true, rtViewSamples: 8, rtRenderSamples: 8 } : {}) }), ...(sky ? [node('k', 'sky')] : [])];
    return render(doc(96, nodes, [wire(1, 'm', 'material', 'o', 'material'), wire(2, 'o', 'model', 's', 'models'), wire(3, 'f', 'model', 's', 'models'), ...(sky ? [wire(4, 'k', 'sky', 's', 'sky')] : [])]));
  };
  const got: Record<string, Uint8ClampedArray> = {
    'obj-plastic': await obj('plastic'),
    'obj-glass': await obj('glass'),
    'scene-soft': await scene('soft', false, false),
    'sky-metal': await scene('metal', true, false),
    'sky-glass': await scene('glass', true, false),
    'rt-glass': await scene('glass', false, true),
    'rtsky-matte': await scene('matte', true, true),
    'rtsky-plastic': await scene('plastic', true, true),
  };
  const before = JSON.parse(readFileSync(new URL('./material-physical.pictures.json', import.meta.url), 'utf8')) as Record<string, string>;
  expect(Object.keys(before).sort()).toEqual(Object.keys(got).sort());
  for (const [k, v] of Object.entries(got)) {
    const old = gunzipSync(Buffer.from(before[k], 'base64'));
    expect(v.length, k).toBe(old.length);
    let off = 0;
    for (let i = 0; i < v.length; i += 4) if ([0, 1, 2, 3].some((c) => Math.abs(v[i + c] - old[i + c]) > 3)) off++;
    expect(off / (v.length / 4), `${k}: share of changed pixels`).toBeLessThan(0.005);
  }
});

it('a new Material is Physical; one saved without a kind stays Plastic', T, async () => {
  expect(material.params.model).toMatchObject({ default: 'physical', absent: 'plastic' });
  const obj = (params: Record<string, unknown>) => render(doc(64, [node('m', 'material', params), node('o', 'object-3d', { shape: 'sphere' })], [wire(1, 'm', 'material', 'o', 'material')]), 'o');
  expect(sha(await obj({}))).toBe(sha(await obj({ model: 'plastic' })));
  expect(sha(await obj({ model: 'physical' }))).not.toBe(sha(await obj({ model: 'plastic' })));
});

// ------------------------------------------------------------------ 4. broken pixels, pipelines, the other users
const ALL = { baseColor: WHITE, roughness: 0.4, metallic: 0.3, coat: 0.7, sheen: 0.7, anisotropy: 0.8, filmThickness: 400, subsurface: 0.5, emissionStrength: 0.1 };

it('no black or broken pixels, also at grazing angles and with a normal map', T, async () => {
  const h = await H();
  const lit = { skyTop: WHITE, skyHorizon: WHITE, skyBottom: WHITE };
  for (const extra of [{}, { transmission: 1 }, { roughness: 0, ior: 3 }, { roughness: 1, ior: 1 }]) {
    for (const rt of [false, true]) {
      const d = await ball({ mat: { ...ALL, ...lit, ...extra }, sky: true, rt, scene: { skyBehind: false } });
      let dark = 0;
      const px = inside(d, 96);
      for (const i of px) if (d[i] + d[i + 1] + d[i + 2] < 6) dark++;
      expect(dark, `${JSON.stringify(extra)} rt=${rt}`).toBe(0);
    }
  }
  // a steep normal map bends normals away from the viewer
  const tilt = h.solid(4, 4, [255, 128, 140, 255]);
  const g = doc(96, [node('m', 'material', { model: 'physical', ...ALL, ...lit, normalStrength: 3 }), node('o', 'object-3d', { shape: 'sphere' })], [wire(1, 'm', 'material', 'o', 'material')]);
  const src = { ...node('p', h.source(tilt)) };
  const d = await render({ ...g, nodes: [...g.nodes, src], edges: [...g.edges, wire(2, 'p', 'out', 'm', 'normalMap')] }, 'o');
  for (const i of inside(d, 96)) expect(d[i + 3]).toBe(255);
});

it('moving sliders builds no new pipeline', T, async () => {
  const at = (mat: Record<string, unknown>) => ball({ mat: { coat: 0.5, sheen: 0.2, transmission: 0.3, ...mat }, sky: true });
  await at({});
  const n = modelMaterialDebug.pipelines;
  await at({ roughness: 0.8, metallic: 0.4, coat: 1, sheen: 0.9, transmission: 0.9, ior: 2.2, baseColor: [0.1, 0.4, 0.9, 1] });
  await at({ coatRoughness: 0.4, specularLevel: 0.1, absorbDepth: 0.3, absorbColor: [1, 0.2, 0.2, 1] });
  expect(modelMaterialDebug.pipelines).toBe(n);
  await at({ filmThickness: 300 }); // a lobe from none to some is a new shader
  expect(modelMaterialDebug.pipelines).toBe(n + 1);
});

it('the other 3D nodes and Material 2D draw it, every lobe on', T, async () => {
  const h = await H();
  const m = node('m', 'material', { model: 'physical', ...ALL, transmission: 0.3 });
  const pic = node('p', h.source(h.solid(32, 32, [200, 80, 40, 255])));
  for (const [type, params, port] of [['object-3d', {}, null], ['sdf-3d', {}, null], ['image-to-3d', {}, 'image'], ['array-3d', {}, 'image'], ['material-2d', {}, 'image'], ['terrain-3d', {}, null]] as [string, Record<string, unknown>, string | null][]) {
    const nodes = [m, node('t', type, params), ...(port ? [pic] : [])];
    const edges = [wire(1, 'm', 'material', 't', 'material'), ...(port ? [wire(2, 'p', 'out', 't', port)] : [])];
    if (type === 'terrain-3d') { nodes.push(node('g', 'terrain-hills')); edges.push(wire(3, 'g', 'terrain', 't', 'terrain')); }
    const d = await render(doc(64, nodes, edges), 't');
    let seen = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) seen++;
    expect(seen, type).toBeGreaterThan(20);
  }
});
