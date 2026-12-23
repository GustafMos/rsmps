/** Layered materials in the raytraced picture: a red box with a green layer on the faces that look up (rt-layers.ts). */
import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { MaterialValue, ModelPart, NodeGpu, SurfaceMaskTerm } from '../../types';
import { DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { PHYS_DEFAULTS } from '../gen-physical';
import { MASK_DEFAULTS } from '../surface-mask';
import { surfaceMaskParts } from '../surface-mask-parts';
import { packScene } from './rt-scene';
import { createAccum, destroyAccum, destroyScene, tracePasses, uploadScene } from './rt-trace';
import { boxTris, readAccum, readGuide, testFrame } from './rt-testutil';

const gpuOf = async (): Promise<NodeGpu> => (await testGpu()).facade();

function boxMesh(): ParsedModel {
  const tris = boxTris([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
  const n = tris.length;
  const positions = new Float32Array(n * 9), normals = new Float32Array(n * 9);
  tris.forEach((t, i) => {
    const u = [0, 1, 2].map((k) => t[1][k] - t[0][k]), v = [0, 1, 2].map((k) => t[2][k] - t[0][k]);
    // the engine's winding: the outward normal is v x u
    const f = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
    const l = Math.hypot(...f);
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) { positions[i * 9 + c * 3 + k] = t[c][k]; normals[i * 9 + c * 3 + k] = f[k] / l; }
  });
  return { positions, normals, uvs: new Float32Array(n * 6), colors: new Uint8Array(n * 12).fill(255), indices: Uint32Array.from({ length: n * 3 }, (_, i) => i), groups: [], materials: [{ ...DEFAULT_MATERIAL }], bounds: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }, vertexCount: n * 3, triangleCount: n, hasUVs: false, hasColors: false, notes: [] };
}

const material = (rgb: [number, number, number], over: Partial<MaterialValue> = {}): MaterialValue => ({
  kind: 'material', model: 'physical', phys: { ...PHYS_DEFAULTS }, flags: { clay: false, triplanar: true, emission: false, rim: false, sky: false, envAmbient: false },
  base: rgb, a: [1, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 0], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0],
  maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null }, ...over,
});
const TOP: Partial<SurfaceMaskTerm> = { where: 'top', strength: 0.7, breakup: 0, softness: 0.05 };
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

async function parts(term: Partial<SurfaceMaskTerm> | null, base = material([0.8, 0.05, 0.05]), heightBlend = 0, top = material([0.05, 0.8, 0.05])): Promise<ModelPart[]> {
  const m: MaterialValue = term ? { ...base, layers: [{ material: top, mask: { kind: 'surfaceMask', terms: [{ ...MASK_DEFAULTS, ...term }] }, heightBlend }] } : base;
  return [...(await surfaceMaskParts({ gpu: await gpuOf() }, [{ mesh: boxMesh(), matrix: identity, material: m }]))];
}

const W = 24;
const PASSES = 8;
const camera = (position: [number, number, number]) => ({ projection: 'orthographic' as const, fov: 40, orthoSize: 1.6, position, target: [0, 0, 0] as [number, number, number], roll: 0, shift: [0, 0] as [number, number] });
const TOP_VIEW = camera([0, 5, 0]);
const SIDE_VIEW = camera([0, 0, -5]);

async function render(list: ModelPart[], cam: ReturnType<typeof camera>) {
  const gpu = await gpuOf();
  const scene = uploadScene(gpu, packScene(list));
  const accum = createAccum(gpu, W, W);
  const frame = testFrame(W, W, { camera: cam, sky: { texture: null, strength: 1, turn: 0, even: [0.8, 0.8, 0.8], showBehind: false } });
  await tracePasses(gpu, scene, frame, accum, 0, PASSES, 0);
  const sum = await readAccum(gpu, accum);
  const albedo = await readGuide(gpu, accum.albedo, W, W);
  destroyScene(gpu, scene);
  destroyAccum(gpu, accum);
  const at = (W / 2) * W + W / 2;
  return { sum, mid: [0, 1, 2].map((c) => sum[at * 4 + c] / PASSES), guide: [0, 1, 2].map((c) => albedo[at * 4 + c]) };
}
const green = (c: number[]) => c[1] > c[0] * 3 && c[1] > 0.1;
const red = (c: number[]) => c[0] > c[1] * 3 && c[0] > 0.1;

