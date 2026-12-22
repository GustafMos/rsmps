import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGraph } from '../../graph';
import { clearClothRuns } from '../../lib/cloth/run';
import { obstaclesOf } from '../../lib/cloth/bodies';
import { capsuleDistance } from '../../lib/cloth/vec';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { modelPart } from '../../lib/model-value';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import cloth from './cloth.node';
import { readNedoCheckpoint } from '../../lib/cloth/neural/pt';
import { setNedoWeightsService } from '../../lib/cloth/neural/weights-bridge';
import { forceNeuralClothForTests } from '../../lib/cloth/neural/flag';
import { NeuralClothGpu } from '../../lib/cloth/neural/gpu';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 160, fps: 24, duration: 6, loop: false };
const base = createGraph('t');
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, ...project }, nodes, edges });
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const alone = (params: Record<string, unknown> = {}) => doc([node('cl', 'cloth', params)], []);
const over = (obj: NodeInstance, params: Record<string, unknown> = {}) => doc([obj, node('cl', 'cloth', params)], [wire(1, obj.id, 'model', 'cl', 'models')]);

beforeEach(() => clearClothRuns());

async function modelAt(g: GraphDoc, seconds: number): Promise<ModelValue> {
  const t = await H();
  return (await t.evalGraph(g, 'cl', { seconds, port: 'model' })) as ModelValue;
}
const clothOf = (m: ModelValue) => Array.from(m.parts[m.parts.length - 1].mesh.positions);
const stats = (P: number[]) => {
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < P.length; i += 3) { ymin = Math.min(ymin, P[i]); ymax = Math.max(ymax, P[i]); }
  return { ymin, ymax };
};

it('explains itself in plain words', () => {
  expect(cloth.title).toBe('Cloth');
  expect(cloth.inputs.models).toMatchObject({ type: 'model', multi: true, label: 'Drape over', addLabel: '+ add model' });
  expect(cloth.params.color).toMatchObject({ perPixel: true, label: 'Cloth picture' });
  expect(cloth.params.shape).toMatchObject({ label: 'Shape underneath', default: 'ball', hideWhenWired: 'models' });
  expect(cloth.params.hold).toMatchObject({ label: 'Hold by', default: 'none' });
  expect(cloth.keywords).toEqual(expect.arrayContaining(['cloth', 'tablecloth', 'sheet', 'curtain', 'ghost', 'drape', 'wind', 'fabric']));
  expect(cloth.guide!.steps[0]).toMatch(/falls over a ball straight away/);
  expect(cloth.guide!.seeAlso).toEqual(expect.arrayContaining(['cape', 'flag', 'scene-3d', 'character-3d']));
  const texts = JSON.stringify([cloth.description, cloth.guide, Object.entries(cloth.params).filter(([key]) => key !== 'solver').map(([, q]) => [(q as { label?: string }).label, (q as { hint?: string }).hint])]);
  expect(texts).not.toMatch(/xpbd|constraint|compliance|collider|capsule/i);
  expect(cloth.summary!({ hold: 'none', shape: 'ball', wind: 0 } as never, new Set())).toBe('Cloth falling freely over a ball · still air');
  expect(cloth.summary!({ hold: 'edge', shape: 'ball', wind: 2 } as never, new Set(['models', 'color']))).toBe('Cloth hanging from its top edge over the wired models · a light breeze · your picture');
  expect(Object.values(cloth.params).filter((q) => !(q as { group?: string }).group).length).toBeLessThanOrEqual(10);
});

it('shows a sheet draped over a ball with nothing wired, and the ball is part of the 3D Model', async () => {
  const early = await modelAt(alone(), 0);
  expect(early.parts).toHaveLength(2); // the ball and the cloth
    expect(early.parts.map((q) => q.name)).toEqual(['Ball', 'Cloth']);
  const flat = stats(clothOf(early));
  expect(flat.ymax - flat.ymin).toBeLessThan(0.05); // flat at the start, above the ball
  expect(flat.ymin).toBeGreaterThan(1.3);
  const late = await modelAt(alone(), 3);
  const P = clothOf(late);
  expect(P.every(Number.isFinite)).toBe(true);
  const { ymin, ymax } = stats(P);
  expect(ymin).toBeGreaterThan(-0.02); // on the ground, not under it
  expect(ymax).toBeGreaterThan(1.0); // over the top of the ball (radius 0.5, standing on y = 0)
  expect(ymax).toBeLessThan(1.12);
  let inside = Infinity;
  for (let i = 0; i < P.length; i += 3) inside = Math.min(inside, Math.hypot(P[i], P[i + 1] - 0.5, P[i + 2]) - 0.5);
  expect(inside).toBeGreaterThan(-0.01); // never inside the ball
  const t = await H();
  const px = await t.pixels((await t.evalGraph(alone(), 'cl', { seconds: 3, port: 'image' })) as ImageValue);
  let lit = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 200) lit++;
  expect(lit).toBeGreaterThan(px.width * px.height * 0.05);
});

