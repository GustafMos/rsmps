/**
 * The "Loop seam" setting of the simulation nodes: no jump at the seam, play = scrub, projects from before the setting unchanged, and
 * the stored (Cache simulation) frames are the live ones.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { addNode, connect, createGraph } from '../graph';
import { harness, LOOP_SEAM_OK, testGpu } from '../testing';
import type { GraphDoc, ImageValue, ModelValue, PointsValue, ProcessCtx } from '../types';
import { gpuPointsTextures, pointsOnCpu } from './points-gpu';
import { runPointsCache } from './points-sim/cache';
import { PointsSimRun, clearPointsRuns } from './points-sim/run';
import { PackedPlayer } from './points-sim/solver';
import { dissolveAt, warmSteps } from './points-sim/spec';
import { specOf } from '../nodes/points/simulate-points.node';
import { GasRun, clearGasRuns, gasSeam } from './gas/sim';
import { runGasCache } from './gas/node-run';
import { blastGeo, blastSpec, fireGeo, fireSpec, type BlastParams, type FireParams } from './gas/looks';
import fire from '../nodes/elements/smoke-fire-3d.node';
import blast from '../nodes/elements/explosion-3d.node';
import { clearClothRuns } from './cloth/run';
import { seamFrames, seamLoopFrames } from './loop-seam';

const FPS = 30;
const L = 60;
const X = seamFrames(FPS, L); // 15
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
afterAll(async () => {
  const g = await testGpu();
  clearPointsRuns(g.device);
  clearGasRuns(g.device);
  clearClothRuns();
});

/** A graph with one node `n` in a looping project; `seam` undefined = a node saved before the setting. */
async function looping(type: string, params: Record<string, unknown>, seam: 'blend' | 'restart' | undefined, frames = L, size = 64, character = false) {
  const t = await H();
  const base = createGraph('t');
  const g: GraphDoc = { ...base, project: { ...base.project, width: size, height: size, referenceSide: size, fps: FPS, duration: frames / FPS, loop: true } };
  const a = addNode(g, t.registry, type, undefined, params);
  a.node.id = 'n';
  if (seam) a.node.params.loopSeam = seam;
  else delete a.node.params.loopSeam;
  if (!character) return { t, graph: a.graph };
  // a character that turns to and fro once per loop, so the cape has to follow a moving body
  const b = addNode(a.graph, t.registry, 'character-3d');
  b.node.id = 'c';
  const c = addNode(b.graph, t.registry, 'animate', undefined, { wave: 'sine', cycles: 1, from: -40, to: 40 });
  c.node.id = 'turn';
  const turned = connect(c.graph, t.registry, { node: 'turn', port: 'value' }, { node: 'c', port: 'rotY' });
  return { t, graph: connect(turned, t.registry, { node: 'c', port: 'model' }, { node: 'n', port: 'character' }) };
}
type W = Awaited<ReturnType<typeof looping>>;
const value = (w: W, f: number, port: string) => w.t.evalGraph(w.graph, 'n', { seconds: f / FPS, port });

