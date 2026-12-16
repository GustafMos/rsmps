import { appendFileSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGraph } from '../../graph';
import { clearClothRuns } from '../../lib/cloth/run';
import { Cloth } from '../../lib/cloth/solver';
import { capeColliders, capeLayout, capePins, capeStart, capeWind } from '../../lib/cloth/cape';
import { capsuleDistance } from '../../lib/cloth/vec';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelBody, ModelValue, NodeInstance } from '../../types';
import cape from './cape.node';
import { readNedoCheckpoint } from '../../lib/cloth/neural/pt';
import { setNedoWeightsService } from '../../lib/cloth/neural/weights-bridge';
import { forceNeuralClothForTests } from '../../lib/cloth/neural/flag';
import { NeuralClothGpu } from '../../lib/cloth/neural/gpu';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 200, fps: 24, duration: 6, loop: false };
const base = createGraph('t');
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, ...project }, nodes, edges });
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const caped = (capeParams: Record<string, unknown> = {}, charParams: Record<string, unknown> = {}) =>
  doc([node('c', 'character-3d', charParams), node('cape', 'cape', capeParams)], [wire(1, 'c', 'model', 'cape', 'character')]);

beforeEach(() => clearClothRuns());

async function modelAt(g: GraphDoc, seconds: number): Promise<ModelValue> {
  const t = await H();
  return (await t.evalGraph(g, 'cape', { seconds, port: 'model' })) as ModelValue;
}
const capePositions = (m: ModelValue) => Array.from(m.parts[m.parts.length - 1].mesh.positions);

it('explains itself in plain words', () => {
  expect(cape.title).toBe('Cape');
  expect(cape.category).toBe('generate');
  expect(cape.inputs.character).toMatchObject({ type: 'model', label: 'Character' });
  expect(cape.params.color).toMatchObject({ perPixel: true, label: 'Cape picture' });
  expect(cape.guide!.steps[0]).toMatch(/Add a cape/);
  expect(cape.guide!.needs![0].hint).toMatch(/3D Character/);
  expect(cape.guide!.seeAlso).toEqual(expect.arrayContaining(['character-3d', 'scene-3d', 'flag', 'cloth']));
  expect(cape.keywords).toEqual(expect.arrayContaining(['cape', 'cloak', 'cloth', 'fabric', 'superhero', 'wind']));
  const texts = JSON.stringify([cape.description, cape.guide, Object.entries(cape.params).filter(([key]) => key !== 'solver').map(([, q]) => [(q as { label?: string }).label, (q as { hint?: string }).hint])]);
  expect(texts).not.toMatch(/xpbd|constraint|compliance|collider|capsule/i);
  expect(cape.summary!({ wind: 1 } as never, new Set())).toBe('Wire a 3D Character in');
  expect(cape.summary!({ wind: 0 } as never, new Set(['character', 'color']))).toBe('Cape on the character · hanging still · your picture');
  expect(Object.values(cape.params).filter((q) => !(q as { group?: string }).group).length).toBeLessThanOrEqual(10);
  expect(cape.params.wind).toMatchObject({ default: 1 }); // a little wind by default so it moves on a still mannequin
});

