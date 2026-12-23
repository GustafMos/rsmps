/**
 * Layered materials in the 3D Scene: a red box with a blue layer on its worn edges shows blue near the edges and red in the middle of
 * the faces; no flicker where a layer lies on its own base; a slider compiles nothing; buffers come back.
 */
import { expect, it } from 'vitest';
import { createGraph } from '../graph';
import { harness } from '../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../types';
import { modelMaterialDebug } from './model-render';

const T = { timeout: 600_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const SIZE = 128;
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

const matte = (color: number[], extra: Record<string, unknown> = {}) => ({ model: 'physical', baseColor: color, roughness: 1, metallic: 0, specularLevel: 0, ...extra });
const RED = [0.8, 0.05, 0.05, 1], BLUE = [0.05, 0.1, 0.85, 1];
const EDGES = { where: 'edges', width: 0.12, strength: 0.8, breakup: 0, softness: 0.05 };

interface Shot {
  cam?: Record<string, unknown>;
  mask?: Record<string, unknown>;
  b?: Record<string, unknown>;
  a?: Record<string, unknown>;
  scene?: Record<string, unknown>;
  /** Wire A straight into the object: no layer. */
  plain?: boolean;
  /** A second mix around the first: its mask. */
  outer?: Record<string, unknown>;
  obj?: Record<string, unknown>;
  /** Pictures wired into the materials `ma` / `mb`: [material, input, picture]. */
  pictures?: [string, string, ImageValue][];
  /** A wide floor under the box. */
  floor?: boolean;
  heightBlend?: number;
  /** Mix Material's Edge height. */
  raise?: number;
  /** Three copies of the box side by side (Model Array), drawn together. */
  copies?: boolean;
}
function graph({ cam = {}, mask = EDGES, a = matte(RED), b = matte(BLUE), scene = {}, plain = false, outer, obj = {}, pictures = [], floor = false, heightBlend = 0.5, raise, copies = false }: Shot, source: (image: ImageValue) => string): GraphDoc {
  const nodes = [
    node('o', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, bevel: 0, ...obj }),
    node('c', 'camera', { projection: 'orthographic', orthoSize: 2.4, azimuth: 0, elevation: 0, ...cam }),
    node('s', 'scene-3d', { shadowSoftness: 0, ambient: 0.4, sun: 0.8, lightAzimuth: 30, lightElevation: 30, ...scene }),
    node('ma', 'material', a),
    node('mb', 'material', b),
    node('w', 'wear-mask', mask),
    node('x', 'mix-material', { heightBlend, ...(raise === undefined ? {} : { raise }) }),
  ];
  let n = 0;
  const edges: Edge[] = [wire(n++, 'o', 'model', 's', 'models'), wire(n++, 'c', 'camera', 's', 'camera'), wire(n++, 'ma', 'material', 'x', 'a'), wire(n++, 'mb', 'material', 'x', 'b'), wire(n++, 'w', 'mask', 'x', 'where')];
  let use = plain ? 'ma' : 'x';
  if (outer) {
    nodes.push(node('w2', 'wear-mask', outer), node('x2', 'mix-material', {}), node('mr', 'material', a));
    edges.push(wire(n++, 'mr', 'material', 'x2', 'a'), wire(n++, 'x', 'material', 'x2', 'b'), wire(n++, 'w2', 'mask', 'x2', 'where'));
    use = 'x2';
  }
  edges.push(wire(n++, use, 'material', 'o', 'material'));
  pictures.forEach(([to, port, image], k) => {
    nodes.push(node(`p${k}`, source(image)));
    edges.push(wire(n++, `p${k}`, 'out', to, port));
  });
  if (floor) {
    nodes.push(node('f', 'modeler-3d', { startShape: 'recipe', recipe: 'box 4 0.05 3', rotX: 0, rotY: 0, rotZ: 0, posY: -0.9, objectScale: 1 }), node('mf', 'material', matte([0.05, 0.05, 0.05, 1], { roughness: 0.05, specularLevel: 1, metallic: 1, baseColor: [0.9, 0.9, 0.9, 1] })));
    edges.push(wire(n++, 'mf', 'material', 'f', 'material'), wire(n++, 'f', 'model', 's', 'models'));
  }
  if (copies) {
    nodes.push(node('r', 'model-array', { layout: 'row', count: 3, spacingX: 1.6 }));
    const at = edges.findIndex((x) => x.from.node === 'o' && x.to.node === 's');
    edges.splice(at, 1, wire(n++, 'o', 'model', 'r', 'model'), wire(n++, 'r', 'model', 's', 'models'));
  }
  return { ...base, project: { ...base.project, width: SIZE, height: SIZE, loop: false }, nodes, edges };
}
const sources = new Map<ImageValue, string>();
async function shot(s: Shot, at = 's'): Promise<Uint8ClampedArray> {
  const h = await H();
  const source = (image: ImageValue) => sources.get(image) ?? sources.set(image, h.source(image)).get(image)!;
  return new Uint8ClampedArray((await h.pixels((await h.evalGraph(graph(s, source), at, { port: 'image' })) as ImageValue)).data);
}
/** Covered pixels of each colour. */
function count(d: Uint8ClampedArray): { red: number; blue: number; all: number } {
  const n = { red: 0, blue: 0, all: 0 };
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const c = px(d, x, y);
    if (c[3] < 250) continue;
    n.all++;
    if (isRed(c)) n.red++;
    if (isBlue(c)) n.blue++;
  }
  return n;
}
const ALL = { where: 'edges', width: 3, strength: 1, breakup: 0, softness: 0 };
const px = (d: Uint8ClampedArray, x: number, y: number) => [d[(y * SIZE + x) * 4], d[(y * SIZE + x) * 4 + 1], d[(y * SIZE + x) * 4 + 2], d[(y * SIZE + x) * 4 + 3]];
const isRed = (c: number[]) => c[0] > c[2] * 2 && c[0] > 40;
const isBlue = (c: number[]) => c[2] > c[0] * 2 && c[2] > 40;
/** The box's covered columns on the middle row. */
function span(d: Uint8ClampedArray): [number, number] {
  let lo = -1, hi = -1;
  for (let x = 0; x < SIZE; x++) if (px(d, x, SIZE / 2)[3] > 250) { if (lo < 0) lo = x; hi = x; }
  return [lo, hi];
}
/** Largest channel difference between two pictures over the pixels covered in both. */
function worst(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let w = 0;
  for (let i = 0; i < a.length; i++) w = Math.max(w, Math.abs(a[i] - b[i]));
  return w;
}

