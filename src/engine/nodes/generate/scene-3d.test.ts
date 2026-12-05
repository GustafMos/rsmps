import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { cubeMesh, textBytes, toObjText } from '../../lib/gen-model-testutil';
import { modelPlacement } from '../../lib/model-render';
import { skinnedStripGlb } from '../../lib/character-testutil';
import { startMesh } from '../../lib/mesh-edit';
import { harness } from '../../testing';
import type { Edge, GraphDoc, Host, ImageValue, ModelValue, NodeInstance } from '../../types';
import scene from './scene-3d.node';

const files = new Map<string, ArrayBuffer>();
const host: Host = {
  assetInfo: (id) => (files.has(id) ? { id, name: id, kind: 'model', width: 0, height: 0, duration: 0, fps: 0, hasAudio: false } : null),
  assetFrame: async () => null,
  assetBytes: async (id) => files.get(id) ?? null,
};
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], host));
const W = 128;
const HT = 96;
const base = createGraph('t');
const proj = { ...base.project, width: W, height: HT, loop: false };

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });
const UNLIT = { shading: 'smooth', colorMode: 'override', cel: false, ambient: 1, specular: 0 };

type Px = { data: Uint8ClampedArray; width: number; height: number; at: (x: number, y: number) => number[] };
async function image(g: GraphDoc, id: string, opts: { seconds?: number } = {}): Promise<Px> {
  const t = await H();
  return t.pixels((await t.evalGraph(g, id, { port: 'image', ...opts })) as ImageValue) as unknown as Px;
}
async function model(g: GraphDoc, id: string, opts: { seconds?: number } = {}): Promise<ModelValue> {
  const t = await H();
  return (await t.evalGraph(g, id, { port: 'model', ...opts })) as ModelValue;
}
const alpha = (px: Px) => {
  const s = new Set<number>();
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) s.add(i);
  return s;
};

