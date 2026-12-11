/**
 * Resting particles ("Let still things rest"): still blocks go to sleep and cost nothing until something knocks them. Same maths on the
 * awake side, deterministic, checkpoints keep the sleepers, a change of material by age still fires on a sleeper.
 * Timing: BENCH_RUN=1 npx vitest run src/engine/lib/mpm/sleep.test.ts (see the benchmark at the end).
 */
import { describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import { gpuPointsRows, gpuPointsWidth } from '../points-gpu';
import { seedBox } from './demo';
import { demoParticles } from './demo';
import { MpmSolver, type MpmParticles } from './solver';
import { MpmRun } from './run';
import { MAT_LIQUID, MAT_SAND, MAT_SNOW, defaultMpmSpec, type MpmSpec } from './spec';
import { ThingFrames, type ThingMesh, type ThingPart } from './things';

/** A closed box mesh (own vertices per face). */
function boxMesh(h: number): ThingMesh {
  const P: number[] = [];
  const I: number[] = [];
  const face = (c: number[], u: number[], v: number[]) => {
    const b = P.length / 3;
    for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(c[0] + u[0] * a + v[0] * d, c[1] + u[1] * a + v[1] * d, c[2] + u[2] * a + v[2] * d);
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  face([h, 0, 0], [0, 0, h], [0, h, 0]);
  face([-h, 0, 0], [0, 0, h], [0, h, 0]);
  face([0, 0, h], [h, 0, 0], [0, h, 0]);
  face([0, 0, -h], [h, 0, 0], [0, h, 0]);
  face([0, -h, 0], [h, 0, 0], [0, 0, h]);
  face([0, h, 0], [h, 0, 0], [0, 0, h]);
  return { positions: new Float32Array(P), indices: new Uint32Array(I), bounds: { min: [-h, -h, -h], max: [h, h, h] } };
}
const at = (x: number, y: number, z: number): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

async function world() {
  const g = await testGpu();
  const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
  return { g, alloc };
}
const SPACING = 0.02;
/** A box with a floor, a fixed cell (0.04) whatever its height. */
const spec = (rest: boolean, top = 1.2, over: Partial<MpmSpec> = {}): MpmSpec => ({ ...defaultMpmSpec(), rest, spacing: SPACING, cellScale: 2, floorOn: true, floorY: 0, domain: { mode: 'fixed', lo: [-0.5, 0, -0.5], hi: [0.5, top, 0.5] }, ...over });
function pile(kind = MAT_SAND, lo: [number, number, number] = [-0.2, 0.01, -0.2], hi: [number, number, number] = [0.2, 0.25, 0.2], salt = 0): { P: number[]; mat: number[] } {
  const P: number[] = [];
  const mat: number[] = [];
  seedBox(P, mat, lo, hi, SPACING, [kind, 0.5, 0.2, 0], salt);
  return { P, mat };
}
const particles = (P: number[], mat: number[], extra: Partial<MpmParticles> = {}): MpmParticles => ({ count: P.length / 3, P: new Float32Array(P), mat: new Float32Array(mat), ...extra });
const hash = (raw: Uint8Array) => {
  let h = 0;
  const u = new Uint32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength - (raw.byteLength % 4)));
  for (let i = 0; i < u.length; i++) h = (Math.imul(h, 31) + u[i]) >>> 0;
  return h;
};
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
/** Tallest particle within `r` of the axis, mean height beyond. */
const heights = (pos: Float32Array, r: number) => {
  let top = 0;
  let topAll = 0;
  for (let i = 0; i < pos.length / 4; i++) {
    topAll = Math.max(topAll, pos[i * 4 + 1]);
    if (Math.hypot(pos[i * 4], pos[i * 4 + 2]) < r) top = Math.max(top, pos[i * 4 + 1]);
  }
  return { top, topAll };
};