it('blue on the worn edges, red in the middle of the faces, both cameras', T, async () => {
  for (const cam of [{}, { projection: 'perspective', fov: 30, distance: 4 }]) {
    const d = await shot({ cam });
    const [lo, hi] = span(d);
    expect(hi - lo).toBeGreaterThan(30);
    expect(isRed(px(d, SIZE / 2, SIZE / 2))).toBe(true);
    expect(isBlue(px(d, lo + 2, SIZE / 2))).toBe(true);
    expect(isBlue(px(d, hi - 2, SIZE / 2))).toBe(true);
  }
});

it('a mask nested in two mixes: only where both mark', T, async () => {
  // the outer mask keeps what is near the ground (Wear Mask reaches 3 x its Width up from there), so blue edges show at the bottom only
  const d = await shot({ outer: { where: 'low', width: 0.17, strength: 0.6, breakup: 0, softness: 0.05 } });
  const [lo] = span(d);
  let top = 0, bottom = 0;
  for (let y = 0; y < SIZE; y++) if (isBlue(px(d, lo + 2, y))) { if (y < SIZE / 2) top++; else bottom++; }
  expect(bottom).toBeGreaterThan(8);
  expect(top).toBe(0);
});

it('a layer that looks like its base changes nothing, seen at a grazing angle', T, async () => {
  for (const cam of [{ azimuth: 84, elevation: 3 }, { projection: 'perspective', fov: 35, distance: 3.5, azimuth: 45, elevation: 4 }]) {
    const plain = await shot({ cam, b: matte(RED), plain: true, mask: { ...EDGES, strength: 1, width: 1 } });
    const laid = await shot({ cam, b: matte(RED), mask: { ...EDGES, strength: 1, width: 1 } });
    console.log('grazing: worst difference', worst(plain, laid));
    expect(worst(plain, laid)).toBeLessThanOrEqual(2);
  }
});

it('a mask slider compiles nothing and buffers come back', T, async () => {
  const h = await H();
  await shot({});
  await shot({ mask: { ...EDGES, strength: 0.5 } });
  const pipes = modelMaterialDebug.pipelines;
  await shot({ mask: { ...EDGES, strength: 0.3, breakup: 0.4, softness: 0.5, seed: 4 } });
  await shot({ mask: { ...EDGES, strength: 0.7 } });
  expect(modelMaterialDebug.pipelines).toBe(pipes);
  for (let i = 0; i < 6; i++) await shot({ mask: { ...EDGES, width: 0.1 + i * 0.01 } });
  const before = h.gpu.stats();
  for (let i = 0; i < 6; i++) await shot({ mask: { ...EDGES, width: 0.2 + i * 0.01 } });
  const after = h.gpu.stats();
  expect(after.objects.liveBuffers).toBeLessThanOrEqual(before.objects.liveBuffers);
  expect(after.categories['vertex-buffer'].count).toBeLessThanOrEqual(before.categories['vertex-buffer'].count);
});

