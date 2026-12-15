import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { rtDispose } from '../../lib/raytrace/rt-render';
import { renderModelPartsFull } from '../../lib/model-render';
import { applyCameraLight } from '../../lib/gen-3d';
import { harness } from '../../testing';
import type { CameraValue, Edge, GraphDoc, Host, ImageValue, ModelPart, ModelValue, NodeInstance } from '../../types';
import type { EvalResult } from '../../engine';
import scene from './scene-3d.node';

const T = { timeout: 300_000 };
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

const QUICK = { raytraced: true, rtQuality: 'quick' };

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
  expect(scene.params.rtQuality).toMatchObject({ type: 'enum', default: 'good', advanced: true, desktopOnly: true, label: 'Raytrace quality' });
  expect((scene.params as any).rtQuality.visibleIf!({ raytraced: true })).toBe(true);
  expect((scene.params as any).rtQuality.visibleIf!({ raytraced: false })).toBe(false);
  for (const k of ['shadows', 'fireShadows', 'specular', 'gloss']) {
    expect((scene.params as any)[k].visibleIf!({ raytraced: true })).toBe(false);
    expect((scene.params as any)[k].visibleIf!({ raytraced: false })).toBe(true);
  }
  expect(scene.params.shadowSoftness.visibleIf!({ shadows: false, raytraced: true })).toBe(true);
  expect(scene.params.shadowSoftness.visibleIf!({ shadows: false, raytraced: false })).toBe(false);
  expect(scene.heavy!.best!({ raytraced: true } as never)).toEqual({ rtQuality: 'best' });
  expect(scene.heavy!.best!({ raytraced: false } as never)).toEqual({});
  expect(scene.guide!.steps.length).toBeLessThanOrEqual(4);
  expect(scene.summary!({ raytraced: true, rtQuality: 'good' } as never, new Set(['models']))).toMatch(/raytraced \(Good\)/);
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
  const h = await H();
  const g = doc(QUICK);
  const raster = (await ask(h, doc({ raytraced: false }))).data;
  const first = await ask(h, g);
  expect(first.res.provisional?.get('s')).toBe('Raytraced · starting');
  expect(same(first.data, raster)).toBe(true); // the normal picture
  const notes: string[] = [];
  let last = first;
  for (let i = 0; i < 120; i++) {
    last = await ask(h, g);
    const n = last.res.provisional?.get('s');
    if (!n) break;
    notes.push(n);
    expect(n).toMatch(/^Raytraced · sharpening \d+ of 16$/);
  }
  console.log('DBG', JSON.stringify(notes), [...(last.res.notes ?? [])], [...last.res.timings.keys()], last.res.errors.size);
  expect(last.res.provisional).toBeUndefined();
  expect(last.res.notes?.get('s')).toBe('Raytraced · done');
  expect(same(last.data, raster)).toBe(false); // the traced picture
  const again = await ask(h, g);
  expect(again.res.timings.has('s')).toBe(false); // from the cache: nothing rendered
  expect(again.res.notes?.get('s')).toBe('Raytraced · done'); // a cached node keeps its note
  expect(same(again.data, last.data)).toBe(true);
  // the final quality (an export) makes exactly the same bytes in one call
  h.engine.clear();
  const exact = await ask(h, g, { quality: 'final' });
  expect(exact.res.provisional).toBeUndefined();
  expect(same(exact.data, last.data)).toBe(true);
  // unticking removes the note on the next render
  const off = await ask(h, doc({ raytraced: false }));
  expect(off.res.notes?.get('s')).toBeUndefined();
}, T.timeout);

it('a scene with a liquid is drawn the normal way and says what it cannot draw yet', async () => {
  const h = await H();
  const mk = (rt: boolean): GraphDoc => ({
    ...base,
    project: { ...proj, fps: 25 },
    nodes: [node('l', 'liquid-3d'), node('s', 'scene-3d', { raytraced: rt, rtQuality: 'quick' }), node('k', 'camera', { elevation: 10, distance: 9 })],
    edges: [wire(1, 'l', 'model', 's', 'models'), wire(9, 'k', 'camera', 's', 'camera')],
  });
  const t = async (g: GraphDoc) => {
    const res = await h.engine.evaluate({ graph: g, node: 's', port: 'image', seconds: 3 });
    return { res, data: new Uint8ClampedArray((await h.pixels(res.value as ImageValue)).data) };
  };
  const raster = await t(mk(false));
  const traced = await t(mk(true));
  expect(same(raster.data, traced.data)).toBe(true);
  expect(traced.res.notes?.get('s')).toMatch(/Raytracing does not draw liquid yet/);
  expect(traced.res.provisional).toBeUndefined();
}, T.timeout);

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
  expect(last.res.notes?.get('s')).toBe('Raytraced · done');
  const plain = await ask(h, only(QUICK));
  let withGround = 0, withoutGround = 0;
  for (let i = 3; i < last.data.length; i += 4) { if (last.data[i] > 0) withGround++; if (plain.data[i] > 0) withoutGround++; }
  expect(withGround).toBeGreaterThan(withoutGround);
}, T.timeout);