async function points(w: W, f: number): Promise<Float32Array> {
  const c = await pointsOnCpu(w.t.gpu.facade(), (await value(w, f, 'points')) as unknown as PointsValue);
  const size = c.attrs.size.data;
  const out = new Float32Array(c.count * 4);
  for (let i = 0; i < c.count; i++) out.set([c.P[i * 3], c.P[i * 3 + 1], c.P[i * 3 + 2], size[i]], i * 4);
  return out;
}
const same = (a: ArrayBufferView, b: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
const alive = (p: Float32Array) => {
  let n = 0;
  for (let i = 3; i < p.length; i += 4) if (p[i] > 0) n++;
  return n;
};
/** The living points as a sorted list, so two states compare whatever slots the points use. */
const rows = (pos: Float32Array, vel: Float32Array) => {
  const out: string[] = [];
  for (let i = 0; i < pos.length; i += 4) if (pos[i + 3] > 0) out.push([...pos.subarray(i, i + 4), ...vel.subarray(i, i + 4)].join(' '));
  return out.sort();
};
/** Draw Points over the node's output, so the seam can be measured as a picture. */
async function drawn(params: Record<string, unknown>, seam: 'blend' | 'restart') {
  const w = await looping('simulate-points', params, seam, L, 96);
  const a = addNode(w.graph, w.t.registry, 'draw-points', undefined, {});
  a.node.id = 'd';
  const graph = connect(a.graph, w.t.registry, { node: 'n', port: 'points' }, { node: 'd', port: 'points' });
  const pix: Uint8ClampedArray[] = [];
  for (let f = 0; f < L; f++) pix.push((await w.t.pixels((await w.t.evalGraph(graph, 'd', { seconds: f / FPS, port: 'image' })) as ImageValue)).data);
  const dist = (x: Uint8ClampedArray, y: Uint8ClampedArray) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length;
  const steps = pix.map((p, i) => dist(p, pix[(i + 1) % L]));
  return { wrap: steps[L - 1], max: Math.max(...steps.slice(0, L - 1)) };
}

describe('loop seam: Simulate Points', () => {
  const fountain = { maxPoints: 3000, rate: 1500, life: 1.5, size: 0.06, swirl: 1.2, swirlChange: 1 };

  it('a flowing fountain is exactly periodic: the state one loop on is the state of frame 0', { timeout: 300_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    // fewer slots than points born in a lifetime too: the newest still never overwrites a younger one
    // one loop per point, two (lifespan longer than the loop), and more births than slots
    for (const [maxPoints, life] of [[6000, 1.5], [6000, 2.6], [1500, 1.5]]) {
      const s = specOf({ ...fountain, maxPoints, life, floorOn: true }, FPS, false, false, false, L);
      expect(s.loopSteps).toBe(L);
      expect(warmSteps(s)).toBeGreaterThan(s.life * 1.3 * FPS);
      const run = new PointsSimRun(g.device, s, null, alloc);
      await run.ensure(0);
      const a = await run.solver.read();
      await run.ensure(L);
      const b = await run.solver.read();
      const A = rows(a.pos, a.vel);
      expect(A.length).toBeGreaterThan(1000);
      expect(rows(b.pos, b.vel)).toEqual(A);
      // with a slot of its own for every point of the loop the state is the same slot for slot, so the drawing order does not change
      if (maxPoints === 6000 && life === 1.5) expect(same(a.vel.subarray(3, 4), b.vel.subarray(3, 4)) && rows(a.pos, a.vel).length === rows(b.pos, b.vel).length && a.pos.every((v, i) => a.pos[(i | 3)] <= 0 || v === b.pos[i])).toBe(true);
      run.dispose();
    }
  });

  it('the seam step is an ordinary step (Start over jumps)', { timeout: 600_000 }, async () => {
    const params = { ...fountain, swirl: 3 };
    const blend = await drawn(params, 'blend');
    const restart = await drawn({ ...params, flowing: false }, 'restart');
    expect(blend.wrap).toBeLessThan(blend.max * LOOP_SEAM_OK);
    expect(restart.wrap).toBeGreaterThan(restart.max * LOOP_SEAM_OK);
  });

  it('a burst still alive at the end dissolves into frame 0: no jump, and frames before the window are untouched', { timeout: 600_000 }, async () => {
    const burst = { born: 'start', amount: 1500, maxPoints: 2000, life: 10, size: 0.06, gravity: 1, floorOn: false };
    const blend = await drawn(burst, 'blend');
    const restart = await drawn(burst, 'restart');
    expect(blend.wrap).toBeLessThan(restart.wrap * 0.4);
    const a = await looping('simulate-points', burst, 'blend');
    const b = await looping('simulate-points', burst, 'restart');
    for (const f of [0, 20, L - X - 1]) expect(same(await points(a, f), await points(b, f))).toBe(true);
    expect(same(await points(a, L - 4), await points(b, L - 4))).toBe(false);
  });

  it('play = scrub inside the window and after the wrap', { timeout: 300_000 }, async () => {
    const burst = { born: 'start', amount: 1500, maxPoints: 2000, life: 10 };
    for (const params of [burst, fountain]) {
      const w = await looping('simulate-points', params, 'blend');
      const played: Float32Array[] = [];
      for (let f = 0; f < L; f++) played[f] = await points(w, f);
      const wrapped = await points(w, L);
      clearPointsRuns(w.t.gpu.device);
      const cold = await looping('simulate-points', params, 'blend');
      expect(same(await points(cold, L - 5), played[L - 5])).toBe(true);
      expect(same(await points(cold, 0), played[0])).toBe(true);
      expect(same(wrapped, played[0])).toBe(true);
    }
  });

  it('a project from before the setting is Start over; a burst that has died out is the same either way', { timeout: 300_000 }, async () => {
    const old = await looping('simulate-points', fountain, undefined);
    const over = await looping('simulate-points', fountain, 'restart');
    for (const f of [0, 30, L - 3]) expect(same(await points(old, f), await points(over, f))).toBe(true);
    expect(seamLoopFrames(undefined, true, L / FPS, FPS)).toBe(0);
    expect(specOf({ ...fountain }, FPS).loopSteps).toBeUndefined();
    const gone = { born: 'start', amount: 500, maxPoints: 1000, life: 0.5, lifeSpread: 0.2 };
    expect(dissolveAt(specOf(gone, FPS), L, L - 2)).toBe(0);
    const a = await looping('simulate-points', gone, 'blend');
    const b = await looping('simulate-points', gone, 'restart');
    for (const f of [0, 5, L - X, L - 2, L - 1]) expect(same(await points(a, f), await points(b, f))).toBe(true);
    expect(alive(await points(a, L - 2))).toBe(0);
  });

  it('cached frames are the live frames, seam included', { timeout: 300_000 }, async () => {
    const g = await testGpu();
    const alloc = { create: (d: GPUBufferDescriptor) => g.createBuffer(d, 'test'), destroy: (b: GPUBuffer) => g.destroyBuffer(b) };
    for (const params of [{ born: 'start', amount: 800, maxPoints: 1000, life: 10 }, { ...fountain, maxPoints: 1000 }]) {
      const s = specOf({ ...params, loopSeam: 'blend' }, FPS, false, false, false, L);
      const chunks: Uint32Array[] = [];
      const job = { frames: L, fps: FPS, gpu: g.facade(), yield: async () => {}, progress: () => {}, store: { array: (_n: string, a: Uint32Array) => void chunks.push(a) }, pull: async () => ({ value: null, release() {} }) } as unknown as ProcessCtx;
      await runPointsCache(job, s, 'sig', L);
      const run = new PointsSimRun(g.device, s, null, alloc);
      for (const f of [0, 20, L - 7, L - 1]) {
        await run.ensure(f);
        const u = s.loopSteps ? 0 : dissolveAt(s, L, f);
        const live = await run.solver.readPacked(u > 0 && run.dissolve(u));
        expect(same(chunks[0].subarray(f * live.length, (f + 1) * live.length), live), `frame ${f}`).toBe(true);
      }
      run.dispose();
    }
  });
});

describe('loop seam: Simulate Points with a picture that moves', () => {
  /** A white bar that slides to the right all loop long, so the end of the loop does not meet its start. */
  const bar = defineNode({
    id: 'test-seam-bar',
    title: 'bar',
    category: 'input',
    description: 'a bar that moves',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render: (ctx) => ({
      image: ctx.gpu.pass({
        label: 'test-seam-bar',
        size: ctx.canvas,
        uniforms: { shift: 0.35 * ctx.time.seconds },
        wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let x = uv.x - u.shift; return select(vec4f(0.0), vec4f(1.0), x > 0.05 && x < 0.45 && uv.y > 0.5 && uv.y < 0.58); }',
      }),
    }),
  });

  it('a fountain over a moving Bump into picture is not periodic but dissolves: no jump, play = scrub, cache = live', { timeout: 900_000 }, async () => {
    const t = await harness([bar]);
    clearPointsRuns(t.gpu.device);
    const params = { maxPoints: 2000, rate: 1500, life: 1.5, size: 0.06, swirl: 1.2, swirlChange: 1 };
    const build = (seam: 'blend' | 'restart') => {
      const base = createGraph('t');
      let g: GraphDoc = { ...base, project: { ...base.project, width: 96, height: 96, referenceSide: 96, fps: FPS, duration: L / FPS, loop: true } };
      for (const [id, type, p] of [['pic', 'test-seam-bar', {}], ['n', 'simulate-points', { ...params, loopSeam: seam }], ['d', 'draw-points', {}]] as const) {
        const a = addNode(g, t.registry, type, undefined, p);
        a.node.id = id;
        g = a.graph;
      }
      g = connect(g, t.registry, { node: 'pic', port: 'image' }, { node: 'n', port: 'collide' });
      return connect(g, t.registry, { node: 'n', port: 'points' }, { node: 'd', port: 'points' });
    };
    const graph = build('blend');
    const at = async (g: GraphDoc, f: number) => {
      const c = await pointsOnCpu(t.gpu.facade(), (await t.evalGraph(g, 'n', { seconds: f / FPS, port: 'points' })) as PointsValue);
      return { P: c.P, size: c.attrs.size.data as Float32Array };
    };
    const seam = async (g: GraphDoc) => {
      const pix: Uint8ClampedArray[] = [];
      for (let f = 0; f < L; f++) pix.push((await t.pixels((await t.evalGraph(g, 'd', { seconds: f / FPS, port: 'image' })) as ImageValue)).data);
      const steps = pix.map((p, i) => p.reduce((s, v, j) => s + Math.abs(v - pix[(i + 1) % L][j]), 0) / p.length);
      return { wrap: steps[L - 1], max: Math.max(...steps.slice(0, L - 1)) };
    };
    const blend = await seam(graph);
    expect(blend.wrap).toBeLessThan(blend.max * LOOP_SEAM_OK);
    clearPointsRuns(t.gpu.device);
    t.engine.clear();
    const restart = await seam(build('restart'));
    expect(blend.wrap).toBeLessThan(restart.wrap);

    clearPointsRuns(t.gpu.device);
    t.engine.clear();
    const played: Awaited<ReturnType<typeof at>>[] = [];
    for (let f = 0; f < L; f++) played[f] = await at(graph, f);
    // after the wrap (from the copy of frame 0) and from cold
    for (const f of [L, L + 20]) expect(same((await at(graph, f)).P, played[f - L].P), `wrap ${f}`).toBe(true);
    clearPointsRuns(t.gpu.device);
    t.engine.clear();
    // (20 first: one preview render steps at most 48 frames of a changing picture)
    for (const f of [20, L - 5, 0]) expect(same((await at(graph, f)).P, played[f].P), `scrub ${f}`).toBe(true);

    // the cache job decides the same: its frames are the live ones
    const chunks: Uint32Array[] = [];
    const job = {
      frames: L,
      fps: FPS,
      gpu: { device: t.gpu.device, read: (img: ImageValue, straight?: boolean) => t.gpu.read(img, straight) },
      yield: async () => {},
      progress: () => {},
      store: { array: (_n: string, a: Uint32Array) => void chunks.push(a) },
      pull: async (name: string, when: { frame: number }) => {
        const r = name === 'collide' ? await t.engine.evaluate({ graph, node: 'pic', seconds: when.frame / FPS, quality: 'final' }) : null;
        return { value: r?.value ?? null, varies: r?.varies, release: () => {} };
      },
    } as unknown as ProcessCtx;
    await runPointsCache(job, specOf({ ...params, loopSeam: 'blend' }, FPS, false, false, false, L), 'sig', L);
    const player = new PackedPlayer(t.gpu.device, params.maxPoints);
    const tex = t.gpu.scoped(() => gpuPointsTextures(t.gpu.facade(), params.maxPoints, false));
    for (const f of [0, 20, L - 7, L - 1]) {
      player.show(chunks[0], f * params.maxPoints * 3, tex);
      const back = await pointsOnCpu(t.gpu.facade(), { kind: 'points', count: params.maxPoints, P: new Float32Array(0), attrs: {}, gpu: tex });
      let worst = 0;
      for (let i = 0; i < params.maxPoints; i++) if (played[f].size[i] > 0) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(back.P[i * 3 + c] - played[f].P[i * 3 + c]));
      expect(worst, `frame ${f}`).toBeLessThan(0.005);
    }
    player.dispose();
  });
});

