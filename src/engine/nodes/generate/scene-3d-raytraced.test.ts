import { rtPipeline } from '../../lib/raytrace/rt-trace';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { gasPart, liquidPart } from '../../lib/model-value';
import { testAtlas } from '../../lib/raytrace/rt-testutil';
import type { GasLook } from '../../lib/gas/render';

vi.mock('../../lib/gas/render', async (orig) => {
  const m = await orig<typeof import('../../lib/gas/render')>();
  return { ...m, renderGas: vi.fn(m.renderGas) };
});
import * as gasRender from '../../lib/gas/render';
vi.mock('../../lib/liquid/render', async (orig) => {
  const m = await orig<typeof import('../../lib/liquid/render')>();
  return { ...m, renderLiquid: vi.fn(m.renderLiquid) };
});
import * as liquidRender from '../../lib/liquid/render';
import { createGraph } from '../../graph';
import { rtDispose, rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { renderModelPartsFull } from '../../lib/model-render';
import { applyCameraLight } from '../../lib/gen-3d';
import { harness } from '../../testing';
import type { CameraValue, Edge, GraphDoc, Host, ImageValue, ModelPart, ModelValue, NodeInstance } from '../../types';
import type { EvalResult } from '../../engine';
import scene from './scene-3d.node';

const T = { timeout: 300_000 };
// the software card's speed varies from run to run and can trip the "card too slow" refusal, which no test in this file is about
const slowLimit = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slowLimit; });
afterEach(() => rtResetForTests()); // one test's quick asks must not make the next test's first ask look like a moving view
const noHost: Host = { assetInfo: () => null, assetFrame: async () => null };
const phoneHost: Host = { assetInfo: () => null, assetFrame: async () => null, canRaytrace: () => false };
let shared: ReturnType<typeof harness> | null = null;
let phone: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness([], noHost));
const HP = () => (phone ??= harness([], phoneHost));
const base = createGraph('t');
const W = 96;
const HT = 64;
const proj = { ...base.project, width: W, height: HT, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

// a floor, a ball and a box, lit by the sun; the default camera frames them
const floor = node('f', 'object-3d', { shape: 'plane', objectScale: 4, rotX: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1], posY: -0.5 });
const ball = node('b', 'object-3d', { shape: 'sphere', objectScale: 0.8, posX: -0.4, posY: 0, colorMode: 'override', baseColor: [0.9, 0.3, 0.2, 1] });
const doc = (sceneParams: Record<string, unknown>, cam?: Record<string, unknown>): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [floor, ball, node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 40, ...sceneParams }), ...(cam ? [node('k', 'camera', cam)] : [])],
  edges: [wire(1, 'f', 'model', 's', 'models'), wire(2, 'b', 'model', 's', 'models'), ...(cam ? [wire(3, 'k', 'camera', 's', 'camera')] : [])],
});

const QUICK = { raytraced: true, rtViewSamples: 16, rtRenderSamples: 16 };

async function ask(h: Awaited<ReturnType<typeof harness>>, g: GraphDoc, opts: { port?: string; quality?: 'preview' | 'final' } = {}): Promise<{ res: EvalResult; data: Uint8ClampedArray }> {
  const res = await h.engine.evaluate({ graph: g, node: 's', port: opts.port ?? 'image', quality: opts.quality });
  const data = new Uint8ClampedArray((await h.pixels(res.value as ImageValue)).data);
  return { res, data };
}
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.length === b.length && a.every((v, i) => v === b[i]);
const fromHalf = (h: number) => {
  const e = (h >> 10) & 31, m = h & 1023;
  const v = e === 0 ? m * 2 ** -24 : 2 ** (e - 15) * (1 + m / 1024);
  return h & 0x8000 ? -v : v;
};