it('Shape underneath: Box and Nothing; and it is hidden once a model is wired', async () => {
  expect((await modelAt(alone({ shape: 'box' }), 3)).parts).toHaveLength(2);
  const none = await modelAt(alone({ shape: 'none' }), 3);
  expect(none.parts).toHaveLength(1);
  expect(stats(clothOf(none)).ymax).toBeLessThan(0.1); // it lands on the ground
  const { visibleParams } = await import('../../../ui/lib/layout');
  const def = cloth as never;
  expect(visibleParams(def, { shape: 'ball' }, new Set()).map(([k]) => k)).toContain('shape');
  expect(visibleParams(def, { shape: 'ball' }, new Set(['models'])).map(([k]) => k)).not.toContain('shape');
});

it('drapes over a wired model instead of its own ball: a ball under the wire stays out of the sphere, and the shape setting is ignored', async () => {
  const g = over(node('o', 'object-3d', { shape: 'sphere', objectScale: 0.6 }));
  const m = await modelAt(g, 3);
  expect(m.parts).toHaveLength(2); // the wired sphere and the cloth, no built-in ball
    expect(m.parts.map((q) => q.name)).toEqual(['Sphere', 'Cloth']);
  const centre = m.parts[0].matrix.slice(12, 15);
  const r = 0.95 * 0.6;
  const P = clothOf(m);
  let inside = Infinity;
  for (let i = 0; i < P.length; i += 3) inside = Math.min(inside, Math.hypot(P[i] - centre[0], P[i + 1] - centre[1], P[i + 2] - centre[2]) - r);
  expect(inside).toBeGreaterThan(-0.015);
  expect(stats(P).ymax).toBeGreaterThan(centre[1] + r - 0.02);
  expect((await modelAt(over(node('o', 'object-3d', { shape: 'sphere' }), { shape: 'box' }), 1)).parts).toHaveLength(2);
});

it('a character is draped like a ghost sheet: the head is covered and no cloth goes through the body', async () => {
  const m = await modelAt(over(node('c', 'character-3d'), { sheetSize: 2.6, drop: 0.3 }), 3);
  const body = m.parts[0].body!;
  const P = clothOf(m);
  let worst = Infinity;
  for (let i = 0; i < P.length; i += 3) for (const c of body.capsules) worst = Math.min(worst, capsuleDistance([P[i], P[i + 1], P[i + 2]], c.a, c.b, c.radius));
  expect(worst).toBeGreaterThan(-0.015);
  const headTop = Math.max(...body.capsules.map((c) => Math.max(c.a[1], c.b[1]) + c.radius));
  expect(stats(P).ymax, 'the sheet rests on the head').toBeGreaterThan(headTop - 0.02);
});

it('Hold by: top edge hangs like a curtain, four corners stay up like a tent', async () => {
  const curtain = clothOf(await modelAt(alone({ hold: 'edge' }), 3));
  const n = Math.round(Math.sqrt(curtain.length / 3));
  const top = Array.from({ length: n }, (_, i) => curtain[i * 3 + 1]);
  expect(Math.max(...top) - Math.min(...top)).toBeLessThan(1e-4); // the whole top edge is held at one height
  expect(stats(curtain).ymin).toBeLessThan(top[0] - 1); // and the rest hangs down from it
  const tent = clothOf(await modelAt(alone({ hold: 'four', sheetSize: 2.6 }), 3));
  const corners = [0, n - 1, n * (n - 1), n * n - 1].map((k) => tent[k * 3 + 1]);
  expect(Math.max(...corners) - Math.min(...corners)).toBeLessThan(0.03); // held where they started (the start has a tiny ripple)
  expect(corners[0]).toBeGreaterThan(1.3);
  const k = Math.floor((n * n) / 2 + n / 2);
  expect(tent[k * 3 + 1]).toBeLessThan(corners[0] - 0.1); // the middle sags between its corners
});

