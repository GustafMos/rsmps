/** Things in the way (Simulate Materials): distance fields on the processor, then sand, liquid and moving objects on the software GPU. */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { seedBox } from './demo';
import { MpmRun } from './run';
import type { MpmParticles, MpmThings } from './solver';
import { MAT_LIQUID, MAT_SAND, defaultMpmSpec, resolveGrid, type MpmSpec } from './spec';
import { ThingFrames, buildSdf, isWatertight, meshKey, partsOfModels, poseOf, thingsKey, voxelFor, writeRecords, type ThingMesh, type ThingPart } from './things';

/** A box mesh with its own vertices per face (like the 3D Object makes). Closed unless `open` leaves the top off. */
function boxMesh(half: [number, number, number], open = false): ThingMesh {
  const [hx, hy, hz] = half;
  const P: number[] = [];
  const I: number[] = [];
  const face = (c: number[], u: number[], v: number[]) => {
    const b = P.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(c[0] + u[0] * s + v[0] * t, c[1] + u[1] * s + v[1] * t, c[2] + u[2] * s + v[2] * t);
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  face([hx, 0, 0], [0, 0, hz], [0, hy, 0]);
  face([-hx, 0, 0], [0, 0, hz], [0, hy, 0]);
  face([0, 0, hz], [hx, 0, 0], [0, hy, 0]);
  face([0, 0, -hz], [hx, 0, 0], [0, hy, 0]);
  face([0, -hy, 0], [hx, 0, 0], [0, 0, hz]);
  if (!open) face([0, hy, 0], [hx, 0, 0], [0, 0, hz]);
  return { positions: new Float32Array(P), indices: new Uint32Array(I), bounds: { min: [-hx, -hy, -hz], max: [hx, hy, hz] } };
}
const at = (x: number, y: number, z: number): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

async function world() {
  const g = await testGpu();
  const alloc = {
    create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'),
    destroy: (b: GPUBuffer) => g.destroyBuffer(b),
    createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'),
    destroyTexture: (t: GPUTexture) => g.destroyTexture(t),
  };
  return { g, alloc };
}
const spec = (over: Partial<MpmSpec> = {}): MpmSpec => ({ ...defaultMpmSpec(), domain: { mode: 'fixed', lo: [-0.8, 0, -0.8], hi: [0.8, 1.2, 0.8] }, detail: 0, ...over });
const dxOf = (s: MpmSpec) => resolveGrid(s, { min: [0, 0, 0], max: [1, 1, 1] }).dx;
function block(s: MpmSpec, lo: [number, number, number], hi: [number, number, number], m: [number, number, number, number]): MpmParticles {
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, lo, hi, dxOf(s) / 2, m);
  return { count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat) };
}
/** A run with things whose matrices are given per frame (a function of the frame). */
async function runWith(s: MpmSpec, p: MpmParticles, meshes: ThingMesh[], pose: (frame: number, o: number) => number[], frames: number, over: Partial<MpmThings> = {}) {
  const { g, alloc } = await world();
  const tf = new ThingFrames(meshes.length);
  for (let f = 0; f <= frames; f++) tf.set(f, meshes.map((_, o) => pose(f, o)));
  const parts: ThingPart[] = meshes.map((mesh, o) => ({ mesh, matrix: pose(0, o) }));
  const run = new MpmRun(g.device, s, p, alloc, { parts, frames: tf, grip: 0.5, push: 1, ...over });
  return { run, g };
}
const positions = async (run: MpmRun) => (await run.solver.read()).pos;