it('has the tick, the quality choice, the phone flag and a heavy "best"', () => {
  expect(scene.params.raytraced).toMatchObject({ type: 'bool', default: false, group: 'Lighting', desktopOnly: true, label: 'Raytraced' });
  expect(scene.params.rtViewSamples).toMatchObject({ type: 'number', default: 16, min: 1, max: 4096, integer: true, desktopOnly: true, label: 'Viewport samples' });
  expect(scene.params.rtRenderSamples).toMatchObject({ type: 'number', default: 256, min: 1, max: 4096, integer: true, desktopOnly: true, label: 'Render samples' });
  for (const k of ['rtViewSamples', 'rtRenderSamples']) {
    expect((scene.params as any)[k].visibleIf!({ raytraced: true })).toBe(true);
    expect((scene.params as any)[k].visibleIf!({ raytraced: false })).toBe(false);
  }
  expect((scene.params as any).rtQuality.visibleIf!({ raytraced: true })).toBe(false); // the old choice stays only to carry old projects
  for (const k of ['shadows', 'fireShadows', 'specular', 'gloss']) {
    expect((scene.params as any)[k].visibleIf!({ raytraced: true })).toBe(false);
    expect((scene.params as any)[k].visibleIf!({ raytraced: false })).toBe(true);
  }
  expect(scene.params.shadowSoftness.visibleIf!({ shadows: false, raytraced: true })).toBe(true);
  expect(scene.params.shadowSoftness.visibleIf!({ shadows: false, raytraced: false })).toBe(false);
  expect(scene.heavy!.best!({ raytraced: true, rtViewSamples: 16, rtRenderSamples: 256 } as never)).toEqual({ rtViewSamples: 256 });
  expect(scene.heavy!.best!({ raytraced: false } as never)).toEqual({});
  expect(scene.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(scene.summary!({ raytraced: true, rtViewSamples: 16 } as never, new Set(['models']))).toMatch(/raytraced \(16 samples\)/);
  expect(scene.summary!({ raytraced: true, rtQuality: 'good', shadows: true, fireShadows: true } as never, new Set(['models']))).not.toMatch(/shadows/);
});

it('with the tick off the picture is the same bytes as the plain draw (no option)', async () => {
  const h = await H();
  const g = doc({ raytraced: false });
  const { data } = await ask(h, g);
  // the same thing drawn by renderModelPartsFull with no raytraced option at all
  const models = (await h.evalGraph(g, 'f', { port: 'model' })) as ModelValue;
  const ballM = (await h.evalGraph(g, 'b', { port: 'model' })) as ModelValue;
  const parts: ModelPart[] = [...models.parts, ...ballM.parts];
  const defaults = Object.fromEntries(Object.entries(scene.params).map(([k, d]) => [k, (d as { default: unknown }).default]));
  const p = applyCameraLight({ ...defaults, lightElevation: 50, lightAzimuth: 40 } as never, null as never);
  h.gpu.begin('plain');
  const r = await renderModelPartsFull({ gpu: h.gpu.facade(), host: noHost, time: {} as never, item: { index: 0, count: 1 } }, p as never, { width: W, height: HT, unit: 1 }, null, parts, { sky: null, skyBehind: false, shadows: false, shadowSoftness: 0.5, fireShadows: true });
  const plain = new Uint8ClampedArray(await h.gpu.read(r.image, true));
  h.gpu.end();
  expect(same(data, plain)).toBe(true);
}, T.timeout);

it('with the tick on, asked again and again: the normal picture first, then provisional sharpening, then final; then served from the cache with zero renders', async () => {
  await sharpening();
}, T.timeout);

async function sharpening(): Promise<void> {
  const h = await H();
  const g = doc(QUICK);
  const raster = (await ask(h, doc({ raytraced: false }))).data;
  let first = await ask(h, g);
  if (first.res.provisional?.get('s') === 'Raytraced · preparing') {
    // the kernel builds in the background: the normal picture stands in until it is ready
    expect(same(first.data, raster)).toBe(true);
    await rtPipeline(h.gpu.facade());
    first = await ask(h, g);
  }
  expect(first.res.provisional?.get('s')).toBe('Raytraced · starting');
  expect(same(first.data, raster)).toBe(true); // the normal picture
  const notes: string[] = [];
  let last = first;
  for (let i = 0; i < 120; i++) {
    last = await ask(h, g);
    const n = last.res.provisional?.get('s');
    if (!n) break;
    notes.push(n);
    // a slow card can still be in the first pass for a few asks (asks stop between tile groups)
    expect(n).toMatch(/^Raytraced · (starting|\d+ of 16)$/);
  }
  expect(last.res.provisional).toBeUndefined();
  expect(last.res.notes?.get('s')).toMatch(/^Raytraced · done · \d+ samples/);
  expect(same(last.data, raster)).toBe(false); // the traced picture
  const again = await ask(h, g);
  expect(again.res.timings.has('s')).toBe(false); // from the cache: nothing rendered
  expect(again.res.notes?.get('s')).toMatch(/^Raytraced · done · \d+ samples/); // a cached node keeps its note
  expect(same(again.data, last.data)).toBe(true);
  // the final quality (an export) makes exactly the same bytes in one call
  h.engine.clear();
  const exact = await ask(h, g, { quality: 'final' });
  expect(exact.res.provisional).toBeUndefined();
  expect(same(exact.data, last.data)).toBe(true);
  // unticking removes the note on the next render
  const off = await ask(h, doc({ raytraced: false }));
  expect(off.res.notes?.get('s')).toBeUndefined();
}

it('where the device cannot raytrace (a phone) the normal picture is drawn with the phone note', async () => {
  const h = await HP();
  const raster = (await ask(h, doc({ raytraced: false }))).data;
  const r = await ask(h, doc(QUICK));
  expect(same(r.data, raster)).toBe(true);
  expect(r.res.provisional).toBeUndefined();
  expect(r.res.notes?.get('s')).toBe('Raytraced pictures are made on a computer. Showing the normal picture.');
}, T.timeout);

for (const [name, cam] of [
  ['a perspective camera with shift and roll', { rig: 'orbit', elevation: 25, azimuth: 30, distance: 7, shiftX: 0.1, shiftY: -0.05, roll: 8 }],
  ['an orthographic camera', { rig: 'orbit', projection: 'orthographic', orthoSize: 4, elevation: 25, azimuth: 30, distance: 8 }],
] as [string, Record<string, unknown>][]) {
  it(`the traced depth matches the raster depth for ${name}`, async () => {
    const h = await H();
    const a = await h.engine.evaluate({ graph: doc({ raytraced: false }, cam), node: 's', port: 'depth' });
    const ra = new Uint16Array(await h.gpu.readFloat(a.value as ImageValue));
    const b = await h.engine.evaluate({ graph: doc(QUICK, cam), node: 's', port: 'depth', quality: 'final' });
    const tb = new Uint16Array(await h.gpu.readFloat(b.value as ImageValue));
    let both = 0, masks = 0, off = 0;
    for (let i = 0; i < W * HT; i++) {
      const hitA = fromHalf(ra[i * 4 + 3]) > 0.5, hitB = fromHalf(tb[i * 4 + 3]) > 0.5;
      if (hitA !== hitB) masks++;
      if (hitA && hitB) {
        both++;
        const da = fromHalf(ra[i * 4]), db = fromHalf(tb[i * 4]);
        if (Math.abs(da - db) > 0.01 * da) off++;
      }
    }
    if (process.env.RT_DEBUG) for (const x of [10, 30, 48, 60, 80]) { const i = (32 * W + x) * 4; console.log('DEPTH', name, x, fromHalf(ra[i]), fromHalf(ra[i + 3]), fromHalf(tb[i]), fromHalf(tb[i + 3])); }
    expect(both).toBeGreaterThan(W * HT * 0.3);
    expect(masks / (W * HT)).toBeLessThan(0.01);
    expect(off / both).toBeLessThan(0.01);
  }, T.timeout);
}

it('rtDispose leaves nothing of the raytracer on the card', async () => {
  const h = await H();
  await ask(h, doc(QUICK, { rig: 'orbit', elevation: 20, azimuth: 10, distance: 6 }), { quality: 'final' });
  const inRt = () => Object.entries(h.gpu.stats().categories).filter(([k, v]) => /raytrace/.test(k) && v.count > 0);
  expect(inRt().length).toBeGreaterThan(0);
  rtDispose(h.gpu.facade());
  expect(inRt()).toEqual([]);
}, T.timeout);

void ({} as CameraValue);

it('Ground shadow with Raytraced: no "cannot draw" note, a traced picture, a shadow (alpha) on the invisible floor under the model; Ground "Shadow softness" is hidden while Raytraced', async () => {
  const gs = (scene.params as any).groundSoftness;
  expect(gs.visibleIf({ groundShadow: true, raytraced: false })).toBe(true);
  expect(gs.visibleIf({ groundShadow: true, raytraced: true })).toBe(false);
  expect(gs.hint).toMatch(/With Raytraced: Shadow softness under Lighting sets it\./);
  const h = await H();
  const only = (sceneParams: Record<string, unknown>): GraphDoc => ({
    ...base,
    project: proj,
    nodes: [ball, node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 40, ...sceneParams })],
    edges: [wire(2, 'b', 'model', 's', 'models')],
  });
  const g = only({ ...QUICK, groundShadow: true, groundStrength: 1 });
  let last = await ask(h, g);
  for (let i = 0; i < 120 && last.res.provisional; i++) last = await ask(h, g);
  expect(last.res.notes?.get('s')).toMatch(/^Raytraced · done · \d+ samples/);
  const plain = await ask(h, only(QUICK));
  let withGround = 0, withoutGround = 0;
  for (let i = 3; i < last.data.length; i += 4) { if (last.data[i] > 0) withGround++; if (plain.data[i] > 0) withoutGround++; }
  expect(withGround).toBeGreaterThan(withoutGround);
}, T.timeout);