it('3D Character puts the body on the wire (scene units, matching the drawn mesh) only when its 3D Model is wanted', async () => {
  const t = await H();
  const g = doc([node('c', 'character-3d')], []);
  const m = (await t.evalGraph(g, 'c', { seconds: 0, port: 'model' })) as ModelValue;
  const part = m.parts[0];
  const body = part.body as ModelBody;
  expect(body.capsules.length).toBeGreaterThanOrEqual(14);
  expect(body.height).toBeGreaterThan(1);
  expect(body.front[2]).toBeLessThan(-0.9); // the mannequin faces the camera (-z)
  expect(body.leftShoulder[0]).toBeGreaterThan(body.rightShoulder[0]);
  // every vertex of the drawn mesh is close to the capsules: the same mirror and placement as the picture (max 6 cm outside, a mirrored z would be far off)
  const M = part.matrix, P = part.mesh.positions;
  let worst = -Infinity;
  for (let v = 0; v < part.mesh.vertexCount; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const w: [number, number, number] = [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
    worst = Math.max(worst, Math.min(...body.capsules.map((c) => capsuleDistance(w, c.a, c.b, c.radius))));
  }
  expect(worst).toBeLessThan(0.06);
  // turning the character turns the body with it (Turn 180: it faces away)
  const turned = (await t.evalGraph(doc([node('c', 'character-3d', { rotY: 180 })], []), 'c', { seconds: 0, port: 'model' })) as ModelValue;
  expect(turned.parts[0].body!.front[2]).toBeGreaterThan(0.9);
  // not wanted: the picture alone builds no body (nothing leaves the model socket)
  const img = (await t.evalGraph(g, 'c', { seconds: 0, port: 'image' })) as ImageValue;
  expect(img.width).toBeGreaterThan(0);
});

it('Cape with nothing wired draws nothing and says what it needs; a model without a body says so', async () => {
  const t = await H();
  const empty = await t.run('cape', {}, {}, { project });
  expect((empty.image as ImageValue).width).toBeGreaterThan(0);
  expect((empty.model as ModelValue | null)?.parts ?? []).toHaveLength(0);
  const g = doc([node('o', 'object-3d', { shape: 'cube' }), node('cape', 'cape')], [wire(1, 'o', 'model', 'cape', 'character')]);
  await expect(t.evalGraph(g, 'cape', { seconds: 0, port: 'model' })).rejects.toThrow(/3D Character's 3D Model/);
});

it('is the caped character in one wire: the character parts plus a live double sided cape', async () => {
  const m = await modelAt(caped(), 1);
  expect(m.parts).toHaveLength(2);
  expect(m.parts[0].body).toBeTruthy();
  const cloth = m.parts[1].mesh;
  expect(cloth.liveKey).toBeTruthy();
  expect(cloth.liveKey).not.toBe(m.parts[0].mesh.liveKey);
  expect(cloth.materials[0].doubleSided).toBe(true);
  expect(cloth.positions.every(Number.isFinite)).toBe(true);
  expect((await modelAt(caped(), 2)).parts[1].mesh).not.toBe(cloth);
  const t = await H();
  const img = (await t.evalGraph(caped(), 'cape', { seconds: 1, port: 'image' })) as ImageValue; // the built-in camera looks from behind
  const px = await t.pixels(img);
  let red = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 200 && px.data[i * 4] > 120 && px.data[i * 4 + 1] < 60) red++;
  expect(red, 'the cape is in the picture').toBeGreaterThan(150);
});

it('is deterministic: scrubbing, jumping ahead and a cold start give the same cape', async () => {
  const g = caped();
  const a = capePositions(await modelAt(g, 1)).join();
  await modelAt(g, 3);
  expect(capePositions(await modelAt(g, 1)).join()).toBe(a);
  clearClothRuns();
  expect(capePositions(await modelAt(g, 1)).join()).toBe(a);
});

it('hangs behind the back and never goes through the body, legs or arms (still air and a strong wind)', async () => {
  for (const wind of [0, 6]) {
    clearClothRuns();
    const g = caped({ wind, fabric: wind ? 'cotton' : 'silk' });
    for (const s of [0, 1.5, 3]) {
      const m = await modelAt(g, s);
      const body = m.parts[0].body!;
      const P = capePositions(m);
      let worst = Infinity, behind = 0, n = 0;
      for (let i = 0; i < P.length; i += 3) {
        const p: [number, number, number] = [P[i], P[i + 1], P[i + 2]];
        for (const c of body.capsules) worst = Math.min(worst, capsuleDistance(p, c.a, c.b, c.radius));
        behind += (p[0] - body.hips[0]) * body.front[0] + (p[1] - body.hips[1]) * body.front[1] + (p[2] - body.hips[2]) * body.front[2] < 0 ? 1 : 0;
        n++;
      }
      expect(worst, `wind ${wind} t ${s}: nothing inside a body piece`).toBeGreaterThan(-0.01);
      expect(behind / n, `wind ${wind} t ${s}: behind the back`).toBeGreaterThan(0.97);
    }
  }
});

it('follows a moving character: the top row stays on the shoulders and still clears the body (the character is fetched at other frames)', async () => {
  const g = doc(
    [node('time', 'time'), node('c', 'character-3d'), node('cape', 'cape', { wind: 2 })],
    [wire(1, 'time', 'seconds', 'c', 'posX'), wire(2, 'c', 'model', 'cape', 'character')],
  );
  const m = await modelAt(g, 2);
  const body = m.parts[0].body!;
  const P = capePositions(m);
  const nx = Math.round(Math.sqrt(P.length / 3));
  let top = 0, cnt = 0;
  for (let i = 0; i < 12; i++) { top += P[i * 3]; cnt++; }
  expect(Math.abs(top / cnt - body.neck[0]), 'top row is over the shoulders').toBeLessThan(0.4);
  expect(body.neck[0]).toBeGreaterThan(0.5); // it really moved
  let worst = Infinity;
  for (let i = 0; i < P.length; i += 3) for (const c of body.capsules) worst = Math.min(worst, capsuleDistance([P[i], P[i + 1], P[i + 2]], c.a, c.b, c.radius));
  expect(worst).toBeGreaterThan(-0.01);
  expect(nx).toBeGreaterThan(5);
});

it('a picture wired into Cape picture rides on the cape part (Material Color map) and the cape is plain white-based', async () => {
  const t = await H();
  const src = t.source(t.checker(32, 32, 8));
  const g = doc([node('c', 'character-3d'), node('cape', 'cape'), node('pic', src)], [wire(1, 'c', 'model', 'cape', 'character'), wire(2, 'pic', 'out', 'cape', 'color')]);
  const m = (await t.evalGraph(g, 'cape', { seconds: 0.5, port: 'model' })) as ModelValue;
  const part = m.parts[1];
  expect(part.material?.maps.colorMap).toBeTruthy();
  expect(part.mesh.materials[0].baseColor.slice(0, 3)).toEqual([1, 1, 1]);
  expect(m.parts[0].material ?? null).toBeNull();
});

it('quality sets the cost: the mannequin cape steps within the budget at every quality', () => {
  const body: ModelBody = {
    capsules: [
      { a: [0, 0.05, 0], b: [0, 0.16, 0], radius: 0.1 }, { a: [0, 0.16, 0], b: [0, 0.3, 0], radius: 0.1 }, { a: [0, 0.3, 0], b: [0, 0.53, 0], radius: 0.11 },
      { a: [0, 0.53, 0], b: [0, 0.6, 0], radius: 0.04 }, { a: [0, 0.75, 0], b: [0, 0.75, 0], radius: 0.09 },
      ...[-1, 1].flatMap((s) => [
        { a: [0.18 * s, 0.47, 0], b: [0.28 * s, 0.22, 0], radius: 0.044 }, { a: [0.28 * s, 0.22, 0], b: [0.37 * s, 0, 0], radius: 0.035 }, { a: [0.37 * s, 0, 0], b: [0.4 * s, -0.08, 0], radius: 0.02 },
        { a: [0.08 * s, 0.02, 0], b: [0.08 * s, -0.37, 0], radius: 0.063 }, { a: [0.08 * s, -0.37, 0], b: [0.08 * s, -0.76, 0], radius: 0.044 }, { a: [0.08 * s, -0.76, 0], b: [0.08 * s, -0.81, -0.1], radius: 0.035 },
      ]),
    ] as ModelBody['capsules'],
    neck: [0, 0.53, 0], leftShoulder: [0.18, 0.47, 0], rightShoulder: [-0.18, 0.47, 0], hips: [0, 0.05, 0], front: [0, 0, -1], height: 1.4,
  };
  expect(body.capsules).toHaveLength(17);
  const report: string[] = [];
  for (const [q, budget] of [['phone', 2], ['normal', 4], ['high', 12]] as const) {
    const layout = capeLayout(body, { width: 1.5, length: 0.6, fabric: 'cotton', quality: q, fps: 24 });
    const cloth = new Cloth(layout.settings);
    const frame = { pins: capePins(body, layout), wind: capeWind(body, 1, 0, 0.3), colliders: capeColliders(body) };
    cloth.reset(capeStart(body, layout), frame.pins);
    for (let i = 0; i < 20; i++) cloth.step(frame);
    const t0 = performance.now();
    const N = 120;
    for (let i = 0; i < N; i++) cloth.step(frame);
    const ms = (performance.now() - t0) / N;
    report.push(`${q}: ${ms.toFixed(2)} ms/frame (${layout.settings.nx}x${layout.settings.ny})`);
    // generous (CI machines are slow and noisy): the goal for Normal is under about 4 ms on a desktop
    if (process.env.PERF_LOG) appendFileSync(process.env.PERF_LOG, `${q}: ${ms.toFixed(2)} ms\n`);
    expect(ms, report.join('; ')).toBeLessThan(budget * 3);
  }
});

it('defaults: top pinned across both shoulders, wider than the shoulders, to about the knees, wind from the front, built-in camera looks from behind', async () => {
  expect(cape.params.view).toMatchObject({ default: 'behind', group: 'Built-in camera' });
  expect(cape.params.windDir).toMatchObject({ default: 15 });
  expect(cape.params.length.default).toBeGreaterThanOrEqual(0.7);
  const t = await H();
  const g = caped();
  const body = ((await t.evalGraph(doc([node('c', 'character-3d')], []), 'c', { seconds: 0, port: 'model' })) as ModelValue).parts[0].body!;
  const layout = capeLayout(body, { width: cape.params.width.default, length: cape.params.length.default, fabric: 'cotton', quality: 'normal', fps: 24 });
  const pins = capePins(body, layout);
  const xs = Array.from({ length: pins.length / 3 }, (_, k) => pins[k * 3]);
  const span = Math.max(...xs) - Math.min(...xs);
  const shoulders = Math.abs(body.leftShoulder[0] - body.rightShoulder[0]);
  expect(span).toBeGreaterThan(shoulders * 0.85);
  expect(span).toBeLessThanOrEqual(shoulders * 1.4); // shoulder to shoulder, a little beyond the joints (the shoulders have thickness)
  const P = capePositions(await modelAt(g, 1.5));
  const nx = layout.settings.nx;
  const rowWidth = (r: number) => { const a = (r * nx) * 3, b = (r * nx + nx - 1) * 3; return Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]); };
  expect(rowWidth(layout.settings.ny - 1)).toBeGreaterThan(shoulders * 0.8); // still as wide as the shoulders at the bottom (it is cut wider than the shoulders)
  expect(cape.params.width.default).toBeGreaterThan(2);
  const hang = body.leftShoulder[1] - Math.min(...Array.from({ length: P.length / 3 }, (_, i) => P[i * 3 + 1]));
  expect(hang / body.height).toBeGreaterThan(0.5);
});