it('is deterministic: scrubbing, jumping ahead and a cold start give the same cloth; a moving model is fetched at other frames', async () => {
  const g = over(node('o', 'object-3d', { shape: 'cube', objectScale: 0.5 }));
  const a = clothOf(await modelAt(g, 1)).join();
  await modelAt(g, 3);
  expect(clothOf(await modelAt(g, 1)).join()).toBe(a);
  clearClothRuns();
  expect(clothOf(await modelAt(g, 1)).join()).toBe(a);
  const moving = doc([node('time', 'time'), node('o', 'object-3d', { shape: 'sphere', objectScale: 0.4 }), node('cl', 'cloth', { shape: 'none' })], [wire(1, 'time', 'seconds', 'o', 'posX'), wire(2, 'o', 'model', 'cl', 'models')]);
  const m = await modelAt(moving, 2);
  expect(m.parts[0].matrix[12]).toBeGreaterThan(1.5); // the object moved
  expect(clothOf(m).every(Number.isFinite)).toBe(true);
});

it('what the sheet touches: a ball becomes a sphere, a box (under its turn and scale) a box, a character its capsules', () => {
  const place = { autoFit: false, posX: 1, posY: 2, posZ: 3, objectScale: 2, rotX: 0, rotY: 30, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0 };
  const ball = obstaclesOf([modelPart(primitiveMesh('sphere')!, place, { phase: 0 })]);
  expect(ball.colliders).toHaveLength(1);
  expect(ball.colliders[0]).toMatchObject({ kind: 'sphere', center: [1, 2, 3] });
  expect((ball.colliders[0] as { radius: number }).radius).toBeCloseTo(0.95 * 2, 2);
  const cube = obstaclesOf([modelPart(primitiveMesh('cube')!, place, { phase: 0 })]);
  expect(cube.colliders[0].kind).toBe('box');
  const b = cube.colliders[0] as unknown as { center: number[]; half: number[]; rot: number[] };
  expect(b.center).toEqual([1, 2, 3].map((v) => expect.closeTo(v, 4)));
  expect(b.half.map((v) => +v.toFixed(3))).toEqual([1.1, 1.1, 1.1]);
  expect(Math.abs(b.rot[1])).toBeCloseTo(Math.sin(Math.PI / 12), 3); // 30 degrees about y
  expect(cube.min[1]).toBeCloseTo(2 - 1.1, 3); // the ground the things stand on
  expect(cube.max[1]).toBeCloseTo(2 + 1.1, 3);
  const many = Array.from({ length: 40 }, () => modelPart(primitiveMesh('cube')!, place, { phase: 0 }));
  expect(obstaclesOf(many).colliders.length).toBeLessThanOrEqual(23); // room for the ground: at most 24 in all
});