// ---------------------------------------------------------------- step 2, brief G: mixed looks, fire and fog
const gcam = node('k', 'camera', { rig: 'orbit', elevation: 30, azimuth: 0, distance: 6, targetY: -0.2 });
const gfloor = node('f', 'object-3d', { shape: 'plane', objectScale: 6, rotX: 0, colorMode: 'override', baseColor: [0.8, 0.8, 0.8, 1], posY: -0.5 });
const gball = (look: string | null, p: Record<string, unknown> = {}): NodeInstance[] => [
  node('b', 'object-3d', { shape: 'sphere', objectScale: 0.9, posX: 0, posY: 0, posZ: 0, colorMode: 'override', baseColor: [0.9, 0.3, 0.2, 1], ...p }),
  ...(look ? [node('m', 'material', { model: look, baseColor: [0.9, 0.3, 0.2, 1] })] : []),
];
function gdoc(parts: NodeInstance[], extra: Edge[] = [], sceneP: Record<string, unknown> = {}, withFloor = true): GraphDoc {
  const models = parts.filter((n) => n.type === 'object-3d' || n.type === 'fog-3d' || n.type === 'smoke-fire-3d');
  const nodes = [gcam, ...(withFloor ? [gfloor] : []), ...parts, node('s', 'scene-3d', { lightElevation: 50, lightAzimuth: 40, ...QUICK, ...sceneP })];
  const edges: Edge[] = [wire(1, 'k', 'camera', 's', 'camera'), ...(withFloor ? [wire(2, 'f', 'model', 's', 'models')] : [])];
  models.forEach((n, i) => edges.push(wire(10 + i, n.id, 'model', 's', 'models')));
  if (parts.some((n) => n.id === 'm')) edges.push(wire(30, 'm', 'material', 'b', 'material'));
  return { ...base, project: { ...proj, width: W, height: HT }, nodes, edges: [...edges, ...extra] };
}
const final = (h: Awaited<ReturnType<typeof harness>>, g: GraphDoc, port = 'image') => ask(h, g, { quality: 'final', port });
const px = (d: Uint8ClampedArray, i: number) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]];