const fireParams = { ...(Object.fromEntries(Object.entries(fire.params).map(([k, d]) => [k, (d as { default: unknown }).default])) as unknown as FireParams) };
const blastParams = { ...(Object.fromEntries(Object.entries(blast.params).map(([k, d]) => [k, (d as { default: unknown }).default])) as unknown as BlastParams) };
const small = <T extends { iterations: number }>(s: T): T => ({ ...s, iterations: 6 });

describe('loop seam: Smoke & Fire 3D and Explosion 3D', () => {
  const spec = small(fireSpec(fireParams, fireGeo(fireParams, -1), FPS));
  const read = async (run: GasRun, f: number, seam: ReturnType<typeof gasSeam>, velocity = false) => {
    await run.ensure(f, undefined, undefined, seam);
    const g = run.solver.device;
    const out = run.output(f, velocity);
    const bytes = run.solver.cells * 16;
    const grab = async (buffer: GPUBuffer) => {
      const stage = g.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const enc = g.createCommandEncoder();
      enc.copyBufferToBuffer(buffer, 0, stage, 0, bytes);
      g.queue.submit([enc.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const v = new Float32Array(stage.getMappedRange().slice(0));
      stage.destroy();
      return v;
    };
    return { field: await grab(out.field), velocity: await grab(out.velocity) };
  };
  /** Mean difference of density and heat between two fields. */
  const step = (a: Float32Array, b: Float32Array) => {
    let s = 0;
    for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]);
    return s / (a.length / 4);
  };

  it('the wrap is an ordinary step, frames before the window are untouched, and frame 0 comes back from the copy bit for bit', { timeout: 600_000 }, async () => {
    const g = await testGpu();
    const seam = gasSeam(spec, L)!;
    expect(seam.frames).toBe(X);
    const run = new GasRun(g.device, spec);
    const plain = new GasRun(g.device, spec);
    const fields: Float32Array[] = [];
    for (let f = 0; f < L; f++) fields[f] = (await read(run, f, seam)).field;
    const steps = fields.map((a, i) => step(a, fields[(i + 1) % L]));
    expect(steps[L - 1]).toBeLessThan(Math.max(...steps.slice(0, L - 1)) * LOOP_SEAM_OK);
    for (const f of [0, 20, L - X - 1]) expect(same(fields[f], (await read(plain, f, null)).field)).toBe(true);
    const jump = step((await read(plain, L - 1, null)).field, fields[0]);
    expect(steps[L - 1]).toBeLessThan(jump * 0.5);
    // the wrap starts from the copy of frame 0: the same numbers as from empty, and so is playing on from it
    const cold = new GasRun(g.device, spec);
    expect(same((await read(run, 0, seam)).field, fields[0])).toBe(true);
    expect(same((await read(run, 12, seam)).field, fields[12])).toBe(true);
    // play = scrub in the window
    expect(same((await read(cold, L - 4, seam)).field, fields[L - 4])).toBe(true);
    for (const r of [run, plain, cold]) r.solver.dispose();
  });

  it('a fire that starts from nothing and an explosion fade out to the empty box; velocity follows', { timeout: 600_000 }, async () => {
    const g = await testGpu();
    for (const s of [{ ...spec, warmup: 0 }, small(blastSpec(blastParams, blastGeo(blastParams, -1), FPS))]) {
      const seam = gasSeam(s, L, true)!;
      const run = new GasRun(g.device, s);
      const total = (a: Float32Array) => step(a, new Float32Array(a.length));
      const before = total((await read(run, L - seam.frames - 1, seam, true)).field);
      const last = total((await read(run, L - 1, seam, true)).field);
      expect(before).toBeGreaterThan(0);
      expect(last).toBeLessThan(before * 0.1);
      run.solver.dispose();
    }
  });

  it('points as the source: the wrap gives the frame 0 of a cold start', { timeout: 600_000 }, async () => {
    const g = await testGpu();
    const s = { ...spec, pts: true };
    const emission = new Float32Array(s.nx * s.ny * s.nz * 4);
    for (let k = 17; k < 23; k++) for (let j = 2; j < 6; j++) for (let i = 17; i < 23; i++) emission.set([1, 1, 0, 0], (i + s.nx * (j + s.ny * k)) * 4);
    const seam = gasSeam(s, L)!;
    const run = new GasRun(g.device, s);
    await run.ensure(0, emission, undefined, seam);
    const first = await run.solver.readFields();
    expect(step(first, new Float32Array(first.length))).toBeGreaterThan(0);
    await run.ensure(30, emission, undefined, seam);
    await run.ensure(0, emission, undefined, seam);
    expect(same(await run.solver.readFields(), first)).toBe(true);
    run.solver.dispose();
  });

  it('cached frames are the live frames, seam included', { timeout: 600_000 }, async () => {
    const g = await testGpu();
    const chunks: Uint8Array[] = [];
    const job = { gpu: { device: g.device }, frames: L, yield: async () => {}, progress: () => {}, store: { array: (_n: string, d: Uint8Array) => void chunks.push(d) } } as unknown as ProcessCtx;
    const made = await runGasCache(job, spec, undefined, undefined, L);
    expect((made.meta as { sig: string }).sig).toContain(`|loop:${L}`);
    const run = new GasRun(g.device, spec);
    const cells = run.solver.cells;
    for (const f of [0, L - 9, L - 1]) {
      await run.ensure(f, undefined, undefined, gasSeam(spec, L));
      const live = await run.solver.readPacked(run.output(f, false).field);
      expect(same(chunks[0].subarray(f * cells * 2, (f + 1) * cells * 2), live), `frame ${f}`).toBe(true);
    }
    run.solver.dispose();
  });
});

