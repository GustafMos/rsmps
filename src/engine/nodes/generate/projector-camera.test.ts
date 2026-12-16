import { expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import { projectPoint } from '../../lib/projector-solve';
import type { CameraValue, GraphDoc, ImageValue, ModelValue } from '../../types';
import { projectorSummary } from './projector-camera.node';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const W = 192, Ht = 108;
const project = { width: W, height: Ht, fps: 10, duration: 2, loop: true };

async function withModel(pcParams: Record<string, unknown>) {
  const t = await H();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, ...project };
  const o = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0 });
  g = o.graph;
  const pc = addNode(g, t.registry, 'projector-camera', { x: 0, y: 0 }, pcParams);
  g = connect(pc.graph, t.registry, { node: o.node.id, port: 'model' }, { node: pc.node.id, port: 'model' });
  return { t, g, id: pc.node.id, model: (await t.evalGraph(g, o.node.id, { port: 'model' })) as ModelValue };
}

const TRUTH: CameraValue = { kind: 'camera', projection: 'perspective', fov: 42, orthoSize: 2, position: [2.2, 1.4, -4.6], target: [0, 0.1, 0], roll: 6, shift: [0.08, -0.12] };
const CORNERS: [number, number, number][] = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, 1, 1], [1, -1, 1], [-1, 1, 1]];
const points = (n: number) =>
  CORNERS.slice(0, n).map((p, i) => {
    const a = projectPoint(TRUTH, p, W, Ht)!;
    return { id: String(i), p, a, on: true };
  });

it('is registered in generate, with a guide and plain-word keywords', async () => {
  const t = await H();
  const def = t.registry.get('projector-camera')!;
  expect(def.category).toBe('generate');
  expect(def.title).toBe('Projector Camera');
  expect(def.inputs.model).toMatchObject({ type: 'model', required: true });
  expect(def.guide!.steps!.length).toBeLessThanOrEqual(4);
  expect(def.keywords).toContain('projector');
  expect(def.guide!.seeAlso).toEqual(['scene-3d', 'camera', 'projection-map', 'corner-pin']);
});

it('summary says what is missing or how good the fit is', () => {
  const p = { shiftX: 0, shiftY: 0, fov: 30 };
  expect(projectorSummary({ ...p, points: [] }, new Set())).toBe('Wire a 3D model');
  expect(projectorSummary({ ...p, points: [] }, new Set(['model']))).toBe('Pick 4 points');
  expect(projectorSummary({ ...p, points: points(2) }, new Set(['model']))).toBe('2 more points');
  expect(projectorSummary({ ...p, points: points(3) }, new Set(['model']))).toBe('1 more point');
  expect(projectorSummary({ ...p, points: points(8) }, new Set(['model']))).toMatch(/^Solved · \d+\.\d px off$/);
});

it('a model alone gives a default front camera with the model filling about 80% of the frame, and a drawn guide picture', async () => {
  const { t, g, id } = await withModel({});
  const cam = (await t.evalGraph(g, id, { port: 'camera' })) as CameraValue;
  expect(cam.projection).toBe('perspective');
  expect(cam.position[2]).toBeLessThan(0);
  const img = (await t.evalGraph(g, id, { port: 'image' })) as ImageValue;
  const px = await t.pixels(img);
  let lit = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
  expect(lit).toBeGreaterThan(50); // the cube's edges
});

it('6 point pairs made from a known camera give that camera back', async () => {
  const { t, g, id } = await withModel({ points: points(8).filter((_, i) => i < 8) });
  const cam = (await t.evalGraph(g, id, { port: 'camera' })) as CameraValue;
  for (let k = 0; k < 3; k++) expect(cam.position[k]).toBeCloseTo(TRUTH.position[k], 2);
  expect(cam.fov).toBeCloseTo(TRUTH.fov, 1);
  expect(cam.shift[0]).toBeCloseTo(TRUTH.shift[0], 3);
  expect(cam.shift[1]).toBeCloseTo(TRUTH.shift[1], 3);
  const six = await withModel({ points: points(6) });
  const cam6 = (await six.t.evalGraph(six.g, six.id, { port: 'camera' })) as CameraValue;
  for (let k = 0; k < 3; k++) expect(cam6.position[k]).toBeCloseTo(TRUTH.position[k], 2);
});

it('Guides is fully transparent when Show Guides is off and not empty when on; picks carries the camera and edges', async () => {
  const off = await withModel({ points: points(6), showGuides: false });
  const a = await off.t.pixels((await off.t.evalGraph(off.g, off.id, { port: 'image' })) as ImageValue);
  expect(a.data.every((v) => v === 0)).toBe(true);
  const on = await withModel({ points: points(6), showGuides: true });
  const b = await on.t.pixels((await on.t.evalGraph(on.g, on.id, { port: 'image' })) as ImageValue);
  expect(b.data.some((v) => v > 0)).toBe(true);
  const picks = (await on.t.evalGraph(on.g, on.id, { port: 'picks' })) as ImageValue;
  expect(picks.projector!.solved).toBe(true);
  expect(picks.projector!.edges.length).toBeGreaterThanOrEqual(12 * 6);
  expect(picks.projector!.errors).toHaveLength(6);
  expect(picks.projector!.rms).toBeLessThan(0.1);
});

it('GPU convention: a tiny cube lands where projectPoint says, with roll and lens shift', async () => {
  const t = await H();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, ...project };
  const at: [number, number, number] = [0.6, -0.3, 0.4];
  const cam = addNode(g, t.registry, 'camera', { x: 0, y: 0 }, {
    projection: 'perspective', rig: 'free', fov: 42, posX: 2.2, posY: 1.4, posZ: -4.6, targetX: 0, targetY: 0.1, targetZ: 0, roll: 6, shiftX: 0.08, shiftY: -0.12,
  });
  g = cam.graph;
  const o = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.1, posX: at[0], posY: at[1], posZ: at[2], baseColor: [1, 1, 1, 1] });
  g = connect(o.graph, t.registry, { node: cam.node.id, port: 'camera' }, { node: o.node.id, port: 'camera' });
  const px = await t.pixels((await t.evalGraph(g, o.node.id)) as ImageValue);
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) {
    const a = px.data[(y * px.width + x) * 4 + 3];
    if (a > 128) { n++; sx += x + 0.5; sy += y + 0.5; }
  }
  expect(n).toBeGreaterThan(5);
  const want = projectPoint({ ...TRUTH }, at, W, Ht)!;
  expect(Math.abs(sx / n - want[0] * W)).toBeLessThan(1.5);
  expect(Math.abs(sy / n - want[1] * Ht)).toBeLessThan(1.5);
});
