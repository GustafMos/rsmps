import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

const T = { timeout: 180_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

// a tilted checkered slab over a floor, lit from the side, with a lamp
const doc = (params: Record<string, unknown>, azimuth = 20): GraphDoc => {
  const base = createGraph('t');
  return {
    ...base,
    project: { ...base.project, width: 96, height: 96, loop: false },
    nodes: [
      node('n', 'pattern', { pattern: 'checker' }),
      node('m', 'material', {}),
      node('c', 'object-3d', { shape: 'cube', objectScale: 1.4, rotY: 30, rotX: 10 }),
      node('f', 'object-3d', { shape: 'cube', objectScale: 3, stretchY: 0.03, posY: -1, rotY: 0, rotX: 0 }),
      node('l', 'light-3d', {}),
      node('k', 'camera', { rig: 'orbit', elevation: 25, azimuth, distance: 6, fov: 35 }),
      node('s', 'scene-3d', { shadows: true, specular: 0.8, antialiasing: 'best', ...params }),
    ],
    edges: [wire(1, 'n', 'image', 'm', 'colorMap'), wire(2, 'm', 'material', 'c', 'material'), wire(3, 'c', 'model', 's', 'models'), wire(4, 'f', 'model', 's', 'models'), wire(5, 'l', 'light', 's', 'models'), wire(6, 'k', 'camera', 's', 'camera')],
  };
};
const draw = async (params: Record<string, unknown>, port = 'image', azimuth = 20) => {
  const t = await H();
  const r = await t.engine.evaluate({ graph: doc(params, azimuth), node: 's', port, seconds: 0, item: 0, itemCount: 1, proxy: 1, quality: 'final' });
  expect([...r.errors]).toEqual([]);
  return t.pixels(r.value as ImageValue);
};
const differs = (a: { data: Uint8ClampedArray }, b: { data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) + Math.abs(a.data[i + 3] - b.data[i + 3]) > 12) n++;
  return n;
};
const partly = (p: { data: Uint8ClampedArray }) => p.data.filter((v, i) => i % 4 === 3 && v > 0 && v < 255).length;

it('off changes nothing; each switch changes the picture', async () => {
  const plain = await draw({});
  expect(differs(plain, await draw({ vertexSnap: 0, textureWarp: 0, vertexLight: false, hardPixels: false }))).toBe(0);
  expect(differs(plain, await draw({ vertexSnap: 60 }))).toBeGreaterThan(50);
  expect(differs(plain, await draw({ textureWarp: 1 }))).toBeGreaterThan(50);
  expect(differs(plain, await draw({ vertexLight: true }))).toBeGreaterThan(200);
}, T.timeout);

it('Hard pixels leaves no half-covered pixel, and the depth still covers the snapped picture', async () => {
  expect(partly(await draw({}))).toBeGreaterThan(20);
  const hard = await draw({ hardPixels: true, vertexSnap: 60 });
  expect(partly(hard)).toBe(0);
  const depth = await draw({ hardPixels: true, vertexSnap: 60 }, 'depth');
  let wrong = 0;
  for (let i = 3; i < hard.data.length; i += 4) if (hard.data[i] > 128 !== depth.data[i] > 128) wrong++;
  // (the two look at different places inside the pixel: only outlines may differ)
  expect(wrong).toBeLessThan(96 * 4);
}, T.timeout);

it('with Vertex snap a small camera move leaves corners where they were', async () => {
  const at = async (lines: number) => differs(await draw({ vertexSnap: lines, hardPixels: true, shadows: false }), await draw({ vertexSnap: lines, hardPixels: true, shadows: false }, 'image', 20.15));
  expect(await at(60)).toBeLessThan(await at(0) + 1);
}, T.timeout);

it('Sun disc draws the sun where the light comes from, behind the models', async () => {
  const sky = (params: Record<string, unknown>, azimuth: number) => {
    const g = doc({ ...params, lightElevation: 8, lightAzimuth: azimuth }, 0);
    g.nodes.push(node('o', 'solid', { color: [0.02, 0.03, 0.08, 1] }), node('y', 'sky', { sky: 'own' }));
    g.edges.push(wire(7, 'o', 'image', 'y', 'picture'), wire(8, 'y', 'sky', 's', 'sky'));
    return g;
  };
  const t = await H();
  const at = async (params: Record<string, unknown>, azimuth = 190) => {
    const r = await t.engine.evaluate({ graph: sky(params, azimuth), node: 's', port: 'image', seconds: 0, item: 0, itemCount: 1, proxy: 1, quality: 'final' });
    expect([...r.errors]).toEqual([]);
    return t.pixels(r.value as ImageValue);
  };
  const plain = await at({});
  expect(differs(plain, await at({ sunDisc: 0 }))).toBe(0);
  // ahead of a camera that looks the other way from azimuth 0
  expect(differs(plain, await at({ sunDisc: 6 }))).toBeGreaterThan(20);
}, T.timeout);

it('Sun color: white changes nothing, orange takes blue out of what the sun lights, in every way of lighting', async () => {
  const sum = (p: { data: Uint8ClampedArray }, channel: number) => p.data.reduce((n, v, i) => (i % 4 === channel ? n + v : n), 0);
  for (const scene of [{}, { vertexLight: true }, { raytraced: true, rtViewSamples: 8, rtRenderSamples: 8 }]) {
    const plain = await draw(scene);
    expect(differs(plain, await draw({ ...scene, sunColor: [1, 1, 1, 1] }))).toBe(0);
    const orange = await draw({ ...scene, sunColor: [1, 0.5, 0.2, 1] });
    expect(sum(orange, 2) / sum(plain, 2)).toBeLessThan(0.85);
    expect(sum(orange, 0) / sum(plain, 0)).toBeGreaterThan(0.95);
  }
}, T.timeout);

it('Sun color reaches what a Material shades', async () => {
  const blue = async (model: string, sunColor?: number[]) => {
    const t = await H();
    const g = doc(sunColor ? { sunColor } : {});
    g.nodes.find((n) => n.id === 'm')!.params = { model };
    const r = await t.engine.evaluate({ graph: g, node: 's', port: 'image', seconds: 0, item: 0, itemCount: 1, proxy: 1, quality: 'final' });
    expect([...r.errors]).toEqual([]);
    return (await t.pixels(r.value as ImageValue)).data.reduce((n, v, i) => (i % 4 === 2 ? n + v : n), 0);
  };
  for (const model of ['matte', 'clay', 'soft', 'plastic', 'glass', 'toon', 'physical']) expect(await blue(model, [1, 0.5, 0.2, 1]), model).toBeLessThan(await blue(model));
}, T.timeout);