it('quality sets the cost: a sheet over a ball and over a character stays cheap at every quality', async () => {
  const { Cloth } = await import('../../lib/cloth/solver');
  const { drapeColliders, drapeSettings, drapeStart, drapeWind } = await import('../../lib/cloth/drape');
  const caps = Array.from({ length: 17 }, (_, i) => ({ kind: 'capsule' as const, a: [0.1 * (i % 3), 0.1 * i - 0.8, 0] as [number, number, number], b: [0.1 * (i % 3), 0.1 * i - 0.7, 0] as [number, number, number], radius: 0.06 }));
  const ball = [{ kind: 'sphere' as const, center: [0, 0.5, 0] as [number, number, number], radius: 0.5 }];
  const { appendFileSync } = await import('node:fs');
  for (const [q, budget] of [['phone', 2], ['normal', 6], ['high', 18]] as const) {
    for (const [what, things] of [['ball', ball], ['17 capsules', caps]] as const) {
      const spec = { size: 2, hold: 'none' as const, drop: 0.4, fabric: 'cotton' as const, quality: q, fps: 24 };
      const s = drapeSettings(spec);
      const f = drapeStart(s, spec, { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
      const c = new Cloth(s);
      c.reset(f.start, null);
      const frame = { wind: drapeWind(0, 0), colliders: drapeColliders(things, 0) };
      for (let i = 0; i < 20; i++) c.step(frame);
      const t0 = performance.now();
      for (let i = 0; i < 100; i++) c.step(frame);
      const ms = (performance.now() - t0) / 100;
      if (process.env.PERF_LOG) appendFileSync(process.env.PERF_LOG, `cloth ${q} over ${what}: ${ms.toFixed(2)} ms\n`);
      expect(ms).toBeLessThan(budget * 3);
    }
  }
});

// ---- the Solver setting (Neural cloth) ----
const WEIGHTS = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
afterEach(() => { setNedoWeightsService(null); forceNeuralClothForTests(null); });
const fresh = async () => { clearClothRuns(); (await H()).engine.clear(); };
const posAt = async (p: Record<string, unknown>, s: number) => clothOf(await modelAt(alone(p), s));
async function noteAt(params: Record<string, unknown>, seconds: number): Promise<string> {
  const t = await H();
  const r = await t.engine.evaluate({ graph: alone(params), node: 'cl', port: 'image', seconds, quality: 'final' });
  return r.provisional?.get('cl') ?? r.notes?.get('cl') ?? '';
}

it('Solver: a setting in Advanced, XPBD by default, offered on a phone, named in plain words', () => {
  forceNeuralClothForTests(true);
  const s = cloth.params.solver as unknown as { default: string; advanced?: boolean; desktopOnly?: boolean; options: { value: string; label: string }[]; hint: string; aka?: string[] };
  expect(s.default).toBe('xpbd');
  expect(s.advanced).toBe(true);
  expect(s.desktopOnly).toBeFalsy();
  expect(s.options).toEqual([{ value: 'xpbd', label: 'XPBD' }, { value: 'neural', label: 'Neural' }]);
  expect(s.hint).toMatch(/finer/);
  expect(s.hint).toMatch(/pass through itself/);
  expect(s.aka).toEqual(expect.arrayContaining(['fast', 'detailed', 'neural cloth', 'finer folds']));
  expect(cloth.keywords).not.toContain('neural cloth'); // shelved: not searchable
  expect(cloth.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(cloth.guide!.steps.join(' ')).not.toMatch(/Neural/); // shelved: not in the guide
  expect(cloth.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never)).toMatch(/Pick XPBD/);
  expect(cloth.heavy!.liveWarning!({ solver: 'xpbd', quality: 'normal' } as never, undefined as never)).toBeNull();
});

it('Solver: Neural shows exactly the XPBD cloth, and says what to press, until the Cache simulation has stored it; it never steps Neural cloth itself', async () => {
  forceNeuralClothForTests(true);
  const at = 2 / 24;
  const a = await posAt({ quality: 'phone' }, at);
  const asked = { quality: 'phone', solver: 'neural' };
  setNedoWeightsService(null);
  expect(await posAt(asked, at)).toEqual(a);
  expect(await noteAt(asked, at)).toMatch(/needs its model file\. Showing XPBD cloth/);
  await fresh();
  setNedoWeightsService({ ready: async () => false, load: async () => { throw new Error('not downloaded'); } });
  expect(await posAt(asked, at)).toEqual(a);
  expect(await noteAt(asked, at)).toMatch(/Neural needs a 0\.5 MB download/);
  await fresh();
  const load = vi.fn(async () => WEIGHTS);
  setNedoWeightsService({ ready: async () => true, load });
  const steps = [vi.spyOn(NeuralClothGpu.prototype, 'reset'), vi.spyOn(NeuralClothGpu.prototype, 'stepSome'), vi.spyOn(NeuralClothGpu.prototype, 'step')];
  expect(await posAt(asked, at)).toEqual(a); // the XPBD cloth, bit for bit
  expect(await noteAt(asked, at)).toMatch(/^XPBD shown · press Cache simulation \(about /);
  expect(load).not.toHaveBeenCalled(); // not even the weights are read on the picture path
  for (const spy of steps) expect(spy).not.toHaveBeenCalled();
  steps.forEach((spy) => spy.mockRestore());
  expect(await noteAt({ quality: 'phone' }, at)).toBe(''); // XPBD says nothing
}, 180000);

it('Solver shelved: the setting is hidden, and a project saved with Neural runs the normal cloth', async () => {
  const s = cloth.params.solver as unknown as { visibleIf: (p: Record<string, unknown>) => boolean };
  expect(s.visibleIf({ solver: 'neural' })).toBe(false);
  forceNeuralClothForTests(null);
  expect(cloth.summary!({ solver: 'neural' } as never, undefined as never)).not.toMatch(/Neural/);
  expect(cloth.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never) ?? '').not.toMatch(/Neural/);
});