describe('things in the way: distance fields', () => {
  it('a closed box is negative inside and about the true distance outside; an open one has no inside', () => {
    const m = boxMesh([0.5, 0.25, 0.4]);
    expect(isWatertight(m)).toBe(true);
    const s = buildSdf(m, 0.05);
    expect(s.open).toBe(false);
    const at = (x: number, y: number, z: number) => {
      const i = Math.floor((x - s.lo[0]) / s.voxel);
      const j = Math.floor((y - s.lo[1]) / s.voxel);
      const k = Math.floor((z - s.lo[2]) / s.voxel);
      return s.data[i + s.dims[0] * (j + s.dims[1] * k)];
    };
    expect(at(0, 0, 0)).toBeLessThan(0);
    expect(at(0.02, 0.1, 0.02)).toBeLessThan(0);
    expect(at(0.7, 0, 0)).toBeGreaterThan(0);
    // 0.1 above the top face (y = 0.25), within a voxel
    expect(Math.abs(at(0.02, 0.35, 0.02) - 0.1)).toBeLessThan(0.06);
    // the sign flips across the top face
    expect(at(0.02, 0.22, 0.02)).toBeLessThan(0);
    expect(at(0.02, 0.28, 0.02)).toBeGreaterThan(0);
    const cup = boxMesh([0.5, 0.25, 0.4], true);
    expect(isWatertight(cup)).toBe(false);
    const c = buildSdf(cup, 0.05);
    expect(c.open).toBe(true);
    expect(Math.min(...c.data)).toBeGreaterThanOrEqual(0);
  });

  it('the same shape rebuilt has the same name, another shape another', () => {
    expect(meshKey(boxMesh([0.5, 0.5, 0.5]))).toBe(meshKey(boxMesh([0.5, 0.5, 0.5])));
    expect(meshKey(boxMesh([0.5, 0.5, 0.5]))).not.toBe(meshKey(boxMesh([0.5, 0.6, 0.5])));
    const parts: ThingPart[] = [{ mesh: boxMesh([1, 1, 1]), matrix: at(0, 0, 0) }];
    expect(thingsKey(parts)).toBe(thingsKey([{ mesh: boxMesh([1, 1, 1]), matrix: at(3, 0, 0) }]));
    expect(thingsKey([])).toBe('');
    expect(voxelFor(2, 0.1)).toBeCloseTo(0.05, 6);
    expect(voxelFor(2, 0.01)).toBeCloseTo(2 / 56, 6);
    expect(voxelFor(0.1, 1)).toBeCloseTo(0.1 / 16, 6);
  });

  it('at most 8 parts are used, the rest are counted; poses and records follow the matrices', () => {
    const model = { kind: 'model', parts: Array.from({ length: 10 }, () => ({ mesh: boxMesh([0.1, 0.1, 0.1]), matrix: at(0, 0, 0) })) } as never;
    const r = partsOfModels([model]);
    expect(r.parts).toHaveLength(8);
    expect(r.ignored).toBe(2);
    const p = poseOf([0, 2, 0, 0, -2, 0, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1]);
    expect(p.t).toEqual([1, 2, 3]);
    expect(p.s[0]).toBeCloseTo(2, 6);
    // an object moving 0.3 per frame: 30 substeps a frame of 1/900 s: speed 0.3 * 30 = 9 per second in +x at every point
    const tf = new ThingFrames(1);
    tf.set(0, [at(0, 0, 0)]);
    tf.set(1, [at(0.3, 0, 0)]);
    const out = new Float32Array(30 * 56 * 4);
    writeRecords(out, tf, 1, 0, 30, 30, 1 / 900);
    const rec = (j: number) => j * 56 * 4;
    expect(out[rec(5) + 12 + 3]).toBeCloseTo(9, 3); // velocity row 0, translation part: the shift of a substep over its length
    expect(out[rec(5) + 24]).toBeCloseTo(1, 6);
    expect(out[rec(5) + 25]).toBe(1);
  });
});