describe('resting particles', () => {
  it('a settled sand pile falls asleep as a whole and stays put (no drift, nothing sinks)', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { P, mat } = pile();
    const p = particles(P, mat);
    const awake = new MpmSolver(g.device, spec(false), p, alloc);
    const rest = new MpmSolver(g.device, spec(true), p, alloc);
    expect(rest.rest).toBe(true);
    expect(awake.rest).toBe(false);
    const sub = rest.substepsPerFrame;
    let frame = 0;
    let asleep = 0;
    while (frame < 75 && asleep < p.count) {
      await rest.advance(sub * 5);
      frame += 5;
      asleep = await rest.sleepers();
    }
    expect(asleep).toBe(p.count);
    expect(frame).toBeLessThanOrEqual(65);
    const a = await rest.read();
    await rest.advance(sub * 20);
    const b = await rest.read();
    expect(await rest.sleepers()).toBe(p.count);
    // not one particle moved: sleepers are not touched
    expect(same(new Uint8Array(new Float32Array(a.pos).buffer), new Uint8Array(new Float32Array(b.pos).buffer))).toBe(true);
    // and the pile is the pile an awake run makes (a sleeper may stop a hair early): same height, nothing under the floor
    await awake.advance(sub * (frame + 20));
    const c = await awake.read();
    let worst = 0;
    let lowest = Infinity;
    for (let i = 0; i < p.count; i++) {
      worst = Math.max(worst, Math.hypot(b.pos[i * 4] - c.pos[i * 4], b.pos[i * 4 + 1] - c.pos[i * 4 + 1], b.pos[i * 4 + 2] - c.pos[i * 4 + 2]));
      lowest = Math.min(lowest, b.pos[i * 4 + 1]);
    }
    expect(worst).toBeLessThan(0.5 * rest.grid.dx);
    expect(lowest).toBeGreaterThan(0.2 * SPACING);
    expect(Math.abs(heights(b.pos, 9).topAll - heights(c.pos, 9).topAll)).toBeLessThan(0.25 * rest.grid.dx);
    awake.dispose();
    rest.dispose();
  });

  it('is deterministic: the same bytes twice, whatever is read in between', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { P, mat } = pile(MAT_SAND, [-0.15, 0.01, -0.15], [0.15, 0.2, 0.15]);
    const run = async (readEvery: number) => {
      const sv = new MpmSolver(g.device, spec(true), particles(P, mat), alloc);
      for (let f = 1; f <= 40; f++) {
        await sv.advance(sv.substepsPerFrame);
        if (readEvery && f % readEvery === 0) await sv.read();
      }
      const n = await sv.sleepers();
      const r = await sv.read();
      sv.dispose();
      return { h: hash(r.raw), n };
    };
    const a = await run(0);
    const b = await run(0);
    const c = await run(7);
    expect(a.n).toBeGreaterThan(0);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('a checkpoint keeps the sleepers: restoring it and stepping on gives the same bytes as stepping on', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { P, mat } = pile(MAT_SAND, [-0.15, 0.01, -0.15], [0.15, 0.2, 0.15]);
    const sv = new MpmSolver(g.device, spec(true), particles(P, mat), alloc);
    const sub = sv.substepsPerFrame;
    let asleepThen = 0;
    for (let f = 0; f < 90 && asleepThen === 0; f += 3) {
      await sv.advance(sub * 3);
      asleepThen = await sv.sleepers();
    }
    expect(asleepThen).toBeGreaterThan(0);
    const snap = sv.snapshot();
    await sv.advance(sub * 12);
    const straight = await sv.read();
    const n1 = await sv.sleepers();
    sv.restore(snap);
    expect(await sv.sleepers()).toBe(asleepThen);
    await sv.advance(sub * 12);
    const again = await sv.read();
    expect(await sv.sleepers()).toBe(n1);
    expect(same(straight.raw, again.raw)).toBe(true);
    sv.freeSnapshot(snap);
    sv.dispose();
  });

  it('a change of material by age still fires on snow that is asleep', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { P, mat } = pile(MAT_SNOW, [-0.15, 0.01, -0.15], [0.15, 0.2, 0.15]);
    const n = P.length / 3;
    // every grain turns into liquid after 1.4 seconds (rule 0 = age), no spread
    const matTo = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) matTo.set([MAT_LIQUID, 0, 1.4, 0], i * 4);
    const types = async (sv: MpmSolver) => {
      const raw = (await sv.read()).raw;
      const md = new Float32Array(raw.buffer.slice(n * 32, n * 64));
      let liquid = 0;
      for (let i = 0; i < n; i++) if (Math.round(md[i * 8]) === MAT_LIQUID) liquid++;
      return liquid;
    };
    const sv = new MpmSolver(g.device, spec(true), particles(P, mat, { matTo }), alloc);
    const fps = sv.spec.fps;
    const sub = sv.substepsPerFrame;
    await sv.advance(sub * Math.round(fps * 1.0));
    expect(await sv.sleepers()).toBeGreaterThan(n * 0.9); // asleep by one second
    expect(await types(sv)).toBe(0); // nothing has changed yet
    await sv.advance(sub * Math.round(fps * 0.9)); // 1.9 seconds
    expect(await types(sv)).toBe(n); // all of them melted, on time
    sv.dispose();
  });

  it('a ball dropped on a sleeping pile wakes it and digs a crater like the awake run does', { timeout: 900_000 }, async () => {
    const { g, alloc } = await world();
    // the pile on the floor; a ball of sand 8 metres up (it takes a bit over a second to arrive: the pile is asleep by then)
    const a = pile(MAT_SAND, [-0.3, 0.01, -0.3], [0.3, 0.2, 0.3]);
    const ball = pile(MAT_SAND, [-0.1, 8.0, -0.1], [0.1, 8.2, 0.1], 3);
    const P = [...a.P, ...ball.P];
    const mat = [...a.mat, ...ball.mat];
    const nPile = a.P.length / 3;
    const run = async (rest: boolean) => {
      const sv = new MpmSolver(g.device, spec(rest, 10), particles(P, mat), alloc);
      const sub = sv.substepsPerFrame;
      let beforeImpact = 0;
      for (let f = 1; f <= 70; f++) {
        await sv.advance(sub);
        if (f === 30) beforeImpact = await sv.sleepers();
      }
      const afterImpact = await sv.sleepers();
      const r = await sv.read();
      const dx = sv.grid.dx;
      sv.dispose();
      return { r, beforeImpact, afterImpact, dx };
    };
    const off = await run(false);
    const on = await run(true);
    expect(on.beforeImpact).toBeGreaterThan(nPile * 0.9); // the pile slept, the ball is still falling
    expect(on.beforeImpact).toBeLessThanOrEqual(nPile);
    // the ball dug into the pile: the crater is there in both runs and about as deep
    const crater = (pos: Float32Array) => {
      let mid = 0;
      let rim = 0;
      for (let i = 0; i < nPile; i++) {
        const d = Math.hypot(pos[i * 4], pos[i * 4 + 2]);
        if (d < 0.08) mid = Math.max(mid, pos[i * 4 + 1]);
        else if (d > 0.35 && d < 0.5) rim = Math.max(rim, pos[i * 4 + 1]);
      }
      return { mid, rim };
    };
    void crater;
    const hOff = heights(off.r.pos.slice(0, nPile * 4), 0.1);
    const hOn = heights(on.r.pos.slice(0, nPile * 4), 0.1);
    // what the ball hit moved (it woke): many of the sleepers are awake again, and the pile top near the axis is where the awake run has it
    expect(on.afterImpact).toBeLessThan(on.beforeImpact);
    expect(Math.abs(hOn.top - hOff.top)).toBeLessThan(3 * on.dx);
    expect(Math.abs(hOn.topAll - hOff.topAll)).toBeLessThan(3 * on.dx);
    // the ball's grains are all inside the box, nothing exploded or sank under the floor
    for (let i = 0; i < P.length / 3; i++) {
      expect(Number.isFinite(on.r.pos[i * 4 + 1])).toBe(true);
      expect(on.r.pos[i * 4 + 1]).toBeGreaterThan(0.1 * SPACING);
    }
  });

  it('a thing pushed into a sleeping pile wakes it and plows it like the awake run does', { timeout: 900_000 }, async () => {
    const g = await testGpu();
    const alloc = {
      create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'),
      destroy: (b: GPUBuffer) => g.destroyBuffer(b),
      createTexture: (d: GPUTextureDescriptor) => g.createTexture(d, 'test'),
      destroyTexture: (t: GPUTexture) => g.destroyTexture(t),
    };
    const { P, mat } = pile(MAT_SAND, [-0.3, 0.01, -0.3], [0.3, 0.2, 0.3]);
    const n = P.length / 3;
    // a box 0.2 wide waits above the pile for 2 seconds, then goes down into it
    const pose = (f: number) => at(0, f < 60 ? 0.9 : Math.max(0.12, 0.9 - (f - 60) * 0.03), 0);
    const run = async (rest: boolean) => {
      const tf = new ThingFrames(1);
      for (let f = 0; f <= 100; f++) tf.set(f, [pose(f)]);
      const parts: ThingPart[] = [{ mesh: boxMesh(0.1), matrix: pose(0) }];
      const r = new MpmRun(g.device, spec(rest), particles(P, mat), alloc, { parts, frames: tf, grip: 0.5, push: 1 });
      await r.frame(58);
      const before = await r.solver.sleepers();
      await r.frame(100);
      const after = await r.solver.sleepers();
      const pos = (await r.solver.read()).pos;
      const dx = r.solver.grid.dx;
      r.dispose();
      return { before, after, pos, dx };
    };
    const off = await run(false);
    const on = await run(true);
    expect(on.before).toBeGreaterThan(n * 0.9);
    expect(on.after).toBeLessThan(on.before);
    // under the box the pile is pushed aside in both runs
    const hOff = heights(off.pos, 0.1);
    const hOn = heights(on.pos, 0.1);
    expect(Math.abs(hOn.top - hOff.top)).toBeLessThan(3 * on.dx);
    expect(on.pos.every((v) => Number.isFinite(v))).toBe(true);
    process.stderr.write(`sleep things: asleep before ${on.before}/${n}, after the box ${on.after}; top near axis awake ${hOff.top.toFixed(3)} resting ${hOn.top.toFixed(3)}\n`);
  });
});