it('a Toon ball in a raytraced scene: no note, its own look on top, the floor traced, a traced shadow, hidden behind a traced box', async () => {
  const h = await H();
  const toon = await final(h, gdoc(gball('toon')));
  expect(toon.res.notes?.get('s')).toBeUndefined();
  // the ball's own picture alone (no floor, raster) = what the overlay must show
  const alone = await ask(h, gdoc(gball('toon'), [], { raytraced: false }, false));
  let n = 0, sum = 0;
  for (let i = 0; i < W * HT; i++) {
    if (alone.data[i * 4 + 3] < 250) continue;
    n++;
    for (let c = 0; c < 3; c++) sum += Math.abs(alone.data[i * 4 + c] - toon.data[i * 4 + c]) / 255;
  }
  expect(n).toBeGreaterThan(100);
  expect(sum / (n * 3)).toBeLessThan(0.02);
  // the floor and its shadow are traced: compared with the same scene without the ball, pixels beside the ball are darker (the ball's matte twin casts a shadow)
  const bare = await final(h, gdoc([]));
  const raster = await ask(h, gdoc(gball('toon'), [], { raytraced: false }));
  expect(same(toon.data, raster.data)).toBe(false);
  let shadowed = 0;
  for (let i = 0; i < W * HT; i++) {
    if (alone.data[i * 4 + 3] >= 250) continue;
    const a = px(toon.data, i), b = px(bare.data, i);
    if (b[3] > 250 && a[0] + a[1] + a[2] < b[0] + b[1] + b[2] - 30) shadowed++;
  }
  expect(shadowed).toBeGreaterThan(10);
  // hidden behind a traced box that is nearer the camera (the camera looks from -z): the box shows where the box is
  const box = node('x', 'object-3d', { shape: 'cube', objectScale: 1.6, posZ: -1.5, posY: 0, colorMode: 'override', baseColor: [0.2, 0.4, 0.9, 1] });
  const hidden = await final(h, gdoc([...gball('toon', { posZ: 1 }), box]));
  const boxOnly = await final(h, gdoc([box]));
  const mid = (HT >> 1) * W + (W >> 1);
  const a = px(hidden.data, mid), b = px(boxOnly.data, mid);
  expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeLessThan(40);
}, T.timeout);

