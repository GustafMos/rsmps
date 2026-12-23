import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, ModelPart, NodeGpu } from '../../types';
import { simpleCamera } from '../gen-camera';
import { emptyMesh } from '../model-value';
import { collidersFromModels } from './colliders';
import { LiquidRun, rainAir, type LiquidSpec } from './sim';
import { rainWet, type WetInput } from './wet';
import { drawWet } from './wet-render';

/** A closed box from -1 to 1, moved and scaled. */
function box(scale: number, x = 0, y = 0): ModelPart {
  const positions = new Float32Array([-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  const mesh = { ...emptyMesh(), triangleCount: 12, vertexCount: 8, positions, normals: positions.map((v) => v * 0.577), uvs: new Float32Array(16), indices, bounds: { min: [-1, -1, -1] as [number, number, number], max: [1, 1, 1] as [number, number, number] } };
  return { mesh, matrix: [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, x, y, 0, 1] };
}
const BOX = box(0.5);
const SET = collidersFromModels([{ kind: 'model', parts: [BOX] }], false);
const SPEC: LiquidSpec = { count: 1500, start: 'rain', volume: 0, pour: [0, 0], height: 1.6, container: 'none', boxW: 1.4, boxD: 1.4, floor: -0.8, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 24, slant: 15 };
/** How far a point is from the surface of the box. */
const off = (x: number, y: number, z: number) => {
  const q = [x, y, z].map((v) => Math.abs(v) - 0.5);
  const out = Math.hypot(...q.map((v) => Math.max(0, v)));
  return out > 0 ? out : -Math.max(...q);
};

const run = new LiquidRun(SPEC);
const spacing = run.spacing;
async function input(k: number, extra: Partial<WetInput> = {}): Promise<WetInput> {
  const feed = { get: () => SET } as never;
  const history = [];
  // copies, so that nothing is remembered from an earlier ask
  for (let f = Math.max(0, k - 36); f <= k; f++) if (f % 2 === 0 || f >= k - 6) history.push({ frame: f, positions: Float32Array.from(await run.get(f, feed)) });
  return { history, frame: k, set: SET, parts: [BOX], spacing, fps: 24, birth: rainAir(SPEC).birth, top: SPEC.floor + SPEC.height, floor: null, gravity: 9.81, flow: 1, fineShare: 1, ...extra };
}

describe('rain on things (wet)', () => {
  it('every drop, trail and fine drop lies on the surface, and none hangs in the air', async () => {
    const w = rainWet(await input(60));
    expect(w.drops.length).toBeGreaterThan(80);
    expect(w.trails.length).toBeGreaterThan(8);
    expect(w.fine.length).toBeGreaterThan(80);
    for (const list of [w.drops, w.fine]) for (let i = 0; i < list.length; i += 8) expect(off(list[i], list[i + 1], list[i + 2])).toBeLessThan(0.05 * spacing);
    for (let i = 0; i < w.trails.length; i += 8) {
      expect(off(w.trails[i], w.trails[i + 1], w.trails[i + 2])).toBeLessThan(0.05 * spacing);
      expect(off(w.trails[i + 4], w.trails[i + 5], w.trails[i + 6])).toBeLessThan(0.05 * spacing);
    }
  }, 60_000);

  it('gives the same numbers for the same frame', async () => {
    const a = rainWet(await input(48));
    rainWet(await input(60));
    expect(rainWet(await input(48))).toEqual(a);
  }, 60_000);

  it('has no drops before the rain falls', async () => {
    const w = rainWet(await input(0));
    expect(w.drops.length + w.fine.length + w.trails.length + w.splashes.length).toBe(0);
  });

  it('fine drops ride a model that moves', async () => {
    const at = await input(48, { history: [{ frame: 48, positions: new Float32Array(0) }] });
    const a = rainWet(at).fine;
    const b = rainWet({ ...at, parts: [box(0.5, 0.25)] }).fine;
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i += 8) expect(b[i] - a[i]).toBeCloseTo(0.25, 5);
  }, 60_000);
});

it('draws water on what the distance picture holds, and nothing where it holds nothing', async () => {
  const t = await harness();
  const size = { width: 96, height: 64, unit: 1 };
  const image = t.gpu.pass({ label: 'wet test image', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.3, 0.2, 0.2, 1.0); }' });
  // a flat wall 3 units away, on the left half only
  const depth = t.gpu.pass({ label: 'wet test depth', size, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return select(vec4f(0.0), vec4f(3.0, 3.0, 3.0, 1.0), uv.x < 0.5); }' });
  const camera = { ...simpleCamera({ ortho: true, fovDeg: 30, frameSize: 0.5, x: 0.5, y: 0.5, width: 96, height: 64 }), position: [0, 0, -3] as [number, number, number], target: [0, 0, 0] as [number, number, number] };
  const r = camera.orthoSize / 10;
  // one drop on each half
  const drops = new Float32Array([-r * 2, 0, 0, r, 0, 0, -1, 1, r * 2, 0, 0, r, 0, 0, -1, 1]);
  const out = drawWet(t.gpu as unknown as NodeGpu, { image, depth, camera, size, light: [0.3, 0.6, -0.74], wet: { drops, trails: new Float32Array(0) }, fine: new Float32Array(0) });
  const a = (await t.pixels(image)).data;
  const b = (await t.pixels(out as ImageValue)).data;
  const changed = (from: number, to: number) => {
    let n = 0;
    for (let y = 0; y < 64; y++) for (let x = from; x < to; x++) if (Math.abs(a[(y * 96 + x) * 4] - b[(y * 96 + x) * 4]) > 3) n++;
    return n;
  };
  expect(changed(0, 48)).toBeGreaterThan(10);
  expect(changed(48, 96)).toBe(0);
}, 120_000);
