import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import { canPutInScene, putInScene } from '../../lib/scene-setup';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import { framingSphere } from '../../lib/model-render';
import { modelPart } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';
import def from './image-to-3d.node';

const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 128, height: 128, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });

it('has a 3D Model output that is hidden until asked for, and Put in a 3D Scene knows the node', () => {
  expect(def.outputs.model.type).toBe('model');
  expect(def.optionalOutputs).toContain('model');
  expect(def.optionalOutputs).toContain('depth');
  expect(canPutInScene(node('a', 'image-to-3d'))).toBe(true);
});

it('Put in a 3D Scene wires the model into a new scene and moves the picture wire over', T, async () => {
  const t = await H();
  const g = doc([node('i', 'image-to-3d'), node('o', 'output')], [wire(1, 'i', 'image', 'o', 'image')]);
  const r = putInScene(g, t.registry, 'i');
  expect(r.created).toBe(true);
  expect(r.graph.edges.some((e) => e.from.node === 'i' && e.from.port === 'model' && e.to.node === r.sceneId && e.to.port === 'models')).toBe(true);
  expect(r.graph.edges.some((e) => e.from.node === r.sceneId && e.from.port === 'image' && e.to.node === 'o')).toBe(true);
  expect(r.graph.edges.some((e) => e.from.node === 'i' && e.to.node === 'o')).toBe(false);
});

const shape = (t: Awaited<ReturnType<typeof harness>>) =>
  // an L: tall bar on the left, short foot at the bottom right, with a hole - not symmetric either way
  t.fromFn(32, 32, (x, y) => ((x >= 6 && x < 12 && y >= 4 && y < 28) || (x >= 12 && x < 26 && y >= 22 && y < 28) ? (x === 8 && y === 8 ? [0, 0, 0, 0] : [230, 60, 40, 255]) : [0, 0, 0, 0]));

it('the 3D Model output is one part with the picture as live texture', T, async () => {
  const t = await H();
  const out = await t.run('image-to-3d', { depth: 0.4, silhouette: 'blocky' }, { image: shape(t) as never }, { project: proj });
  const m = out.model as ModelValue;
  expect(m.kind).toBe('model');
  expect(m.parts.length).toBe(1);
  const mesh = m.parts[0].mesh;
  expect(mesh.triangleCount).toBeGreaterThan(20);
  expect(mesh.materials[0].texture?.image).toBeTruthy();
  // 32 cells over 2 units: the bar's left edge is at cell 6
  expect(mesh.bounds.min[0]).toBeCloseTo(-1 + (6 / 32) * 2, 3);
  expect(mesh.bounds.max[2] - mesh.bounds.min[2]).toBeCloseTo(0.4, 5);
});

it('the mesh stands where the picture draws the object (move, scale, rotate)', T, async () => {
  const t = await H();
  const src = t.source(shape(t));
  const params = { depth: 0.4, silhouette: 'blocky', posX: 0.25, posY: -0.15, posZ: 0.2, objectScale: 1.3, rotX: 20, rotY: -35, rotZ: 10, ambient: 1, specular: 0, ao: 0, shadows: false };
  const g = doc(
    [node('src', src), node('i', 'image-to-3d', params), node('cam', 'camera', { elevation: 10, distance: 9 }), node('s', 'scene-3d')],
    [wire(1, 'src', 'out', 'i', 'image'), wire(2, 'i', 'model', 's', 'models'), wire(3, 'cam', 'camera', 's', 'camera'), wire(4, 'cam', 'camera', 'i', 'camera')],
  );
  const a = await t.pixels((await t.evalGraph(g, 'i', { port: 'image' })) as ImageValue);
  const b = await t.pixels((await t.evalGraph(g, 's', { port: 'image' })) as ImageValue);
  let both = 0;
  let either = 0;
  let onlyA = 0;
  for (let i = 3; i < a.data.length; i += 4) {
    const pa = a.data[i] > 128;
    const pb = b.data[i] > 128;
    if (pa && pb) both++;
    if (pa || pb) either++;
    if (pa && !pb) onlyA++;
  }
  expect(either).toBeGreaterThan(250);
  // the silhouettes are the same shape in the same place (soft edges and the cell grid allow a thin rim of difference)
  expect(both / either).toBeGreaterThan(0.85);
  expect(onlyA / either).toBeLessThan(0.1);
});

const buildCube = (): ParsedModel => {
  // a flat L-like set of points, off centre, so turning really changes its box
  const positions = new Float32Array([-0.2, -0.9, -0.1, 0.9, -0.9, 0.1, 0.9, -0.5, -0.1, -0.2, 0.9, 0.1, -0.5, 0.9, -0.1, -0.5, -0.9, 0.1]);
  return { positions, normals: new Float32Array(18), uvs: new Float32Array(12), colors: new Uint8Array(0), indices: new Uint32Array([0, 1, 2, 3, 4, 5]), groups: [], materials: [], bounds: { min: [-0.5, -0.9, -0.1], max: [0.9, 0.9, 0.1] }, vertexCount: 6, triangleCount: 2, hasUVs: false, hasColors: false, notes: [] };
};
const PLACE = { autoFit: false, objectScale: 1, posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 } as never as Parameters<typeof modelPart>[1];
it('turning Image to 3D in a 3D Scene does not change how the scene frames the view, so the other object stays put', () => {
  const mesh = buildCube();
  const ball = modelPart(mesh, { ...PLACE, objectScale: 0.5, posX: 1.6, posY: -0.3 }, { phase: 0 });
  const frameFor = (rotY: number) => {
    const star = modelPart(mesh, { ...PLACE, objectScale: 1, rotX: 10, rotY }, { phase: 0 });
    return framingSphere([star, ball]);
  };
  const a = frameFor(0);
  for (const r of [30, 90, 137, 180]) {
    const b = frameFor(r);
    b.centerW.forEach((v, i) => expect(v).toBeCloseTo(a.centerW[i], 9));
    expect(b.radiusW).toBeCloseTo(a.radiusW, 9);
  }
  // the ball's own world matrix never depends on the other object
  expect(modelPart(mesh, { ...PLACE, objectScale: 0.5, posX: 1.6, posY: -0.3 }, { phase: 0 }).matrix).toEqual(ball.matrix);
});

it('the 3D Model has the relief and the same cuts with Depth jumps Cut, and stays flat with Join', T, async () => {
  const t = await H();
  const img = t.solid(64, 64, [200, 200, 200, 255]);
  const depthMap = t.fromFn(64, 64, (x, y) => {
    const v = Math.hypot(x - 31.5, y - 31.5) < 16 ? 255 : 0;
    return [v, v, v, 255];
  });
  const zs = async (jumps: string) => {
    const out = await t.run('image-to-3d', { jumps, relief: 0.6, depth: 0.2, silhouette: 'smooth' }, { image: img as never, depthMap: depthMap as never }, { project: proj });
    const mesh = (out.model as ModelValue).parts[0].mesh;
    return [...new Set(Array.from({ length: mesh.vertexCount }, (_, v) => Math.round(mesh.positions[v * 3 + 2] * 1000) / 1000))].sort((a, b) => a - b);
  };
  expect(await zs('join')).toEqual([-0.1, 0.1]);
  expect(await zs('cut')).toEqual([-0.7, -0.5, -0.1, 0.1]);
});