it('a Hologram ball casts no traced shadow, and the depth picture holds the nearer of the traced and drawn-on-top surfaces', async () => {
  const h = await H();
  const holo = await final(h, gdoc(gball('hologram')));
  expect(holo.res.notes?.get('s')).toBeUndefined();
  const bare = await final(h, gdoc([]));
  const alone = await ask(h, gdoc(gball('hologram'), [], { raytraced: false }, false));
  let darker = 0;
  for (let i = 0; i < W * HT; i++) {
    if (alone.data[i * 4 + 3] > 0) continue; // outside the hologram
    const a = px(holo.data, i), b = px(bare.data, i);
    if (a[0] + a[1] + a[2] < b[0] + b[1] + b[2] - 12) darker++;
  }
  expect(darker).toBeLessThan(6);
  // depth: a toon ball (drawn on top) and the same ball as a plain matte ball (traced) give the same depth picture
  const dToon = await final(h, gdoc(gball('toon')), 'depth');
  const dPlain = await final(h, gdoc(gball(null)), 'depth');
  const rt = new Uint16Array(await h.gpu.readFloat(dToon.res.value as ImageValue));
  const rp = new Uint16Array(await h.gpu.readFloat(dPlain.res.value as ImageValue));
  let both = 0, off = 0;
  for (let i = 0; i < W * HT; i++) {
    if (fromHalf(rt[i * 4 + 3]) > 0.5 && fromHalf(rp[i * 4 + 3]) > 0.5) {
      both++;
      if (Math.abs(fromHalf(rt[i * 4]) - fromHalf(rp[i * 4])) > 0.03 * fromHalf(rp[i * 4])) off++;
    }
  }
  expect(both).toBeGreaterThan(W * HT * 0.3);
  expect(off / both).toBeLessThan(0.03);
}, T.timeout);

it('fog in a raytraced scene: no note, far pixels are fogged', async () => {
  const h = await H();
  const fog = node('g', 'fog-3d', { density: 2 });
  const fogged = await final(h, gdoc([...gball(null), fog]));
  const clear = await final(h, gdoc(gball(null)));
  expect(fogged.res.notes?.get('s')).toBeUndefined();
  let changed = 0;
  for (let y = 0; y < HT / 3; y++) for (let x = 0; x < W; x++) {
    const a = px(fogged.data, y * W + x), b = px(clear.data, y * W + x);
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 15) changed++;
  }
  expect(changed).toBeGreaterThan((W * HT) / 3 / 4);
}, T.timeout);