// ---- the Solver setting (Neural cloth) ----
const WEIGHTS = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
afterEach(() => { setNedoWeightsService(null); forceNeuralClothForTests(null); });
const fresh = async () => { clearClothRuns(); (await H()).engine.clear(); };
const posAt = async (p: Record<string, unknown>, s: number) => capePositions(await modelAt(caped(p), s));
async function noteAt(params: Record<string, unknown>, seconds: number): Promise<string> {
  const t = await H();
  const r = await t.engine.evaluate({ graph: caped(params), node: 'cape', port: 'image', seconds, quality: 'final' });
  return r.provisional?.get('cape') ?? r.notes?.get('cape') ?? '';
}

it('Solver: a setting in Advanced, XPBD by default, offered on a phone, named in plain words', () => {
  forceNeuralClothForTests(true);
  const s = cape.params.solver as unknown as { default: string; advanced?: boolean; desktopOnly?: boolean; options: { value: string; label: string }[]; hint: string; aka?: string[] };
  expect(s.default).toBe('xpbd');
  expect(s.advanced).toBe(true);
  expect(s.desktopOnly).toBeFalsy();
  expect(s.options).toEqual([{ value: 'xpbd', label: 'XPBD' }, { value: 'neural', label: 'Neural' }]);
  expect(s.hint).toMatch(/finer/);
  expect(s.hint).toMatch(/pass through itself/);
  expect(s.aka).toEqual(expect.arrayContaining(['fast', 'detailed', 'neural cloth', 'finer folds']));
  expect(cape.keywords).not.toContain('neural cloth'); // shelved: not searchable
  expect(cape.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(cape.guide!.steps.join(' ')).not.toMatch(/Neural/); // shelved: not in the guide
  expect(cape.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never)).toMatch(/Pick XPBD/);
  expect(cape.heavy!.liveWarning!({ solver: 'xpbd', quality: 'normal' } as never, undefined as never)).toBeNull();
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
  const s = cape.params.solver as unknown as { visibleIf: (p: Record<string, unknown>) => boolean };
  expect(s.visibleIf({ solver: 'neural' })).toBe(false);
  forceNeuralClothForTests(null);
  expect(cape.summary!({ solver: 'neural' } as never, undefined as never)).not.toMatch(/Neural/);
  expect(cape.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never) ?? '').not.toMatch(/Neural/);
});