describe('loop seam: Flag and Cape', () => {
  const cloth = async (w: W, f: number, character: boolean) => {
    const m = (await value(w, f, 'model')) as ModelValue;
    return Float32Array.from((character ? m.parts[m.parts.length - 1] : m.parts[0]).mesh.positions);
  };
  const far = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

  for (const [type, character] of [['flag', false], ['cape', true]] as const) {
    it(`${type}: the wrap is an ordinary step, play = scrub, and a project from before the setting starts over`, { timeout: 900_000 }, async () => {
      const params = { quality: 'phone', ...(type === 'cape' ? { wind: 4 } : {}) };
      const w = await looping(type, params, 'blend', L, 64, character);
      const played: Float32Array[] = [];
      for (let f = 0; f < L; f++) played[f] = await cloth(w, f, character);
      const steps = played.map((a, i) => far(a, played[(i + 1) % L]));
      expect(steps[L - 1]).toBeLessThan(Math.max(...steps.slice(0, L - 1)) * LOOP_SEAM_OK);
      expect(Math.max(...steps)).toBeGreaterThan(0);
      clearClothRuns();
      for (const f of [L - 4, 0, 20]) expect(same(await cloth(w, f, character), played[f]), `frame ${f}`).toBe(true);
      const old = await looping(type, params, undefined, L, 64, character);
      const over = await looping(type, params, 'restart', L, 64, character);
      for (const f of [0, 20, L - 1]) expect(same(await cloth(old, f, character), await cloth(over, f, character))).toBe(true);
    });
  }
});
