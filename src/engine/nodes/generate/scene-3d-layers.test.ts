import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, Host, ImageValue, NodeInstance } from '../../types';
import scene from './scene-3d.node';

const T = { timeout: 300_000 };
const noHost: Host = { assetInfo: () => null, assetFrame: async () => null };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], noHost));
const base = createGraph('t');
const W = 96;
const HT = 64;
const proj = { ...base.project, width: W, height: HT, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (sceneParams: Record<string, unknown>, extra: NodeInstance[] = [], edges: Edge[] = []): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [node('b', 'object-3d', { shape: 'sphere', objectScale: 1, colorMode: 'override', baseColor: [0.9, 0.3, 0.2, 1] }), node('s', 'scene-3d', sceneParams), ...extra],
  edges: [wire(1, 'b', 'model', 's', 'models'), ...edges],
});
const half = (h: number) => {
  const e = (h >> 10) & 31;
  const m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : e === 31 ? Infinity : (1 + m / 1024) * 2 ** (e - 15);
  return h & 0x8000 ? -v : v;
};

it('has an Advanced "Output AOVs" tick, off by default, with the plain-words hint', () => {
  const p = scene.params.sendLayers;
  expect(p).toMatchObject({ type: 'bool', default: false, label: 'Output AOVs', advanced: true });
  expect(p.label!.length).toBeLessThanOrEqual(18);
  expect(p.hint).toBe("Adds the scene's depth and normals to the picture so Lens Blur, Depth Slice and Pick Layer can use them.");
  expect(scene.keywords).toEqual(expect.arrayContaining(['send depth', 'send normals', 'layers']));
});

it('off: the picture carries no layers and is the same picture as before', async () => {
  const t = await H();
  const off = (await t.evalGraph(doc({}), 's', { port: 'image' })) as ImageValue;
  expect(off.layers).toBeUndefined();
  const on = (await t.evalGraph(doc({ sendLayers: true }), 's', { port: 'image' })) as ImageValue;
  const a = await t.gpu.read(off, false);
  const b = await t.gpu.read(on, false);
  expect(Buffer.from(b).equals(Buffer.from(a))).toBe(true);
}, T.timeout);

it('on: depth and normals ride on the picture, the size of the picture', async () => {
  const t = await H();
  const img = (await t.evalGraph(doc({ sendLayers: true }), 's', { port: 'image' })) as ImageValue;
  const l = img.layers!;
  expect(Object.keys(l).sort()).toEqual(['depth', 'normal']);
  for (const k of ['depth', 'normal'] as const) {
    expect(l[k]!.texture.width).toBe(img.width);
    expect(l[k]!.texture.height).toBe(img.height);
    expect(l[k]!.format).toBe(l[k]!.texture.format);
  }
  const d = await t.gpu.readFloat({ texture: l.depth!.texture, width: img.width, height: img.height });
  const n = await t.gpu.readFloat({ texture: l.normal!.texture, width: img.width, height: img.height });
  const c = (HT / 2) * W + W / 2;
  // a depth MAP (white = near, 0..1, as Depth from Picture makes it), not distances: the hit is grey, a miss is black
  expect(half(d[c * 4 + 3])).toBe(1);
  expect(half(d[c * 4])).toBeGreaterThan(0.05);
  expect(half(d[c * 4])).toBeLessThanOrEqual(1);
  expect(half(d[0])).toBe(0);
  // the ball's middle faces the camera: its normal points back along the view (z about -1 -> stored about 0), unit length
  const nv = [0, 1, 2].map((i) => half(n[c * 4 + i]) * 2 - 1);
  expect(Math.hypot(nv[0], nv[1], nv[2])).toBeGreaterThan(0.95);
  expect(Math.hypot(nv[0], nv[1], nv[2])).toBeLessThan(1.05);
  expect(Math.abs(nv[2])).toBeGreaterThan(0.9);
  expect(half(n[3])).toBe(0);
}, T.timeout);

it('on with the Depth output wired too: the Depth output stays distance, the layer is its depth map, Pick Layer reads it', async () => {
  const t = await H();
  const g = doc({ sendLayers: true }, [node('p', 'pick-layer', { layer: 'depth' })], [wire(2, 's', 'image', 'p', 'image')]);
  const picked = (await t.evalGraph(g, 'p', { port: 'image' })) as ImageValue;
  expect(picked.width).toBe(W);
  expect(picked.layers).toBeUndefined();
  const d = (await t.evalGraph(g, 's', { port: 'depth' })) as ImageValue;
  expect(d.width).toBe(W);
  const img = (await t.evalGraph(g, 's', { port: 'image' })) as ImageValue;
  const dist = await t.gpu.readFloat(d);
  const map = await t.gpu.readFloat({ texture: img.layers!.depth!.texture, width: W, height: HT });
  const c = ((HT / 2) * W + W / 2) * 4;
  expect(half(dist[c])).toBeGreaterThan(1); // output: distance in scene units
  expect(half(map[c])).toBeGreaterThan(0.1); // layer: the depth map (white = near), not distance
  expect(half(map[c])).toBeLessThanOrEqual(1);
  const pk = await t.gpu.readFloat(picked);
  expect(half(pk[c])).toBeCloseTo(half(map[c]), 2);
}, T.timeout);

it('the depth layer is brighter for a nearer object than a farther one, and no hit is dark', async () => {
  const t = await H();
  const c = ((HT / 2) * W + W / 2) * 4;
  const mid = async (scale: number) => {
    const g = doc({ sendLayers: true });
    g.nodes[0].params.objectScale = scale;
    const img = (await t.evalGraph(g, 's', { port: 'image' })) as ImageValue;
    const m = await t.gpu.readFloat({ texture: img.layers!.depth!.texture, width: W, height: HT });
    return { mid: half(m[c]), corner: half(m[0]) };
  };
  const big = await mid(1.6); // the bigger ball's front is nearer the camera
  const small = await mid(0.6);
  expect(big.mid).toBeGreaterThan(small.mid);
  expect(big.corner).toBe(0);
  expect(small.corner).toBe(0);
}, T.timeout);

it('Lens Blur with Depth unwired takes the 3D Scene picture\'s depth layer', async () => {
  const t = await H();
  const g = doc({ sendLayers: true }, [node('l', 'lens-blur', {})], [wire(2, 's', 'image', 'l', 'image')]);
  const out = (await t.evalGraph(g, 'l', { port: 'image' })) as ImageValue;
  expect(out.width).toBe(W);
}, T.timeout);

it('works with Raytraced on: layers still present, picture size', async () => {
  const t = await H();
  const img = (await t.evalGraph(doc({ sendLayers: true, raytraced: true, rtQuality: 'quick' }), 's', { port: 'image' })) as ImageValue;
  expect(Object.keys(img.layers ?? {}).sort()).toEqual(['depth', 'normal']);
  expect(img.layers!.depth!.texture.width).toBe(img.width);
  expect(img.layers!.normal!.texture.height).toBe(img.height);
  const d = await t.gpu.readFloat({ texture: img.layers!.depth!.texture, width: img.width, height: img.height });
  expect(half(d[((HT / 2) * W + W / 2) * 4])).toBeGreaterThan(0.05);
}, T.timeout);