it('a fire lights the raytraced floor; with "Lights the scene" off it does not', async () => {
  const h = await H();
  const mk = (lights: boolean) => gdoc([...gball(null, { posX: 1.6, objectScale: 0.5 }), node('fi', 'smoke-fire-3d', { look: 'campfire', lightsScene: lights })], [], { ambient: 0.15 });
  const on = await h.engine.evaluate({ graph: mk(true), node: 's', port: 'image', quality: 'final', seconds: 1.2 });
  const off = await h.engine.evaluate({ graph: mk(false), node: 's', port: 'image', quality: 'final', seconds: 1.2 });
  expect(on.notes?.get('s')).toBeUndefined();
  const a = new Uint8ClampedArray((await h.pixels(on.value as ImageValue)).data);
  const b = new Uint8ClampedArray((await h.pixels(off.value as ImageValue)).data);
  let brighter = 0, darker = 0;
  for (let i = 0; i < W * HT; i++) {
    const d = a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2] - (b[i * 4] + b[i * 4 + 1] + b[i * 4 + 2]);
    if (d > 15) brighter++;
    else if (d < -40) darker++; // the flames themselves are drawn in both
  }
  expect(brighter).toBeGreaterThan(30);
  expect(brighter).toBeGreaterThan(darker);
}, T.timeout);

// ---------------------------------------------------------------- step 3, brief I: traced smoke and fire
const SMOKE_LOOK: GasLook = { smoke: [0.2, 0.2, 0.2], sigma: 4, flameGain: 0, fireSigma: 0, detail: 0, ambient: 0.3, exposure: 1, flame: [[0.6, 0.05, 0], [1, 0.3, 0.02], [1, 0.65, 0.15], [1, 0.9, 0.7]] };
interface Box { lo?: [number, number, number]; hi?: [number, number, number]; sigma?: number; temp?: number; smoke?: [number, number, number] }
const renderGasSpy = gasRender.renderGas as unknown as ReturnType<typeof vi.fn>;

/** Draw the floor and the given hand-made smoke boxes (a 16-cell atlas of density 1) with renderModelPartsFull, as the 3D Scene does. */
async function drawGas(h: Awaited<ReturnType<typeof harness>>, boxes: Box[], o: { raytraced: boolean; final?: boolean; host?: Host; ball?: boolean; notes?: string[] } = { raytraced: true, final: true }) {
  const g = gdoc(o.ball ? gball(null) : [], [], { raytraced: o.raytraced });
  const camera = (await h.evalGraph(g, 'k', { port: 'camera' })) as never;
  const floorM = (await h.evalGraph(g, 'f', { port: 'model' })) as ModelValue;
  const ballM = o.ball ? ((await h.evalGraph(g, 'b', { port: 'model' })) as ModelValue) : null;
  const defaults = Object.fromEntries(Object.entries(scene.params).map(([k, d]) => [k, (d as { default: unknown }).default]));
  const p = { ...(applyCameraLight({ ...defaults } as never, camera) as object), lightElevation: 80, lightAzimuth: 40, ambient: 0.1 };
  h.gpu.begin('gas');
  const gpu = h.gpu.facade();
  const parts: ModelPart[] = [...floorM.parts, ...(ballM?.parts ?? [])];
  for (const b of boxes) {
    const a = testAtlas(gpu, 16, () => [1, b.temp ?? 0]);
    parts.push(gasPart({ atlas: a.gasAtlas.image, cols: a.cols, nx: 16, ny: 16, nz: 16, lo: b.lo ?? [-1, -0.2, -1], hi: b.hi ?? [1, 1.2, 1], look: { ...SMOKE_LOOK, smoke: b.smoke ?? SMOKE_LOOK.smoke, sigma: b.sigma ?? 4 }, time: 0, maxSteps: 16 }));
  }
  renderGasSpy.mockClear();
  const ctx = { gpu, host: o.host ?? noHost, time: {} as never, item: { index: 0, count: 1 }, quality: o.final === false ? undefined : ('final' as const), note: (t: string) => o.notes?.push(t), provisional: () => undefined };
  const r = await renderModelPartsFull(ctx, p as never, { width: W, height: HT, unit: 1 }, camera, parts, { sky: null, skyBehind: false, shadows: false, shadowSoftness: 0.5, fireShadows: true, raytraced: o.raytraced, rtPasses: 24 });
  const data = new Uint8ClampedArray(await h.gpu.read(r.image, true));
  h.gpu.end();
  return { data, gasCalls: renderGasSpy.mock.calls.map((c) => (c[1] as { lo: number[]; hi: number[] })) };
}
const lum = (d: Uint8ClampedArray, i: number) => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];