describe('raytraced layers', () => {
  // each of the two kernels is built once: that time belongs to no single test
  beforeAll(async () => {
    await render(await parts(null), TOP_VIEW);
    await render(await parts(TOP), TOP_VIEW);
  }, 300_000);

  it('a layered part adds no triangles and no instance, and a scene without layers has no extra records', async () => {
    const laid = await parts(TOP);
    expect(laid.length).toBe(2);
    const alone = packScene([laid[0]]), both = packScene(laid);
    expect(both.triCount).toBe(alone.triCount);
    expect(both.instCount).toBe(1);
    expect(alone.attrCount).toBeUndefined();
    expect(both.attrCount!).toBeGreaterThan(both.triCount);
    expect(both.attrs.length).toBe(both.attrCount! * 12);
    // the plain scene packed after a layered one drops the extra records again
    expect(packScene([laid[0]], {}, both).attrs.length).toBe(alone.attrs.length);
  });

  it('green on top, red at the side, in the picture and in the guides', async () => {
    const laid = await parts(TOP);
    const top = await render(laid, TOP_VIEW), side = await render(laid, SIDE_VIEW);
    expect(green(top.mid), `top ${top.mid}`).toBe(true);
    expect(green(top.guide)).toBe(true);
    expect(red(side.mid), `side ${side.mid}`).toBe(true);
    expect(red(side.guide)).toBe(true);
  }, 120_000);

  it('a half there layer is the blend, and its guide colour is the blend with no noise', async () => {
    const laid = await parts(TOP);
    const half: ModelPart[] = [laid[0], { ...laid[1], material: { ...laid[1].material!, a: [1, 0, 0, 0.5] } }];
    const r = await render(half, TOP_VIEW);
    expect(r.guide[0]).toBeGreaterThan(0.15);
    expect(r.guide[1]).toBeCloseTo(r.guide[0], 2);
    let reds = 0, greens = 0;
    for (let y = 6; y < 18; y++) for (let x = 6; x < 18; x++) { reds += r.sum[(y * W + x) * 4]; greens += r.sum[(y * W + x) * 4 + 1]; }
    expect(greens / reds).toBeGreaterThan(0.6);
    expect(greens / reds).toBeLessThan(1.6);
  }, 120_000);

  it('strength 0 equals no layer', async () => {
    const none = await render(await parts(null), TOP_VIEW);
    const zero = await render(await parts({ ...TOP, strength: 0 }), TOP_VIEW);
    let worst = 0;
    for (let i = 0; i < none.sum.length; i++) worst = Math.max(worst, Math.abs(none.sum[i] - zero.sum[i]) / PASSES);
    expect(worst).toBeLessThan(0.02);
  }, 120_000);

  it('over glass: the layer is hit where it is, the glass elsewhere', async () => {
    const glass = material([1, 1, 1], { model: 'glass', flags: { clay: false, triplanar: true, emission: false, rim: false, sky: false, envAmbient: false } });
    const laid = await parts(TOP, glass);
    const top = await render(laid, TOP_VIEW), side = await render(laid, SIDE_VIEW);
    expect(green(top.mid), `top ${top.mid}`).toBe(true);
    expect(green(side.mid)).toBe(false);
    expect(red(side.mid)).toBe(false);
  }, 120_000);

  it('blend by height: the Height map underneath moves the border', async () => {
    const gpu = await testGpu();
    const data = new Uint8ClampedArray(16 * 16 * 4).fill(255);
    const height = gpu.upload(data, 16, 16, 1, true);
    gpu.retain(height.texture);
    const base = material([0.8, 0.05, 0.05]);
    base.maps = { ...base.maps, height };
    // half there on top without the map; a high place everywhere takes an edges or top layer first
    const term = { ...TOP, strength: 0.25, softness: 1 };
    const flat = await render(await parts(term, base, 0), TOP_VIEW), high = await render(await parts(term, base, 1), TOP_VIEW);
    expect(high.guide[1]).toBeGreaterThan(flat.guide[1] + 0.05);
  }, 120_000);
});