it('is a plain-words node: needs models, guide, summary', () => {
  expect(scene.title).toBe('3D Scene');
  expect(scene.inputs.models).toMatchObject({ type: 'model', multi: true, label: '3D Models', addLabel: '+ add model' });
  expect(scene.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(scene.guide!.needs![0].input).toBe('models');
  expect(scene.summary!({} as never, new Set())).toBe('Wire 3D Models in');
  expect(scene.summary!({} as never, new Set(['models']))).toMatch(/wired models/);
});

it('3D Object gives a 3D Model: the cube as a real mesh, placed as the node places it', async () => {
  const g = doc([node('o', 'object-3d', { shape: 'cube', posX: 0.5, posY: 0.25, posZ: -0.5, objectScale: 1.5, rotX: 0, rotY: 0 })], []);
  const m = await model(g, 'o');
  expect(m.kind).toBe('model');
  expect(m.parts).toHaveLength(1);
  const part = m.parts[0];
  expect(part.mesh.triangleCount).toBe(12);
  expect(part.matrix[0]).toBeCloseTo(1.5, 5);
  expect(part.matrix.slice(12, 15).map((v) => +v.toFixed(5))).toEqual([0.5, 0.25, -0.5]);
  expect(part.tint?.mode).toBe('override');
});

it('3D Object with Custom model gives the loaded file with the node\'s fit-to-view matrix; no file = no parts', async () => {
  files.set('cube.obj', textBytes(toObjText(cubeMesh(0.5))));
  const params = { shape: 'custom', model: ['cube.obj'], posX: 0.4, rotX: 10, rotY: 20, objectScale: 0.8 };
  const m = await model(doc([node('o', 'object-3d', params)], []), 'o');
  expect(m.parts).toHaveLength(1);
  const place = modelPlacement(m.parts[0].mesh.bounds, { ...params, autoFit: true, posY: 0, posZ: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 }, { phase: 0 });
  expect(m.parts[0].matrix).toEqual(place.modelM);
  expect((await model(doc([node('o', 'object-3d', { shape: 'custom' })], []), 'o')).parts).toHaveLength(0);
});

it('a 3D Scene draws what the 3D Object draws, in the same place (same camera)', async () => {
  const objParams = { ...UNLIT, shape: 'cube', baseColor: [1, 0, 0, 1], posX: 0.3, posY: 0.1, rotX: 25, rotY: 35 };
  const g = doc(
    [node('cam', 'camera'), node('o', 'object-3d', objParams), node('s', 'scene-3d', { ambient: 1, specular: 0 })],
    [wire(1, 'cam', 'camera', 'o', 'camera'), wire(2, 'cam', 'camera', 's', 'camera'), wire(3, 'o', 'model', 's', 'models')],
  );
  const a = await image(g, 'o');
  const b = await image(g, 's');
  const sa = alpha(a);
  const sb = alpha(b);
  expect(sa.size).toBeGreaterThan(300);
  let both = 0;
  for (const i of sa) if (sb.has(i)) both++;
  expect(both / Math.max(sa.size, sb.size)).toBeGreaterThan(0.93);
  // the colour is the node's colour
  const c = [...sb][Math.floor(sb.size / 2)];
  expect(b.data[c * 4]).toBeGreaterThan(200);
  expect(b.data[c * 4 + 2]).toBeLessThan(40);
});

it('parts hide behind each other by depth, whatever the wiring order', async () => {
  const red = { ...UNLIT, shape: 'cube', baseColor: [1, 0, 0, 1], rotX: 0, rotY: 0, posX: -0.3, posZ: -0.6 }; // nearer the camera (it sits at -z)
  const blue = { ...UNLIT, shape: 'cube', baseColor: [0, 0, 1, 1], rotX: 0, rotY: 0, posX: 0.3, posZ: 0.6 };
  const mk = (order: 'rb' | 'br') =>
    doc(
      [node('r', 'object-3d', red), node('b', 'object-3d', blue), node('s', 'scene-3d', { ambient: 1, specular: 0, cameraType: 'orthographic' })],
      order === 'rb' ? [wire(1, 'r', 'model', 's', 'models'), wire(2, 'b', 'model', 's', 'models')] : [wire(1, 'b', 'model', 's', 'models'), wire(2, 'r', 'model', 's', 'models')],
    );
  const one = await image(mk('rb'), 's');
  const two = await image(mk('br'), 's');
  const mid = (px: Px) => px.at(W / 2, HT / 2);
  // the middle is covered by both: the near (red) cube wins in both orders
  expect(mid(one)[0]).toBeGreaterThan(200);
  expect(mid(one)[2]).toBeLessThan(60);
  expect(mid(two)[0]).toBeGreaterThan(200);
  // where only the far cube is, it is blue; where only the near one is, red
  let blueOnly = 0;
  let redOnly = 0;
  for (let i = 0; i < W * HT; i++) {
    if (one.data[i * 4 + 3] < 200) continue;
    if (one.data[i * 4 + 2] > 200 && one.data[i * 4] < 60) blueOnly++;
    if (one.data[i * 4] > 200 && one.data[i * 4 + 2] < 60) redOnly++;
  }
  expect(blueOnly).toBeGreaterThan(100);
  expect(redOnly).toBeGreaterThan(blueOnly);
  let differing = 0;
  for (let i = 0; i < one.data.length; i++) if (Math.abs(one.data[i] - two.data[i]) > 8) differing++;
  expect(differing).toBeLessThan(40);
});

it('nothing wired is a clear frame; the built-in camera frames all the models', async () => {
  const empty = await image(doc([node('s', 'scene-3d')], []), 's');
  expect(alpha(empty).size).toBe(0);
  const far = doc(
    [node('a', 'object-3d', { shape: 'sphere', posX: -6 }), node('b', 'object-3d', { shape: 'sphere', posX: 6 }), node('s', 'scene-3d')],
    [wire(1, 'a', 'model', 's', 'models'), wire(2, 'b', 'model', 's', 'models')],
  );
  const px = await image(far, 's');
  const xs = [...alpha(px)].map((i) => i % W);
  expect(Math.min(...xs)).toBeGreaterThan(1);
  expect(Math.max(...xs)).toBeLessThan(W - 2);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(W * 0.4);
});

it('3D Character gives its posed mesh, new arrays every time, with the same placement as its picture', async () => {
  const g = doc([node('c', 'character-3d', { posX: 0.5 })], []);
  const a = await model(g, 'c', { seconds: 0 });
  const part = a.parts[0];
  expect(part.mesh.triangleCount).toBeGreaterThan(100);
  expect(part.mesh.liveKey).toBeTruthy();
  const place = modelPlacement(part.mesh.bounds, { autoFit: true, posX: 0.5, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 }, { phase: 0 });
  expect(part.matrix).toEqual(place.modelM);
  const g2 = doc([node('c', 'character-3d', { posX: 0.6 })], []);
  const b = await model(g2, 'c', { seconds: 0.3 });
  expect(b.parts[0].mesh).not.toBe(part.mesh);
  expect(b.parts[0].mesh.positions).not.toBe(part.mesh.positions);
  expect(b.parts[0].mesh.indices).toBe(part.mesh.indices); // what never moves is shared
});

it('a posed character is a new mesh per frame and a 3D Scene draws it next to a cube, hiding correctly', async () => {
  files.set('strip', skinnedStripGlb());
  const g = doc(
    [
      node('cam', 'camera'),
      node('c', 'character-3d', { ...UNLIT, character: ['strip'], baseColor: [0, 1, 0, 1], posX: -0.9 }),
      node('o', 'object-3d', { ...UNLIT, shape: 'cube', baseColor: [1, 0, 0, 1], posX: 0.3, posZ: -0.4, rotX: 0, rotY: 0 }),
      node('s', 'scene-3d', { ambient: 1, specular: 0 }),
    ],
    [wire(1, 'c', 'model', 's', 'models'), wire(2, 'o', 'model', 's', 'models')],
  );
  const px = await image(g, 's', { seconds: 0 });
  let green = 0;
  let red = 0;
  for (let i = 0; i < W * HT; i++) {
    if (px.data[i * 4 + 3] < 200) continue;
    if (px.data[i * 4 + 1] > 200 && px.data[i * 4] < 60) green++;
    if (px.data[i * 4] > 200 && px.data[i * 4 + 1] < 60) red++;
  }
  expect(green).toBeGreaterThan(80);
  expect(red).toBeGreaterThan(80);
  const later = await image(g, 's', { seconds: 0.5 });
  let moved = 0;
  for (let i = 0; i < px.data.length; i++) if (Math.abs(px.data[i] - later.data[i]) > 30) moved++;
  expect(moved).toBeGreaterThan(20); // the character's new pose reached the scene's GPU buffer
});

it('3D Modeler gives its mesh with Smooth applied, placed as drawn', async () => {
  const flat = await model(doc([node('m', 'modeler-3d', { posX: 0.2, objectScale: 2, rotX: 0, rotY: 0 })], []), 'm');
  expect(flat.parts).toHaveLength(1);
  expect(flat.parts[0].mesh.triangleCount).toBe(12);
  expect(flat.parts[0].matrix[0]).toBeCloseTo(2, 5);
  expect(flat.parts[0].matrix[12]).toBeCloseTo(0.2, 5);
  const smooth = await model(doc([node('m', 'modeler-3d', { smooth: 1 })], []), 'm');
  expect(smooth.parts[0].mesh.triangleCount).toBeGreaterThan(flat.parts[0].mesh.triangleCount);
  expect((await model(doc([node('m', 'modeler-3d', { mesh: { v: [], f: [] } })], []), 'm')).parts).toHaveLength(0);
  void startMesh;
});

it('every primitive shape of the 3D Object has a mesh in the 3D Model output', async () => {
  for (const shape of ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'pyramid', 'capsule', 'octahedron', 'plane']) {
    const m = await model(doc([node('o', 'object-3d', { shape })], []), 'o');
    expect(m.parts[0]?.mesh.triangleCount, shape).toBeGreaterThan(5);
  }
});