it('traced smoke casts a shadow on the floor, shows itself, and is marched only once', async () => {
  const h = await H();
  const notes: string[] = [];
  // a block floating well above the floor: its shadow falls on floor the camera can see
  const block: Box = { lo: [-0.5, 0.8, -0.5], hi: [0.5, 1.4, 0.5] };
  const withSmoke = await drawGas(h, [block], { raytraced: true, final: true, notes });
  const none = await drawGas(h, [{ ...block, sigma: 0 }]);
  expect(notes).toEqual([]); // no note
  expect(withSmoke.gasCalls.length).toBe(0); // not drawn a second time on top
  expect(none.gasCalls.length).toBe(0);
  let darker = 0, changed = 0;
  for (let i = 0; i < W * HT; i++) {
    const a = lum(withSmoke.data, i), b = lum(none.data, i);
    if (Math.abs(a - b) > 20) changed++;
    if (b > 120 && a < b * 0.7) darker++;
  }
  expect(changed).toBeGreaterThan(80); // the smoke shows
  expect(darker).toBeGreaterThan(40); // the floor under it is at least 30 % darker
}, T.timeout);

it('five smoke boxes: the tracer draws the four biggest and renderGas marches the smallest', async () => {
  const h = await H();
  const boxes: Box[] = [1.0, 0.9, 0.8, 0.7, 0.5].map((s, i) => ({ lo: [-2 + i * 0.1, 0, -0.5] as [number, number, number], hi: [-2 + i * 0.1 + s, s, -0.5 + s] as [number, number, number], sigma: 1 }));
  const r = await drawGas(h, boxes);
  expect(r.gasCalls.length).toBe(1);
  expect(r.gasCalls[0].hi[1]).toBeCloseTo(0.5, 5);
}, T.timeout);

it('the first ask and a phone still show the smoke the normal way; with the tick off every box is marched', async () => {
  const h = await H();
  const first = await drawGas(h, [{}], { raytraced: true, final: false });
  expect(first.gasCalls.length).toBe(1);
  const off = await drawGas(h, [{}], { raytraced: false });
  expect(off.gasCalls.length).toBe(1);
  const notes: string[] = [];
  const hp = await HP();
  const phone = await drawGas(hp, [{}], { raytraced: true, final: true, host: phoneHost, notes });
  expect(phone.gasCalls.length).toBe(1);
  expect(notes.join(' ')).toMatch(/computer/);
  expect(same(phone.data, off.data)).toBe(true);
}, T.timeout);

// ---------------------------------------------------------------- step 3, brief J: traced liquid
const renderLiquidSpy = liquidRender.renderLiquid as unknown as ReturnType<typeof vi.fn>;

