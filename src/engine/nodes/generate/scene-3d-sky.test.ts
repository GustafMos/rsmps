import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance, SkyValue } from '../../types';
import scene from './scene-3d.node';
import skyNode from './sky.node';
import { shEval, skyEvenLight, skyHarmonics } from '../../lib/sky';

const T = { timeout: 180_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 96, height: 72, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });

async function px(g: GraphDoc, id: string, port = 'image') {
  const t = await H();
  return t.pixels((await t.evalGraph(g, id, { port })) as ImageValue);
}
function half(h: number): number {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : 2 ** (e - 15) * (1 + m / 1024);
  return h & 0x8000 ? -v : v;
}

const torus = node('o', 'object-3d', { shape: 'sphere', rotX: 60, rotY: 0, colorMode: 'override', baseColor: [0.9, 0.5, 0.2, 1] });
const sceneNode = (extra: Record<string, unknown> = {}) => node('s', 'scene-3d', extra);
const plain = () => doc([torus, sceneNode()], [wire(1, 'o', 'model', 's', 'models')]);
const withSky = (skyParams: Record<string, unknown> = {}, sceneParams: Record<string, unknown> = {}) =>
  doc([torus, sceneNode(sceneParams), node('k', 'sky', skyParams)], [wire(1, 'o', 'model', 's', 'models'), wire(2, 'k', 'sky', 's', 'sky')]);

it('the Sky node is plain words and gives a sky wire with brightness and turn', async () => {
  expect(skyNode.title).toBe('Sky');
  expect(skyNode.inputs.picture).toMatchObject({ type: 'image' });
  expect(skyNode.outputs.sky).toMatchObject({ type: 'sky' });
  expect(scene.inputs.sky).toMatchObject({ type: 'sky' });
  expect(skyNode.guide!.steps.length).toBeLessThanOrEqual(4);
  const t = await H();
  const g = doc([node('k', 'sky', { brightness: 2, turn: 90 })], []);
  const v = (await t.evalGraph(g, 'k', { port: 'sky' })) as SkyValue;
  expect(v.kind).toBe('sky');
  expect(v.strength).toBe(2);
  expect(v.turn).toBeCloseTo(Math.PI / 2, 5);
  expect(v.sh!).toHaveLength(27);
  expect(v.mips).toBeGreaterThan(5);
  const pv = (await t.pixels((await t.evalGraph(g, 'k', { port: 'image' })) as ImageValue)) as { width: number };
  expect(pv.width).toBe(512);
}, T.timeout);

it('a wired Sky lights the models differently from the plain light, and Sky behind fills the background', async () => {
  const plainPx = await px(plain(), 's');
  const lit = await px(withSky({ sky: 'studio' }), 's');
  const litNoBg = await px(withSky({ sky: 'studio' }, { skyBehind: false }), 's');
  let diff = 0;
  for (let i = 0; i < plainPx.data.length; i += 4) diff += Math.abs(plainPx.data[i] - litNoBg.data[i]);
  expect(diff).toBeGreaterThan(2000);
  expect(plainPx.at(2, 2)[3]).toBe(0); // no sky: transparent corner
  expect(litNoBg.at(2, 2)[3]).toBe(0); // Sky behind off: still transparent
  expect(lit.at(2, 2)[3]).toBe(255); // Sky behind on: the sky is the background
  const c = litNoBg.at(48, 36);
  expect(c[3]).toBe(255);
}, T.timeout);