describe('things in the way (GPU)', () => {
  it('sand dropped on a box piles on top of it and none gets inside', { timeout: 600_000 }, async () => {
    const s = spec();
    const sand = block(s, [-0.1, 0.55, -0.1], [0.1, 0.85, 0.1], [MAT_SAND, 0.5, 0.1, 0]);
    const { run } = await runWith(s, sand, [boxMesh([0.2, 0.2, 0.2])], () => at(0, 0.2, 0), 60);
    await run.frame(60);
    const pos = await positions(run);
    const dx = dxOf(s);
    let inside = 0;
    let lowest = 9;
    let top = 0;
    for (let i = 0; i < pos.length / 4; i++) {
      const [x, y, z] = [pos[i * 4], pos[i * 4 + 1], pos[i * 4 + 2]];
      top = Math.max(top, y);
      lowest = Math.min(lowest, y);
      if (Math.abs(x) < 0.2 - 0.3 * dx && Math.abs(z) < 0.2 - 0.3 * dx && y < 0.4 - 0.3 * dx && y > 0.0) inside++;
    }
    expect(inside).toBe(0);
    expect(lowest).toBeGreaterThan(0.4 - 0.5 * dx); // it rests on the box, not on the floor
    expect(top).toBeLessThan(0.7);
    run.dispose();
  });

  it('liquid in an open cup stays in the cup; without the cup it runs away', { timeout: 600_000 }, async () => {
    const s = spec();
    const water = () => block(s, [-0.1, 0.12, -0.1], [0.1, 0.45, 0.1], [MAT_LIQUID, 0.4, 0.1, 0]);
    // an open box: bottom and four sides, 0.3 wide, walls up to 0.55
    const cup = boxMesh([0.15, 0.25, 0.15], true);
    const { run } = await runWith(s, water(), [cup], () => at(0, 0.3, 0), 60);
    await run.frame(60);
    const wide = (pos: Float32Array) => {
      let w = 0;
      for (let i = 0; i < pos.length / 4; i++) w = Math.max(w, Math.abs(pos[i * 4]), Math.abs(pos[i * 4 + 2]));
      return w;
    };
    const inCup = wide(await positions(run));
    run.dispose();
    const { g, alloc } = await world();
    const free = new MpmRun(g.device, s, water(), alloc);
    await free.frame(60);
    const out = wide((await free.solver.read()).pos);
    free.dispose();
    expect(inCup).toBeLessThan(0.17);
    expect(out).toBeGreaterThan(inCup + 0.05);
  });

  it('a box moving through sand pushes the sand ahead of it', { timeout: 600_000 }, async () => {
    const s = spec();
    const sand = () => block(s, [0.0, 0, -0.25], [0.3, 0.15, 0.25], [MAT_SAND, 0.5, 0.1, 0]);
    const pose = (f: number) => at(-0.35 + 0.02 * f, 0.2, 0);
    const { run } = await runWith(s, sand(), [boxMesh([0.08, 0.2, 0.4])], pose, 40);
    await run.frame(40);
    const mean = (pos: Float32Array) => {
      let m = 0;
      for (let i = 0; i < pos.length / 4; i++) m += pos[i * 4];
      return m / (pos.length / 4);
    };
    const pushed = await positions(run);
    run.dispose();
    const { g, alloc } = await world();
    const rest = new MpmRun(g.device, s, sand(), alloc);
    await rest.frame(40);
    const still = (await rest.solver.read()).pos;
    rest.dispose();
    // the box front is at x = 0.45 - 0.5 ... it reaches the sand at frame ~11 and ends at x = 0.45
    expect(mean(pushed) - mean(still)).toBeGreaterThan(0.04);
    // sand right ahead of the front is going the box's way
    expect(Math.max(...Array.from({ length: pushed.length / 4 }, (_, i) => pushed[i * 4]))).toBeGreaterThan(0.33);
  });

  it('scrubbing back equals playing forward with a moving object, and a jump gives the same bytes', { timeout: 900_000 }, async () => {
    const s = spec();
    const sand = () => block(s, [0.0, 0, -0.2], [0.25, 0.12, 0.2], [MAT_SAND, 0.5, 0.1, 0]);
    const pose = (f: number) => at(-0.3 + 0.02 * f, 0.2, 0);
    const mesh = boxMesh([0.08, 0.2, 0.3]);
    const a = await runWith(s, sand(), [mesh], pose, 30);
    for (let f = 0; f <= 18; f++) await a.run.frame(f);
    const played = (await a.run.solver.read()).raw;
    await a.run.frame(7);
    await a.run.frame(18);
    expect(Buffer.from((await a.run.solver.read()).raw).equals(Buffer.from(played))).toBe(true);
    const b = await runWith(s, sand(), [mesh], pose, 30);
    await b.run.frame(18);
    expect(Buffer.from((await b.run.solver.read()).raw).equals(Buffer.from(played))).toBe(true);
    a.run.dispose();
    b.run.dispose();
  });

  it('moving the object at a later frame redoes the steps from there and keeps the run', { timeout: 600_000 }, async () => {
    const s = spec();
    const sand = block(s, [0.0, 0, -0.2], [0.25, 0.12, 0.2], [MAT_SAND, 0.5, 0.1, 0]);
    const { run } = await runWith(s, sand, [boxMesh([0.08, 0.2, 0.3])], (f) => at(-0.3 + 0.02 * f, 0.2, 0), 30);
    await run.frame(16);
    const before = (await run.solver.read()).raw;
    run.recordThings(10, [at(0.1, 0.2, 0)]);
    expect(run.current).toBe(-1);
    await run.frame(16);
    expect(Buffer.from((await run.solver.read()).raw).equals(Buffer.from(before))).toBe(false);
    run.dispose();
  });
});
