import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { ImageValue, ModelPart, NodeGpu } from '../../types';
import { simpleCamera } from '../gen-camera';
import { emptyMesh } from '../model-value';
import { collidersFromModels } from './colliders';
import { LiquidRun, rainAir, rainHash, type LiquidSpec } from './sim';
import { rainWet, airRain, type RainWet, type WetInput } from './wet';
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

/**
 * The numbers against a reference: hashes taken from the plain version that worked everything out afresh every frame (before it kept
 * what does not change). Made-up particles (not the solver's), so that only this file's sums are tested.
 */
describe('rain on things (wet): the same numbers as worked out afresh', () => {
  const shape = collidersFromModels([{ kind: 'model', parts: [box(0.25, 1)] }], true);
  const flat = collidersFromModels([{ kind: 'model', parts: [BOX] }], false);
  const set = { boxes: flat.boxes, caps: [{ a: [-1.2, -0.5, 0] as [number, number, number], b: [-1.2, 0.3, 0] as [number, number, number], r: 0.2 }], shapes: shape.shapes, sig: 'reference', ignored: 0 };
  const N = 900;
  const d = 0.08;
  function particles(f: number): Float32Array {
    const out = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const h = (k: number) => rainHash(i, k, 101);
      const age = (f + Math.floor(h(1) * 30)) % 30;
      const kind = i % 6;
      const fall = 1.5 - age * 0.11;
      let x = h(2) - 0.5;
      let z = h(3) - 0.5;
      let y = Math.max(0.53, fall);
      // creeping on the top once landed
      if (kind === 0) x += fall < 0.53 ? age * 0.004 : 0;
      // running down a side of the box
      if (kind === 1) [x, y] = [0.54, 0.5 - age * 0.03];
      // onto the measured shape and the capsule
      if (kind === 2) [x, y, z] = [1 + x * 0.4, Math.max(0.28, fall), z * 0.4];
      if (kind === 3) [x, y, z] = [-1.2 + x * 0.3, Math.max(0.52, fall), z * 0.3];
      // past everything, down to the floor
      if (kind === 4) [x, y] = [x + 2.5, Math.max(-0.8, fall)];
      // in the air: a crowd and lone ones
      if (kind === 5) [x, y, z] = i < 200 ? [3 + x * 0.1, 1 + h(4) * 0.1, z * 0.1] : [x * 6, 2 + h(4), z * 6];
      out.set([x, y, z], i * 3);
    }
    return out;
  }
  const frames = new Map<number, Float32Array>();
  const at = (f: number) => frames.get(f) ?? frames.set(f, particles(f)).get(f)!;
  const ask = (k: number): WetInput => {
    const history = [];
    for (let f = Math.max(0, k - 36); f <= k; f++) if (f % 2 === 0 || f >= k - 6) history.push({ frame: f, positions: at(f) });
    return { history, frame: k, set, parts: [BOX], spacing: d, fps: 24, birth: [0.6, -3, 0], top: 1.5, floor: -0.8, gravity: 9.81, flow: 1, fineShare: 0.8 };
  };
  /** The rows in any order (they are added up when drawn). */
  const hash = (a: Float32Array, row: number): string => {
    const rows = Array.from({ length: a.length / row }, (_, i) => a.subarray(i * row, i * row + row).join()).sort().join(';');
    let h = 0x811c9dc5;
    for (let i = 0; i < rows.length; i++) h = Math.imul(h ^ rows.charCodeAt(i), 0x01000193);
    return `${a.length / row}:${(h >>> 0).toString(16)}`;
  };
  const sums = (w: RainWet) => [hash(w.drops, 8), hash(w.trails, 8), hash(w.drips, 7), hash(w.splashes, 7), hash(w.fine, 8), hash(w.pool, 3)].join(' ');

  const REFERENCE = {
    9: '664:d179dc9d 747:3ee9984c 122:8a05979 330:1c700161 3:f4ba65f3 159:a315e564',
    40: '1475:e58d1f8 2680:cef60fbb 122:2d892edb 325:cbfea578 120:6547f41b 158:ce8b97f',
    41: '1534:863d2630 2679:aa41509e 122:2d892edb 325:3eb5ba44 120:6af3c55b 159:17c1a0b8',
    42: '1473:d4772fec 2674:19fabc38 122:9ceeefc3 375:f5e1f867 121:ca77e89f 155:5935724b',
    43: '1542:23cbd022 2688:b795bd9f 122:9ceeefc3 410:ea01e7ac 124:60ace6bb 159:9721706e',
    60: '1488:28bc14f0 2681:7b8786bb 123:1ec6f3a3 330:952e52e3 177:870344c1 155:1d003513',
  };
  const REFERENCE_AIR = ['1032:407e71b6', '1032:7881b28f'];

  it('forward, jumped to, and back again', () => {
    const got: Record<string, string> = {};
    // forward one at a time, a jump ahead, back, far back, and the same again
    for (const k of [40, 41, 42, 43, 60, 41, 9, 43]) {
      const now = sums(rainWet(ask(k)));
      if (got[k]) expect(now).toBe(got[k]);
      got[k] = now;
    }
    expect(got).toEqual(REFERENCE);
    const air = airRain({ center: [0, 0], boxW: 1.4, boxD: 1.4, floor: -0.8, top: 1.5, birth: [0.6, -3, 0], frame: 33, fps: 24, flow: 1, amount: 0.7 });
    expect([hash(air.data, 6), hash(air.look, 2)]).toEqual(REFERENCE_AIR);
  });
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