/** Draw the floor and a small hand-made liquid (200 seeded particles) with renderModelPartsFull, as the 3D Scene does; with the picture's Depth. */
async function drawLiquid(h: Awaited<ReturnType<typeof harness>>, o: { liquid: boolean; raytraced: boolean; final?: boolean; host?: Host; notes?: string[]; look?: string }) {
  const g = gdoc([], [], { raytraced: o.raytraced });
  const camera = (await h.evalGraph(g, 'k', { port: 'camera' })) as never;
  const floorM = (await h.evalGraph(g, 'f', { port: 'model' })) as ModelValue;
  const defaults = Object.fromEntries(Object.entries(scene.params).map(([k, d]) => [k, (d as { default: unknown }).default]));
  const p = { ...(applyCameraLight({ ...defaults } as never, camera) as object), lightElevation: 60, lightAzimuth: 40, ambient: 0.2 };
  h.gpu.begin('liquid');
  const gpu = h.gpu.facade();
  const parts: ModelPart[] = [...floorM.parts];
  if (o.liquid) {
    let st = 11;
    const rnd = () => ((st = (Math.imul(st, 1664525) + 1013904223) >>> 0) / 4294967296);
    const pos = new Float32Array(200 * 3);
    for (let i = 0; i < 200; i++) {
      // a ball of radius 0.4, by rejection
      let x = 0, y = 0, z = 0;
      do { x = rnd() * 0.8 - 0.4; y = rnd() * 0.8 - 0.4; z = rnd() * 0.8 - 0.4; } while (Math.hypot(x, y, z) > 0.4);
      pos.set([x, y, z], i * 3);
    }
    parts.push(liquidPart({ positions: pos, spacing: 0.11, look: liquidRender.LIQUID_LOOKS[o.look ?? 'water'], box: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] } }, [0, 0.5, 0]));
  }
  renderLiquidSpy.mockClear();
  const ctx = { gpu, host: o.host ?? noHost, time: {} as never, item: { index: 0, count: 1 }, quality: o.final === false ? undefined : ('final' as const), note: (t: string) => o.notes?.push(t), provisional: () => undefined };
  const r = await renderModelPartsFull(ctx, p as never, { width: W, height: HT, unit: 1 }, camera, parts, { sky: null, skyBehind: false, shadows: false, shadowSoftness: 0.5, fireShadows: true, raytraced: o.raytraced, rtPasses: 24, wantDepth: true });
  const data = new Uint8ClampedArray(await h.gpu.read(r.image, true));
  const depth = new Uint16Array(await h.gpu.readFloat(r.depth!));
  h.gpu.end();
  return { data, depth, liquidCalls: renderLiquidSpy.mock.calls.length };
}

it('a scene with a liquid is traced: no note, the liquid is in the picture and in Depth, and it is not drawn a second time', async () => {
  const h = await H();
  const notes: string[] = [];
  const withL = await drawLiquid(h, { liquid: true, raytraced: true, final: true, notes });
  const without = await drawLiquid(h, { liquid: false, raytraced: true, final: true });
  expect(notes).toEqual([]); // no "does not draw liquid" note
  expect(withL.liquidCalls).toBe(0); // the tracer drew it
  let changed = 0, nearer = 0;
  for (let i = 0; i < W * HT; i++) {
    const a = withL.data, b = without.data;
    if (Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]) > 20) changed++;
    const da = fromHalf(withL.depth[i * 4]), db = fromHalf(without.depth[i * 4]);
    if (fromHalf(withL.depth[i * 4 + 3]) > 0.5 && fromHalf(without.depth[i * 4 + 3]) > 0.5 && da < db - 0.05) nearer++;
  }
  console.log(`liquid pixels: ${changed} changed, ${nearer} nearer in Depth`);
  expect(changed).toBeGreaterThan(30);
  expect(nearer).toBeGreaterThan(30); // Depth holds the liquid's surface
}, T.timeout);

it('the first (normal) answer and a phone still draw the liquid the normal way; with the tick off too', async () => {
  const h = await H();
  const first = await drawLiquid(h, { liquid: true, raytraced: true, final: false });
  expect(first.liquidCalls).toBe(1);
  const off = await drawLiquid(h, { liquid: true, raytraced: false });
  expect(off.liquidCalls).toBe(1);
  const notes: string[] = [];
  const hp = await HP();
  const phone = await drawLiquid(hp, { liquid: true, raytraced: true, final: true, host: phoneHost, notes });
  expect(phone.liquidCalls).toBe(1);
  expect(notes.join(' ')).toMatch(/computer/);
  expect(same(phone.data, off.data)).toBe(true);
}, T.timeout);