it('a layer over all of it has no holes: at a grazing angle, over a moved (displaced) surface, over clear glass', T, async () => {
  const h = await H();
  const bumps = h.fromFn(64, 64, (x, y) => { const v = 128 + 100 * Math.sin((x / 64) * Math.PI * 4) * Math.sin((y / 64) * Math.PI * 4); return [v, v, v, 255]; });
  const moved: Shot = { a: matte(RED, { heightMode: 'displace', bumpHeight: 0.08 }), pictures: [['ma', 'heightMap', bumps]], mask: ALL };
  const glass: Shot = { a: { model: 'glass', seeThrough: true, baseColor: [1, 0.2, 0.2, 1] }, mask: ALL };
  for (const s of [{ mask: ALL, cam: { azimuth: 84, elevation: 3 } }, { ...moved, cam: { projection: 'perspective', fov: 35, distance: 4, azimuth: 40, elevation: 5 } }, glass]) {
    const n = count(await shot(s));
    console.log('covered by the layer', JSON.stringify(n));
    expect(n.all).toBeGreaterThan(100);
    expect(n.blue / n.all).toBeGreaterThan(0.98);
  }
});

it('blend by height: the Height map underneath shapes the border', T, async () => {
  const h = await H();
  const checks = h.fromFn(64, 64, (x, y) => { const v = (x >> 3) % 2 === (y >> 3) % 2 ? 235 : 20; return [v, v, v, 255]; });
  const mask = { ...EDGES, width: 0.4, strength: 0.6, softness: 0.3 };
  // a plain layer, and a layer with pictures and a height of its own
  for (const own of [false, true]) {
    const pictures: [string, string, ImageValue][] = [['ma', 'heightMap', checks], ...(own ? [['mb', 'heightMap', checks], ['mb', 'colorMap', h.solid(8, 8, [255, 255, 255, 255])]] as [string, string, ImageValue][] : [])];
    const flat = await shot({ mask, pictures, heightBlend: 0 });
    const shaped = await shot({ mask, pictures, heightBlend: 1 });
    console.log('height blend: blue', count(flat).blue, '->', count(shaped).blue, own ? 'own height too' : '');
    expect(worst(flat, shaped)).toBeGreaterThan(80);
  }
});

it('a mirroring floor, antialiasing and Retro 3D all draw the layers', T, async () => {
  for (const scene of [{ reflections: 'floor' }, { antialiasing: 'high' }, { vertexSnap: 200, hardPixels: true }, { groundShadow: true, shadows: true, contact: 0.5 }]) {
    const n = count(await shot({ scene, floor: true, cam: { elevation: 20 } }));
    expect(n.blue).toBeGreaterThan(50);
    expect(n.red).toBeGreaterThan(50);
  }
});

it('copies of a layered model each wear their edges', T, async () => {
  const one = count(await shot({ cam: { orthoSize: 6 } }));
  const three = count(await shot({ cam: { orthoSize: 6 }, copies: true }));
  console.log('one box, three boxes: blue', one.blue, three.blue);
  expect(three.blue).toBeGreaterThan(one.blue * 2);
  expect(three.red).toBeGreaterThan(one.red * 2);
});

it('3D Object draws the layers in its own picture too', T, async () => {
  const d = await shot({}, 'o');
  const [lo, hi] = span(d);
  expect(isRed(px(d, SIZE / 2, SIZE / 2))).toBe(true);
  expect(isBlue(px(d, lo + 2, SIZE / 2))).toBe(true);
  expect(isBlue(px(d, hi - 2, SIZE / 2))).toBe(true);
});

it('Edge height: 0 changes nothing, above and below tilt the edge and shade beside it, and compiles nothing', T, async () => {
  // a border that runs across the faces, lit from the side
  const s: Shot = { mask: { ...EDGES, width: 0.25, strength: 0.6 }, b: matte(RED), scene: { lightAzimuth: 60, lightElevation: 25 } };
  const unset = await shot(s);
  expect(worst(unset, await shot({ ...s, raise: 0 }))).toBe(0);
  const flat = await shot({ ...s, raise: 1e-7 });
  const pipes = modelMaterialDebug.pipelines;
  const up = await shot({ ...s, raise: 0.02 });
  const down = await shot({ ...s, raise: -0.02 });
  expect(modelMaterialDebug.pipelines).toBe(pipes);
  // the layer looks like its base: everything that differs from flat is the edge
  expect(worst(flat, up)).toBeGreaterThan(25);
  expect(worst(flat, down)).toBeGreaterThan(25);
  expect(worst(up, down)).toBeGreaterThan(25);
});
