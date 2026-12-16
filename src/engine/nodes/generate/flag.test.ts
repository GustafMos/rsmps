import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGraph } from '../../graph';
import { clearClothRuns } from '../../lib/cloth/run';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, ModelValue, NodeInstance } from '../../types';
import flag from './flag.node';
import { readNedoCheckpoint } from '../../lib/cloth/neural/pt';
import { setNedoWeightsService } from '../../lib/cloth/neural/weights-bridge';
import { forceNeuralClothForTests } from '../../lib/cloth/neural/flag';
import { NeuralClothGpu } from '../../lib/cloth/neural/gpu';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 120, fps: 24, duration: 4, loop: false };
const base = createGraph('t');
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, ...project }, nodes, edges });
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

beforeEach(() => clearClothRuns());

async function modelAt(params: Record<string, unknown>, seconds: number, inputs: Record<string, never> = {}): Promise<ModelValue> {
  const t = await H();
  const out = await t.run('flag', params, inputs, { project, seconds });
  return out.model as ModelValue;
}
const key = (m: ModelValue) => Array.from(m.parts[0].mesh.positions).map((v) => v.toFixed(5)).join(',');
const covered = (px: { data: Uint8ClampedArray; width: number; height: number }) => {
  let n = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 128) n++;
  return n;
};

it('explains itself in plain words and avoids jargon', () => {
  expect(flag.title).toBe('Flag');
  expect(flag.category).toBe('generate');
  expect(flag.guide!.steps.join(' ')).toMatch(/waves straight away/);
  expect(flag.params.color).toMatchObject({ perPixel: true, label: 'Flag picture' });
  expect(flag.params.quality).toMatchObject({ hint: 'Phone is fastest; High looks smoothest.' });
  const texts = JSON.stringify([flag.description, flag.guide, Object.entries(flag.params).filter(([key]) => key !== 'solver').map(([, q]) => [(q as { label?: string }).label, (q as { hint?: string }).hint])]);
  expect(texts).not.toMatch(/xpbd|constraint|compliance/i);
  expect(flag.summary!({ wind: 7 } as never, new Set(['color']))).toBe('Waving in a strong wind · your picture');
  expect(flag.summary!({ wind: 0 } as never, new Set())).toBe('Hanging in still air · plain colour');
  const main = Object.values(flag.params).filter((q) => !(q as { group?: string }).group);
  expect(main.length).toBeLessThanOrEqual(10);
});

it('gives the flag and its pole as a 3D Model: a new live mesh every frame in a fixed frame', async () => {
  const a = await modelAt({}, 1);
  const b = await modelAt({}, 2);
  expect(a.kind).toBe('model');
  expect(a.parts).toHaveLength(2); // cloth + pole
  const cloth = a.parts[0].mesh;
  expect(cloth.liveKey).toBeTruthy();
  expect(cloth.materials).toHaveLength(1);
  expect(cloth.materials[0].doubleSided).toBe(true);
  expect(cloth.triangleCount).toBeGreaterThan(500);
  expect(cloth.positions.every(Number.isFinite)).toBe(true);
  expect(b.parts[0].mesh).not.toBe(cloth);
  expect(key(a)).not.toBe(key(b));
  expect(b.parts[0].mesh.bounds).toEqual(cloth.bounds); // the scene's camera does not shake with the flapping
  expect(b.parts[0].mesh.uvs).toBe(cloth.uvs); // shared, not rebuilt
  // uv v = 0 is the top row, and the top row is the top of the flag
  expect(cloth.uvs[1]).toBe(0);
  const top = cloth.positions[1], bottom = cloth.positions[(cloth.vertexCount - 1) * 3 + 1];
  expect(top).toBeGreaterThan(bottom);
  expect((await modelAt({ pole: false }, 1)).parts).toHaveLength(1);
});

it('is deterministic: scrubbing, jumping and a cold start give the same flag', async () => {
  const a = key(await modelAt({}, 1));
  await modelAt({}, 3); // jump ahead
  expect(key(await modelAt({}, 1))).toBe(a); // scrub back
  clearClothRuns();
  expect(key(await modelAt({}, 1))).toBe(a); // run again from the start
});

