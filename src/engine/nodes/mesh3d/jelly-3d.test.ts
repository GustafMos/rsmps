import { beforeEach, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { canSoften, softModel, softOf } from '../../lib/jelly-setup';
import { turnInto } from '../../lib/materials-setup';
import { clearJellyRuns, JellyRun } from '../../lib/jelly/run';
import { modelPart } from '../../lib/model-value';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { subdivideModel } from '../../lib/mesh-ops';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ModelPart, ModelValue, NodeInstance } from '../../types';
import jelly from './jelly-3d.node';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, to: string, tp = 'model'): Edge => ({ id: `e${n}`, from: { node: from, port: 'model' }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, width: 160, height: 160, fps: 24, duration: 8, loop: false }, nodes, edges });
const cube = (id: string, params: Record<string, unknown> = {}) => node(id, 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, ...params });
const one = (params: Record<string, unknown> = {}, obj = cube('o')) => doc([obj, node('j', 'jelly-3d', params)], [wire(1, obj.id, 'j')]);
const at = async (g: GraphDoc, frame: number, id = 'j') => (await (await H()).evalGraph(g, id, { seconds: frame / 24, port: 'model' })) as ModelValue;

beforeEach(() => clearJellyRuns());

const points = (m: ModelValue, part = 0) => Array.from(m.parts[part].mesh.positions);
function extent(P: number[]) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  P.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  return { lo, hi, size: hi.map((v, c) => v - lo[c]) };
}
function volume(p: ModelPart): number {
  const P = p.mesh.positions, I = p.mesh.indices;
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) + P[a + 1] * (P[b + 2] * P[c] - P[b] * P[c + 2]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}

it('explains itself and says what is missing', async () => {
  expect(jelly.title).toBe('Jelly 3D');
  expect(jelly.params.action).toMatchObject({ label: 'Movement', default: 'drop' });
  expect(jelly.inputs.model).toMatchObject({ multi: true, required: true });
  expect(jelly.summary!({ action: 'drop', dropHeight: 0.6 } as never, new Set())).toBe('Wire a 3D Model in');
  expect(jelly.guide!.steps.length).toBeGreaterThanOrEqual(2);
  for (const p of Object.values(jelly.params)) expect((p as { label: string }).label.length).toBeLessThanOrEqual(18);
});

it('starts lifted and whole, is the same every time, and scrubbing equals playing', async () => {
  const g = one();
  const rest = await at(doc([cube('o')], []), 0, 'o');
  const start = await at(g, 0);
  expect(start.parts[0].mesh.positions.length).toBe(rest.parts[0].mesh.positions.length);
  expect(start.parts[0].mesh.indices).toEqual(rest.parts[0].mesh.indices);
  expect(start.parts[0].mesh.uvs).toEqual(rest.parts[0].mesh.uvs);
  const late = points(await at(g, 30)); // jumps ahead
  const early = points(await at(g, 10)); // scrubs back
  clearJellyRuns();
  let played: number[] = [];
  for (let f = 0; f <= 30; f++) {
    const m = points(await at(g, f));
    if (f === 10) expect(m).toEqual(early);
    played = m;
  }
  expect(played).toEqual(late);
});

it('with Loop on starts over at every loop: frame N is exactly frame 0', async () => {
  const plain = one();
  const g = { ...plain, project: { ...plain.project, loop: true, duration: 1 } };
  const p0 = points(await at(g, 0)), p7 = points(await at(g, 7));
  expect(p7).not.toEqual(p0);
  expect(points(await at(g, 24))).toEqual(p0);
  expect(points(await at(g, 31))).toEqual(p7);
});