it('a wired picture gives the light and the preview its pixels say, and nothing of it is read back', async () => {
  const t = await H();
  const W = 128, HH = 64;
  const color = (x: number, y: number): [number, number, number] => [x < W / 2 ? 230 : 40, y < HH / 2 ? 200 : 30, Math.round((255 * x) / W)];
  const pic = t.fromFn(W, HH, (x, y) => [...color(x, y), 255]);
  const g = doc([node('p', t.source(pic)), node('k', 'sky', { sky: 'own', brightness: 1 })], [wire(1, 'p', 'out', 'k', 'picture')]);
  const reads: number[] = [];
  const read = t.gpu.read.bind(t.gpu);
  t.gpu.read = ((img: ImageValue, straight?: boolean) => { reads.push(img.width * img.height); return read(img, straight); }) as typeof t.gpu.read;
  let v: SkyValue;
  try {
    v = (await t.evalGraph(g, 'k', { port: 'sky' })) as SkyValue;
  } finally {
    t.gpu.read = read as typeof t.gpu.read;
  }
  expect(reads).toEqual([]);
  const buf = t.gpu.device.createBuffer({ size: 160, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = t.gpu.device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: v.light! }, { buffer: buf }, [10, 1]);
  t.gpu.device.queue.submit([enc.finish()]);
  await buf.mapAsync(GPUMapMode.READ);
  const raw = new Float32Array(buf.getMappedRange().slice(0));
  buf.destroy();
  const sh = Array.from({ length: 27 }, (_, i) => raw[Math.floor(i / 3) * 4 + (i % 3)]);
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const data = new Float32Array(W * HH * 4);
  for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) data.set([...color(x, y).map(lin), 1], (y * W + x) * 4);
  const want = skyHarmonics(data, W, HH);
  for (const d of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1]] as const) {
    const a = shEval(sh, d[0], d[1], d[2]), b = shEval(want, d[0], d[1], d[2]);
    for (let c = 0; c < 3; c++) expect(Math.abs(a[c] - b[c])).toBeLessThan(0.01);
  }
  expect(raw[36]).toBeCloseTo(skyEvenLight(want, 1), 2);
  const pv = await px(g, 'k');
  expect(pv.width).toBe(512);
  expect(pv.at(100, 40)[0]).toBeGreaterThan(pv.at(400, 40)[0] + 60);
  expect(pv.at(100, 40)[1]).toBeGreaterThan(pv.at(100, 220)[1] + 60);
}, T.timeout);

it('a brighter sky makes the model brighter', async () => {
  const dim = await px(withSky({ brightness: 0.3 }, { skyBehind: false }), 's');
  const bright = await px(withSky({ brightness: 2 }, { skyBehind: false }), 's');
  const sum = (p: { data: Uint8ClampedArray }) => p.data.reduce((n, v, i) => n + (i % 4 === 3 ? 0 : v), 0);
  expect(sum(bright)).toBeGreaterThan(sum(dim));
}, T.timeout);

it('3D Scene draws each part with its own Material', async () => {
  const mat = node('m', 'material', { model: 'metal', baseColor: [0.2, 0.9, 0.3, 1] });
  const noMat = await px(plain(), 's');
  const g = doc([torus, mat, sceneNode()], [wire(1, 'o', 'model', 's', 'models'), wire(2, 'm', 'material', 'o', 'material')]);
  const m = await px(g, 's');
  let diff = 0;
  let opaque = 0;
  for (let i = 0; i < m.data.length; i += 4) {
    diff += Math.abs(m.data[i + 1] - noMat.data[i + 1]);
    if (m.data[i + 3] > 128) opaque++;
  }
  expect(opaque).toBeGreaterThan(300);
  expect(diff).toBeGreaterThan(2000);
  // and with a sky too (the Material's environment becomes the sky)
  const g2 = doc([torus, mat, sceneNode(), node('k', 'sky', {})], [wire(1, 'o', 'model', 's', 'models'), wire(2, 'm', 'material', 'o', 'material'), wire(3, 'k', 'sky', 's', 'sky')]);
  const m2 = await px(g2, 's');
  expect(m2.at(48, 36)[3]).toBe(255);
}, T.timeout);

it('3D Scene has a depth output: distance from the camera, 1 where a model was hit', async () => {
  const t = await H();
  const d = (await t.evalGraph(plain(), 's', { port: 'depth' })) as ImageValue;
  expect(d).toBeTruthy();
  const raw = await t.gpu.readFloat(d);
  const at = (x: number, y: number) => {
    const i = (y * d.width + x) * 4;
    return [half(raw[i]), half(raw[i + 3])];
  };
  const [dist, a] = at(48, 36);
  expect(a).toBe(1);
  expect(dist).toBeGreaterThan(1);
  expect(dist).toBeLessThan(10);
  expect(at(1, 1)[1]).toBe(0);
}, T.timeout);