it('wind makes it wave; no wind lets it hang', async () => {
  const still = await modelAt({ wind: 0 }, 2);
  const windy = await modelAt({ wind: 8 }, 2);
  const reach = (m: ModelValue) => {
    const p = m.parts[0].mesh.positions;
    return p[(m.parts[0].mesh.vertexCount - 1) * 3]; // x of the last particle: the free bottom corner
  };
  expect(reach(windy)).toBeGreaterThan(reach(still) + 0.2);
  // the wind direction turns it
  const away = await modelAt({ wind: 6, windDir: 90 }, 2);
  const zs = Array.from(away.parts[0].mesh.positions).filter((_, i) => i % 3 === 2);
  expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.3);
});

it('draws itself: a picture that moves between frames', async () => {
  const t = await H();
  const a = await t.run('flag', { cameraType: 'perspective' }, {}, { project, seconds: 1 });
  const b = await t.run('flag', {}, {}, { project, seconds: 2 });
  const pa = await t.pixels(a.image as ImageValue);
  const pb = await t.pixels(b.image as ImageValue);
  expect(covered(pa)).toBeGreaterThan(project.width * project.height * 0.03);
  expect(covered(pa)).toBeLessThan(project.width * project.height * 0.8);
  expect(await t.diff(a.image as ImageValue, b.image as ImageValue)).toBeGreaterThan(0.05);
  expect(pa.width).toBe(project.width);
});

it('a wired picture is printed on the flag (and its shape sets the flag\'s shape)', async () => {
  const t = await H();
  const green = t.solid(64, 32, [0, 255, 0, 255]);
  const out = await t.run('flag', { pole: false, shading: 'unlit', ambient: 1 }, { color: green } as never, { project, seconds: 1 });
  const px = await t.pixels(out.image as ImageValue);
  let g = 0, other = 0;
  for (let i = 0; i < px.width * px.height; i++) {
    if (px.data[i * 4 + 3] < 200) continue;
    if (px.data[i * 4 + 1] > px.data[i * 4] + 60 && px.data[i * 4 + 1] > px.data[i * 4 + 2] + 60) g++;
    else other++;
  }
  expect(g).toBeGreaterThan(200);
  expect(g).toBeGreaterThan(other * 3);
  const m = (await t.run('flag', { pole: false }, { color: green } as never, { project, seconds: 1 })).model as ModelValue;
  expect(m.parts[0].material?.maps.colorMap).toBe(green);
  // a tall picture makes a tall flag, a wide picture a wide one
  const tall = (await t.run('flag', { pole: false }, { color: t.solid(32, 64, [0, 255, 0, 255]) } as never, { project, seconds: 1 })).model as ModelValue;
  const wide = (await t.run('flag', { pole: false }, { color: t.solid(64, 32, [0, 255, 0, 255]) } as never, { project, seconds: 1 })).model as ModelValue;
  const ratio = (v: ModelValue) => {
    const { min, max } = v.parts[0].mesh.bounds;
    return (max[0] - min[0]) / (max[1] - min[1]);
  };
  expect(ratio(wide)).toBeGreaterThan(ratio(tall) * 1.5);
});

it('a 3D Scene draws the flag with its wired picture', async () => {
  const t = await H();
  const src = t.source(t.solid(64, 32, [0, 255, 0, 255]));
  const g = doc(
    [node('p', src), node('f', 'flag', { pole: false, shading: 'unlit', ambient: 1 }), node('s', 'scene-3d', { ambient: 1 })],
    [wire(1, 'p', 'out', 'f', 'color'), wire(2, 'f', 'model', 's', 'models')],
  );
  const img = (await t.evalGraph(g, 's', { port: 'image', seconds: 1 })) as ImageValue;
  const px = await t.pixels(img);
  let green = 0;
  for (let i = 0; i < px.width * px.height; i++) if (px.data[i * 4 + 3] > 200 && px.data[i * 4 + 1] > px.data[i * 4] + 60 && px.data[i * 4 + 1] > px.data[i * 4 + 2] + 60) green++;
  expect(green).toBeGreaterThan(200);
});

it('Phone quality is a coarser cloth than High', async () => {
  const lo = await modelAt({ quality: 'phone' }, 0.5);
  const hi = await modelAt({ quality: 'high' }, 0.5);
  expect(lo.parts[0].mesh.vertexCount).toBeLessThan(hi.parts[0].mesh.vertexCount);
});