it('lands without going under the floor, keeps about its volume and comes to rest in about its own shape', async () => {
  const g = one();
  const rest = await at(doc([cube('o')], []), 0, 'o');
  const restPoints = points(rest);
  const M = rest.parts[0].matrix;
  const world = restPoints.map((_, i) => (i % 3 === 0 ? [0, 1, 2].map((c) => M[c] * restPoints[i] + M[4 + c] * restPoints[i + 1] + M[8 + c] * restPoints[i + 2] + M[12 + c]) : [])).flat();
  const floor = extent(world).lo[1];
  const own = volume({ ...rest.parts[0], mesh: { ...rest.parts[0].mesh, positions: Float32Array.from(world) } });
  let under = Infinity, low = 1;
  for (let f = 0; f <= 48; f++) {
    const m = await at(g, f);
    under = Math.min(under, extent(points(m)).lo[1] - floor);
    low = Math.min(low, Math.abs(volume(m.parts[0]) / own));
    expect(Math.abs(volume(m.parts[0]) / own - 1)).toBeLessThan(0.25);
  }
  expect(under).toBeGreaterThan(-0.001);
  expect(low).toBeGreaterThan(0.75);
  const a = points(await at(g, 150)), b = points(await at(g, 156));
  expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThan(0.01);
  const e = extent(a), r = extent(world);
  expect(e.lo[1] - floor).toBeLessThan(0.02);
  e.size.forEach((v, c) => expect(v / r.size[c]).toBeGreaterThan(0.85));
  e.size.forEach((v, c) => expect(v / r.size[c]).toBeLessThan(1.15));
});

it('squashes more the softer it is', async () => {
  const squash = async (softness: number) => {
    const g = one({ softness });
    const tall = extent(points(await at(g, 0))).size[1];
    let least = tall;
    for (let f = 1; f <= 36; f++) least = Math.min(least, extent(points(await at(g, f))).size[1]);
    return 1 - least / tall;
  };
  const [firm, mid, soft] = [await squash(0.1), await squash(0.5), await squash(0.9)];
  console.log(`squash firm ${firm.toFixed(3)} mid ${mid.toFixed(3)} soft ${soft.toFixed(3)}`);
  expect(mid).toBeGreaterThan(firm);
  expect(soft).toBeGreaterThan(mid);
  expect(mid).toBeGreaterThan(0.08);
});

it('held at the base keeps the base still while the top moves, and follows a moved model', async () => {
  const g = one({ action: 'hold', kick: 0.8 });
  const a = points(await at(g, 0)), b = points(await at(g, 4));
  const { lo, size } = extent(a);
  let base = 0, top = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
    if (a[i + 1] < lo[1] + 0.02 * size[1]) base = Math.max(base, d);
    if (a[i + 1] > lo[1] + 0.9 * size[1]) top = Math.max(top, d);
  }
  expect(base).toBeLessThan(1e-4);
  expect(top).toBeGreaterThan(0.05);
  const moving = doc(
    [node('t', 'time'), cube('o'), node('j', 'jelly-3d', { action: 'hold', kick: 0 })],
    [wire(1, 'o', 'j'), { id: 'e2', from: { node: 't', port: 'seconds' }, to: { node: 'o', port: 'posX' } }],
  );
  const x = (m: ModelValue) => { const e = extent(points(m)); return (e.lo[0] + e.hi[0]) / 2; };
  expect(x(await at(moving, 48)) - x(await at(moving, 0))).toBeGreaterThan(1.2);
});

it('keeps two parts with different Materials together, each with its own', async () => {
  const mat = (id: string, model: string) => node(id, 'material', { model });
  const g = doc(
    [mat('m1', 'glass'), mat('m2', 'metal'), cube('a'), cube('b', { posX: 1.05 }), node('j', 'jelly-3d')],
    [
      { id: 'e1', from: { node: 'm1', port: 'material' }, to: { node: 'a', port: 'material' } },
      { id: 'e2', from: { node: 'm2', port: 'material' }, to: { node: 'b', port: 'material' } },
      wire(3, 'a', 'j'),
      wire(4, 'b', 'j'),
    ],
  );
  const gap = (m: ModelValue) => extent(points(m, 1)).lo[0] - extent(points(m, 0)).hi[0];
  const start = await at(g, 0);
  expect(start.parts).toHaveLength(2);
  expect(start.parts.map((p) => p.material?.model)).toEqual(['glass', 'pbr']);
  expect(start.parts[0].mesh.liveKey).not.toBe(start.parts[1].mesh.liveKey);
  for (let f = 0; f <= 60; f += 4) expect(Math.abs(gap(await at(g, f)) - gap(start))).toBeLessThan(0.2);
});