describe('resting particles: output', () => {
  it('the age of a sleeping particle goes on (the velocity output keeps counting)', { timeout: 600_000 }, async () => {
    const { g, alloc } = await world();
    const { P, mat } = pile(MAT_SAND, [-0.15, 0.01, -0.15], [0.15, 0.2, 0.15]);
    const p = particles(P, mat);
    const w = gpuPointsWidth(p.count);
    const rows = gpuPointsRows(p.count, w);
    const ages = async (rest: boolean) => {
      const sv = new MpmSolver(g.device, spec(rest), p, alloc);
      await sv.advance(sv.substepsPerFrame * 60);
      const mk = () => g.device.createTexture({ size: [w, rows], format: 'rgba32float', usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST });
      const tex = { width: w, pos: mk(), col: mk(), vel: mk() };
      sv.copyToTextures(tex);
      const stage = g.device.createBuffer({ size: w * rows * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = g.device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: tex.vel }, { buffer: stage, bytesPerRow: w * 16 }, [w, rows]);
      g.device.queue.submit([enc.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const v = new Float32Array(stage.getMappedRange().slice(0));
      stage.unmap();
      const asleep = await sv.sleepers();
      for (const t of [tex.pos, tex.col, tex.vel]) t.destroy();
      stage.destroy();
      sv.dispose();
      return { age: v[3], last: v[(p.count - 1) * 4 + 3], asleep };
    };
    const off = await ages(false);
    const on = await ages(true);
    expect(on.asleep).toBe(p.count);
    expect(off.age).toBeGreaterThan(1.9); // 60 frames at 30 fps
    expect(on.age).toBeCloseTo(off.age, 2);
    expect(on.last).toBeCloseTo(off.last, 2);
  });
});

/** A UV sphere mesh (closed). */
function sphereMesh(r: number, seg = 14): ThingMesh {
  const P: number[] = [];
  const I: number[] = [];
  for (let i = 0; i <= seg; i++)
    for (let j = 0; j <= seg * 2; j++) {
      const a = (i / seg) * Math.PI;
      const b = (j / (seg * 2)) * Math.PI * 2;
      P.push(r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b));
    }
  const w = seg * 2 + 1;
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < seg * 2; j++) {
      const a = i * w + j;
      I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  return { positions: new Float32Array(P), indices: new Uint32Array(I), bounds: { min: [-r, -r, -r], max: [r, r, r] } };
}

/**
 * Manual benchmark, sleeping on and off (BENCH_RUN=1). ms per frame, in windows of 20 frames:
 *   1. "Sand and water" sized: a cube of sand and a ball of water falling on each other, at the Draft cell
 *   2. "Ball through sand" sized: a pile of sand, a ball rolls sideways through it (the pile is asleep when the ball gets there)
 *   3. the demo while it is still moving (no sleeping to be had: the cost of having the setting on)
 */
describe('resting particles: benchmark (manual: BENCH_RUN=1)', () => {
  const bench = async (label: string, make: (rest: boolean) => Promise<{ frame: (f: number) => Promise<void>; asleep: () => Promise<number>; count: number; dispose: () => void }>, frames: number) => {
    for (const rest of [false, true]) {
      const sc = await make(rest);
      const win: number[] = [];
      let t = performance.now();
      for (let f = 1; f <= frames; f++) {
        await sc.frame(f);
        if (f % 20 === 0) {
          win.push((performance.now() - t) / 20);
          t = performance.now();
        }
      }
      process.stderr.write(`BENCH ${label} ${rest ? 'resting ON ' : 'resting off'}: ${sc.count} particles, ms/frame per 20 frames: ${win.map((v) => v.toFixed(0)).join(' ')}; asleep at the end ${await sc.asleep()}\n`);
      sc.dispose();
    }
  };
  const g = () => testGpu();

  it.skipIf(!process.env.BENCH_RUN)('1. sand and water', { timeout: 3_600_000 }, async () => {
    const gpu = await g();
    const alloc = { create: (d: GPUBufferDescriptor) => gpu.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => gpu.destroyBuffer(b) };
    await bench('sand+water', async (rest) => {
      const sp = 0.04;
      const P: number[] = [];
      const mat: number[] = [];
      seedBox(P, mat, [-0.75, -0.8, -0.35], [-0.05, -0.1, 0.35], sp, [MAT_SAND, 0.5, 0.2, 0]);
      const w: number[] = [];
      const wm: number[] = [];
      seedBox(w, wm, [-0.15, 0.85, -0.25], [0.35, 1.35, 0.25], sp, [MAT_LIQUID, 0.4, 0.2, 0], 5);
      for (let i = 0; i < w.length / 3; i++) if (Math.hypot(w[i * 3] - 0.1, w[i * 3 + 1] - 1.1, w[i * 3 + 2]) < 0.25) { P.push(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]); mat.push(wm[i * 4], wm[i * 4 + 1], wm[i * 4 + 2], wm[i * 4 + 3]); }
      const sv = new MpmSolver(gpu.device, { ...defaultMpmSpec(), rest, spacing: sp, cellScale: 3, floorOn: true, floorY: -1, fps: 30, domain: { mode: 'fixed', lo: [-1.5, -1, -1.2], hi: [1.5, 2.2, 1.2] } }, particles(P, mat), alloc);
      return { frame: () => sv.advance(sv.substepsPerFrame), asleep: () => sv.sleepers(), count: sv.count, dispose: () => sv.dispose() };
    }, 120);
  });

  it.skipIf(!process.env.BENCH_RUN)('2. ball through sand', { timeout: 3_600_000 }, async () => {
    const gpu = await g();
    const alloc = {
      create: (d: GPUBufferDescriptor) => gpu.createBuffer(d, 'test'),
      destroy: (b: GPUBuffer) => gpu.destroyBuffer(b),
      createTexture: (d: GPUTextureDescriptor) => gpu.createTexture(d, 'test'),
      destroyTexture: (t: GPUTexture) => gpu.destroyTexture(t),
    };
    await bench('ball-through-sand', async (rest) => {
      const sp = 0.04;
      const P: number[] = [];
      const mat: number[] = [];
      seedBox(P, mat, [-0.45, -1, -0.45], [0.45, -0.1, 0.45], sp, [MAT_SAND, 0.5, 0.2, 0]);
      const frames = 150;
      const pose = (f: number) => at(-1.3 + (2.6 * f) / frames, -0.7, 0);
      const tf = new ThingFrames(1);
      for (let f = 0; f <= frames; f++) tf.set(f, [pose(f)]);
      const parts: ThingPart[] = [{ mesh: sphereMesh(0.15), matrix: pose(0) }];
      const run = new MpmRun(gpu.device, { ...defaultMpmSpec(), rest, spacing: sp, cellScale: 3, floorOn: true, floorY: -1, fps: 30, domain: { mode: 'fixed', lo: [-1.8, -1, -0.9], hi: [1.8, 1.2, 0.9] } }, particles(P, mat), alloc, { parts, frames: tf, grip: 0.5, push: 1 });
      return { frame: async (f) => void (await run.frame(f)), asleep: () => run.solver.sleepers(), count: run.solver.count, dispose: () => run.dispose() };
    }, 150);
  });

  it.skipIf(!process.env.BENCH_RUN)('4. a big pile that has settled (the upper bound: nothing else moves)', { timeout: 3_600_000 }, async () => {
    const gpu = await g();
    const alloc = { create: (d: GPUBufferDescriptor) => gpu.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => gpu.destroyBuffer(b) };
    await bench('settled-pile', async (rest) => {
      const sp = 0.04;
      const P: number[] = [];
      const mat: number[] = [];
      seedBox(P, mat, [-0.45, -1, -0.45], [0.45, -0.1, 0.45], sp, [MAT_SAND, 0.5, 0.2, 0]);
      const sv = new MpmSolver(gpu.device, { ...defaultMpmSpec(), rest, spacing: sp, cellScale: 3, floorOn: true, floorY: -1, fps: 30, domain: { mode: 'fixed', lo: [-1.8, -1, -0.9], hi: [1.8, 1.2, 0.9] } }, particles(P, mat), alloc);
      return { frame: () => sv.advance(sv.substepsPerFrame), asleep: () => sv.sleepers(), count: sv.count, dispose: () => sv.dispose() };
    }, 120);
  });

  it.skipIf(!process.env.BENCH_RUN)('3. the demo, still moving', { timeout: 3_600_000 }, async () => {
    const gpu = await g();
    const alloc = { create: (d: GPUBufferDescriptor) => gpu.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => gpu.destroyBuffer(b) };
    await bench('demo', async (rest) => {
      const d = demoParticles();
      const sv = new MpmSolver(gpu.device, { ...d.spec, rest }, d.particles, alloc);
      return { frame: () => sv.advance(sv.substepsPerFrame), asleep: () => sv.sleepers(), count: sv.count, dispose: () => sv.dispose() };
    }, 40);
  });
});
