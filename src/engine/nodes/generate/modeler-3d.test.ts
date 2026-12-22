import { expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { cameraBasis } from '../../lib/gen-camera';
import { extrudeFaces, faceNormal, startMesh, subdivideFaces, transformVerts } from '../../lib/mesh-edit';
import { savePreview } from '../../lib/util-preview';
import { harness } from '../../testing';
import type { ImageValue, ModelValue } from '../../types';
import modeler, { modelerCamera, modelerWorldMatrix, type ModelerParams } from './modeler-3d.node';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 96, height: 64, fps: 10, duration: 2, loop: true };
type Px = { data: Uint8ClampedArray; width: number; height: number };
const A = (px: Px, x: number, y: number) => px.data[(y * px.width + x) * 4 + 3];
const solid = (px: Px) => {
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 128) n++;
  return n;
};
const same = (a: Px, b: Px) => a.data.every((v, i) => v === b.data[i]);
async function draw(params: Record<string, unknown> = {}, inputs: Record<string, unknown> = {}) {
  const t = await H();
  const out = await t.run('modeler-3d', params, inputs as never, { project });
  return t.pixels(out.image as ImageValue);
}
const defaults = () => Object.fromEntries(Object.entries(modeler.params).map(([k, v]) => [k, (v as { default: unknown }).default])) as unknown as ModelerParams;

it('the default node draws a cube in the middle, transparent around it', async () => {
  const px = await draw();
  expect(solid(px)).toBeGreaterThan(400);
  expect(A(px, 48, 32)).toBe(255);
  expect(A(px, 1, 1)).toBe(0);
  expect(A(px, 94, 62)).toBe(0);
  // about the size of the 3D Object cube
  const o = await (await H()).run('object-3d', {}, {}, { project });
  const op = await (await H()).pixels(o.image as ImageValue);
  expect(solid(px) / solid(op)).toBeGreaterThan(0.6);
  expect(solid(px) / solid(op)).toBeLessThan(1.6);
});