it('lands on a wired model', async () => {
  const table = cube('t', { posY: -2.6, objectScale: 3 });
  const g = doc([cube('o'), table, node('j', 'jelly-3d', { dropHeight: 0.5, floorOn: false })], [wire(1, 'o', 'j'), wire(2, 't', 'j', 'things')]);
  const top = -2.6 + 3 * extent(points(await at(doc([table], []), 0, 't'))).hi[1];
  const e = extent(points(await at(g, 72)));
  expect(e.lo[1]).toBeGreaterThan(top - 0.25);
  expect(e.lo[1]).toBeLessThan(top + 0.25);
});

it('steps a 5,000 point model quickly', () => {
  let mesh = primitiveMesh('sphere')!;
  while (mesh.vertexCount < 5000) mesh = subdivideModel(mesh, 1).model;
  const part = modelPart(mesh, { autoFit: true, posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 } as never, { phase: 0 });
  const run = new JellyRun([part], { drop: true, dropHeight: 0.6, kick: 0, softness: 0.5, wobble: 0.6, floor: 'auto', gravity: 1, detail: 7, fps: 24 });
  for (let i = 0; i < 12; i++) run.jelly.step({ things: null, moves: [null] });
  const t0 = performance.now();
  for (let i = 0; i < 48; i++) run.jelly.step({ things: null, moves: [null] });
  const ms = (performance.now() - t0) / 48;
  console.log(`jelly step: ${mesh.vertexCount} vertices, ${run.jelly.count} particles, ${ms.toFixed(2)} ms a frame`);
  expect(ms).toBeLessThan(40);
});

it('Soft model takes over the model wires, or the picture, once; Turn into works on a Recipe shape', async () => {
  const { registry } = await H();
  const scene = doc([cube('o'), node('s', 'scene-3d')], [wire(1, 'o', 's', 'models')]);
  const r = softModel(scene, registry, 'o');
  const link = (g: GraphDoc, a: string, ap: string, b: string, bp: string) => g.edges.some((e) => e.from.node === a && e.from.port === ap && e.to.node === b && e.to.port === bp);
  expect(r.created).toBe(true);
  expect(link(r.graph, 'o', 'model', r.jellyId, 'model')).toBe(true);
  expect(link(r.graph, r.jellyId, 'model', 's', 'models')).toBe(true);
  expect(link(r.graph, 'o', 'model', 's', 'models')).toBe(false);
  const again = softModel(r.graph, registry, 'o');
  expect(again).toMatchObject({ created: false, jellyId: r.jellyId });
  expect(again.graph).toBe(r.graph);
  expect(softOf(r.graph, 'o')!.id).toBe(r.jellyId);

  const pic = doc([cube('o'), node('out', 'image-out')], [{ id: 'e1', from: { node: 'o', port: 'image' }, to: { node: 'out', port: 'image' } }]);
  const p = softModel(pic, registry, 'o');
  expect(p.shown).toBe(true);
  expect(link(p.graph, p.jellyId, 'image', 'out', 'image')).toBe(true);
  expect(link(p.graph, 'o', 'image', 'out', 'image')).toBe(false);

  const recipe = node('m', 'modeler-3d', { startShape: 'recipe', recipe: 'box 1 1 1' });
  expect(canSoften(recipe, registry)).toBe(true);
  const t = turnInto(doc([recipe], []), registry, 'm', 'sand');
  expect(t.created).toBe(true);
  expect(link(t.graph, 'm', 'model', t.graph.nodes.find((n) => n.type === 'to-points')!.id, 'model')).toBe(true);
});