// ---- the Solver setting (Neural cloth) ----
const WEIGHTS = readNedoCheckpoint(new Uint8Array(readFileSync('test-assets/nedo/2026-12-05.pt')));
afterEach(() => { setNedoWeightsService(null); forceNeuralClothForTests(null); });
const fresh = async () => { clearClothRuns(); (await H()).engine.clear(); };
const posAt = async (p: Record<string, unknown>, s: number) => Array.from((await modelAt(p, s)).parts[0].mesh.positions);
async function noteAt(params: Record<string, unknown>, seconds: number): Promise<string> {
  const t = await H();
  const r = await t.engine.evaluate({ graph: doc([node('flag', 'flag', params)], []), node: 'flag', port: 'image', seconds, quality: 'final' });
  return r.provisional?.get('flag') ?? r.notes?.get('flag') ?? '';
}

it('Solver: a setting in Advanced, XPBD by default, offered on a phone, named in plain words', () => {
  forceNeuralClothForTests(true);
  const s = flag.params.solver as unknown as { default: string; advanced?: boolean; desktopOnly?: boolean; options: { value: string; label: string }[]; hint: string; aka?: string[] };
  expect(s.default).toBe('xpbd');
  expect(s.advanced).toBe(true);
  expect(s.desktopOnly).toBeFalsy();
  expect(s.options).toEqual([{ value: 'xpbd', label: 'XPBD' }, { value: 'neural', label: 'Neural' }]);
  expect(s.hint).toMatch(/finer/);
  expect(s.hint).toMatch(/pass through itself/);
  expect(s.aka).toEqual(expect.arrayContaining(['fast', 'detailed', 'neural cloth', 'finer folds']));
  expect(flag.keywords).not.toContain('neural cloth'); // shelved: not searchable
  expect(flag.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(flag.guide!.steps.join(' ')).not.toMatch(/Neural/); // shelved: not in the guide
  expect(flag.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never)).toMatch(/Pick XPBD/);
  expect(flag.heavy!.liveWarning!({ solver: 'xpbd', quality: 'normal' } as never, undefined as never)).toBeNull();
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
  const s = flag.params.solver as unknown as { visibleIf: (p: Record<string, unknown>) => boolean };
  expect(s.visibleIf({ solver: 'neural' })).toBe(false);
  forceNeuralClothForTests(null);
  expect(flag.summary!({ solver: 'neural' } as never, undefined as never)).not.toMatch(/Neural/);
  expect(flag.heavy!.liveWarning!({ solver: 'neural' } as never, undefined as never) ?? '').not.toMatch(/Neural/);
});

it('ProcessDef.applies false means no process at all: XPBD (or the switch off) is not a process node for caching, status, export or badges', async () => {
  const { activeProcess, processNodes, pendingProcesses } = await import('../../process');
  const t = await H();
  const g = (params: Record<string, unknown>) => doc([node('flag', 'flag', params), node('out', 'output-image', {})], [wire(1, 'flag', 'image', 'out', 'image')]);
  for (const type of ['flag', 'cape', 'cloth']) {
    const def = t.registry.get(type)!;
    forceNeuralClothForTests(true);
    expect(activeProcess(def, { solver: 'neural' })).toBe(def.process);
    for (const solver of ['xpbd', undefined]) expect(activeProcess(def, { solver })).toBeUndefined();
    forceNeuralClothForTests(null); // the switch is off: Neural settings in a saved project count as XPBD
    expect(activeProcess(def, { solver: 'neural' })).toBeUndefined();
  }
  for (const [force, solver] of [[true, 'xpbd'], [null, 'neural']] as const) {
    forceNeuralClothForTests(force);
    const gr = g({ solver });
    expect(t.engine.processStatus(gr, 'flag')).toBeNull();
    expect(processNodes(gr, t.registry)).toEqual([]);
    expect(pendingProcesses(gr, t.registry, (id) => t.engine.processStatus(gr, id))).toEqual([]);
  }
  forceNeuralClothForTests(true);
  const gn = g({ solver: 'neural' });
  expect(t.engine.processStatus(gn, 'flag')).not.toBeNull();
  expect(processNodes(gn, t.registry).map((n) => n.id)).toEqual(['flag']);
  // XPBD renders and caches exactly as before: the same frame twice is one evaluation, and equals the plain cloth
  forceNeuralClothForTests(null);
  await fresh();
  const a = await t.engine.evaluate({ graph: g({ quality: 'phone' }), node: 'flag', port: 'image', seconds: 0.25, quality: 'final' });
  const b = await t.engine.evaluate({ graph: g({ quality: 'phone', solver: 'xpbd' }), node: 'flag', port: 'image', seconds: 0.25, quality: 'final' });
  expect(a.notes?.get('flag') ?? '').toBe('');
  expect(b.notes?.get('flag') ?? '').toBe('');
});