it('is described in plain words and keeps the shape out of the normal inspector', () => {
  expect((modeler.params.mesh.visibleIf as () => boolean)()).toBe(false);
  expect(modeler.title).toBe('3D Modeler');
  expect(modeler.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(modeler.summary!({ ...defaults() } as never)).toBe('6 faces · smooth 0');
  expect(modeler.summary!({ ...defaults(), mesh: { v: [], f: [] }, smooth: 2 } as never)).toBe('no faces · smooth 2');
  expect(modeler.summary!({ ...defaults(), mesh: 'junk' } as never)).toMatch(/no faces/);
});

it('an extruded mesh, smooth 1 and the edge overlay each change the picture', async () => {
  const base = await draw();
  const m = startMesh('cube');
  const top = m.f.findIndex((_, i) => faceNormal(m, i)[1] > 0.99);
  const e = extrudeFaces(m, [top]);
  const mesh = transformVerts(e.mesh, e.verts, (p) => [p[0], p[1] + 0.8, p[2]]);
  const tall = await draw({ mesh });
  expect(same(base, tall)).toBe(false);
  expect(solid(tall)).toBeGreaterThan(solid(base));
  const smooth = await draw({ smooth: 1 });
  expect(same(base, smooth)).toBe(false);
  expect(solid(smooth)).toBeLessThan(solid(base)); // corners rounded off
  const edges = await draw({ wireframe: true, wireColor: [0, 0, 0, 1] });
  await savePreview('modeler-3d', [base, tall, smooth, edges, await draw({ mesh: subdivideFaces(m, [0]).mesh, wireframe: true, smooth: 0 }), await draw({ startShape: 'sphere', mesh: startMesh('sphere'), smooth: 1 })]);
  expect(same(base, edges)).toBe(false);
  // the polygon edges are drawn, not the diagonals: a face centre stays plain
  const flat = await draw({ rotX: 0, rotY: 0, shading: 'flat', wireframe: true, wireColor: [1, 0, 0, 1], cameraType: 'orthographic', scale: 0.5 });
  expect(A(flat, 48, 32)).toBe(255);
  const c = Array.from(flat.data.subarray((32 * 96 + 48) * 4, (32 * 96 + 48) * 4 + 4));
  expect(c[0] < 250 || c[1] > 40).toBe(true); // not a red diagonal through the middle
  // an empty mesh draws nothing
  expect(solid(await draw({ mesh: { v: [], f: [] } }))).toBe(0);
  // cut up faces still draw (n-gon neighbours)
  expect(solid(await draw({ mesh: subdivideFaces(m, [0]).mesh }))).toBeGreaterThan(400);
});

it('a damaged mesh gives a readable error, never a crash', async () => {
  const t = await H();
  for (const mesh of ['junk', null, { v: [1, 2], f: 5 }, 12]) {
    let msg = '';
    try {
      await t.run('modeler-3d', { mesh }, {}, { project });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/could not be read/);
  }
  // faces pointing nowhere are dropped, the rest draws
  expect(solid(await draw({ mesh: { v: startMesh('cube').v, f: [...startMesh('cube').f, [0, 1, 99]] } }))).toBeGreaterThan(400);
  // too many faces after smoothing: readable error
  let big = startMesh('cube');
  for (let i = 0; i < 5; i++) big = subdivideFaces(big, big.f.map((_, k) => k)).mesh;
  let msg = '';
  try {
    await t.run('modeler-3d', { mesh: big, smooth: 3 }, {}, { project });
  } catch (e) {
    msg = (e as Error).message;
  }
  expect(msg).toMatch(/limit/);
});

it('a wired camera is used; the world matrix and camera helpers project vertices to the pixels the render paints', async () => {
  const t = await H();
  let g = createGraph('t');
  g.project = { ...g.project, ...project };
  const o = addNode(g, t.registry, 'modeler-3d', { x: 0, y: 0 }, { rotX: 0, rotY: 0 });
  const c = addNode(o.graph, t.registry, 'camera', { x: 0, y: 0 }, {});
  g = connect(c.graph, t.registry, { node: c.node.id, port: 'camera' }, { node: o.node.id, port: 'camera' });
  const wired = await t.pixels((await t.evalGraph(g, o.node.id, { seconds: 0 })) as ImageValue);
  expect(solid(wired)).toBeGreaterThan(100);
  const own = await draw({ rotX: 0, rotY: 0 });
  expect(same(wired, own)).toBe(false);

  // projection: move the cube to the right, and check its centre lands on a painted pixel and the far left does not
  const p = { ...defaults(), posX: 0.6, rotX: 0, rotY: 0, cameraType: 'orthographic', scale: 0.5 } as ModelerParams;
  const M = modelerWorldMatrix(p, 0);
  const world = [M[12], M[13], M[14]]; // where the mesh origin goes
  expect(world[0]).toBeCloseTo(0.6);
  expect(M[0]).toBeCloseTo(p.objectScale);
  const cam = modelerCamera(p as never, null, 96, 64);
  const b = cameraBasis(cam);
  const d = [world[0] - b.position[0], world[1] - b.position[1], world[2] - b.position[2]];
  const right = d[0] * b.right[0] + d[1] * b.right[1] + d[2] * b.right[2];
  const up = d[0] * b.up[0] + d[1] * b.up[1] + d[2] * b.up[2];
  const short = 64;
  const px = 48 + (right / (cam.orthoSize / 2)) * (short / 2);
  const py = 32 - (up / (cam.orthoSize / 2)) * (short / 2);
  const img = await draw({ posX: 0.6, rotX: 0, rotY: 0, cameraType: 'orthographic', scale: 0.5 });
  expect(A(img, Math.round(px), Math.round(py))).toBe(255);
  expect(A(img, 10, Math.round(py))).toBe(0);
  expect(px).toBeGreaterThan(48);
});

it('a Spin changes the matrix with the loop phase, no Spin does not', () => {
  const p = { ...defaults(), spinY: 1 } as ModelerParams;
  expect(modelerWorldMatrix(p, 0.25)).not.toEqual(modelerWorldMatrix(p, 0));
  expect(modelerWorldMatrix(defaults(), 0.25)).toEqual(modelerWorldMatrix(defaults(), 0));
});

it('Start from Recipe builds the shape from the text until the shape is edited by hand', async () => {
  const cube = await draw();
  const recipe = 'box 1.4 0.4 1 | cut (cyl 0.3 2)';
  const made = await draw({ startShape: 'recipe', recipe });
  expect(same(cube, made)).toBe(false);
  expect(solid(made)).toBeGreaterThan(200);
  expect(modeler.summary!({ ...defaults(), startShape: 'recipe', recipe } as never)).toMatch(/^\d+ faces · smooth 0$/);
  // the recipe is not looked at with another Start from, or once there is a hand edit
  expect(same(cube, await draw({ recipe }))).toBe(true);
  const edited = transformVerts(startMesh('cube'), [0], (p) => [p[0] - 0.5, p[1], p[2]]);
  expect(same(await draw({ mesh: edited }), await draw({ startShape: 'recipe', recipe, mesh: edited }))).toBe(true);
  // Start over writes the untouched cube, so the recipe shows again
  expect(same(made, await draw({ startShape: 'recipe', recipe, mesh: startMesh('cube') }))).toBe(true);
});

it('a broken recipe says what is wrong and shows the plain cube', async () => {
  const broken = { startShape: 'recipe', recipe: 'bxo 1 1 1' };
  expect(modeler.summary!({ ...defaults(), ...broken } as never)).toBe('Recipe: line 1, column 1: unknown word "bxo"');
  expect(same(await draw(), await draw(broken))).toBe(true);
  expect((modeler.params.recipe as { problem: (t: string) => string | null }).problem('box 1 1 1')).toBeNull();
});

it('a recipe node gives its real shape on the 3D Model output, in the recipe’s own units', async () => {
  const t = await H();
  const out = await t.run('modeler-3d', { startShape: 'recipe', recipe: 'box 2 3 4 | at 10 0 0', rotX: 0, rotY: 0, objectScale: 1 }, {}, { project, wants: ['model'] } as never);
  const model = out.model as { parts: { mesh: { bounds: { min: number[]; max: number[] } } }[] } | null;
  expect(model!.parts[0].mesh.bounds).toEqual({ min: [9, -1.5, -2], max: [11, 1.5, 2] });
});

it('its own Color does not tint a wired Material, in the picture or on the 3D Model output', async () => {
  const t = await H();
  const mat = (await t.run('material', { model: 'matte', baseColor: [1, 0, 0, 1] }, {}, { project })).material;
  const blue = await draw({ baseColor: [0, 0, 1, 1] }, { material: mat });
  const green = await draw({ baseColor: [0, 1, 0, 1] }, { material: mat });
  expect(same(blue, green)).toBe(true);
  expect(blue.data[(32 * blue.width + 48) * 4]).toBeGreaterThan(60);
  const out = await t.run('modeler-3d', { baseColor: [0, 0, 1, 0.5] }, { material: mat } as never, { project });
  expect((out.model as ModelValue).parts[0].tint!.color).toEqual([1, 1, 1, 0.5]);
});
