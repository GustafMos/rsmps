/** Simulate Points, "Bump into picture" with a picture that changes: the field built on the card, and the simulation following it. */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { pointsOnCpu } from '../../lib/points-gpu';
import { runPointsCache } from '../../lib/points-sim/cache';
import { colliderFromPixels } from '../../lib/points-sim/collider';
import { GpuField } from '../../lib/points-sim/field-gpu';
import { PointsSimRun, clearPointsRuns } from '../../lib/points-sim/run';
import { PackedPlayer, type SimAlloc } from '../../lib/points-sim/solver';
import { gpuPointsTextures } from '../../lib/points-gpu';
import { harness, testGpu, type Harness } from '../../testing';
import type { GraphDoc, ImageValue, PointsValue } from '../../types';
import { specOf } from './simulate-points.node';

let barDraws = 0;
/** What the "camera" sees right now (it changes without any setting changing). */
let liveShift = 0;
/** A white bar on nothing (rows 36..44 of 64, columns 32..96 of 128). `move` pixels a second to the right after `from` seconds. */
const barWgsl = `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = uv * vec2f(128.0, 64.0) - vec2f(u.shift, 0.0);
  let on = q.x >= 32.0 && q.x < 96.0 && q.y >= 36.0 && q.y < 44.0;
  return select(vec4f(0.0), vec4f(1.0), on);
}`;
const bar = defineNode({
  id: 'test-bar',
  title: 'bar',
  category: 'input',
  description: 'a bar that may move',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {
    move: { type: 'number', default: 0, label: 'Move' },
    from: { type: 'number', default: 1.5, label: 'From' },
  },
  render: (ctx) => {
    barDraws++;
    const shift = ctx.params.move ? ctx.params.move * Math.max(0, ctx.time.seconds - ctx.params.from) : 0;
    return { image: ctx.gpu.pass({ label: 'test-bar', size: ctx.canvas, uniforms: { shift }, wgsl: barWgsl }) };
  },
});
/** The same bar from a "live source": it moves when its setting is changed, and carries a live tick. */
const liveBar = defineNode({
  id: 'test-live-bar',
  title: 'live bar',
  category: 'input',
  description: 'a bar from a live source',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  render: (ctx) => ({ image: ctx.gpu.pass({ label: 'test-live-bar', size: ctx.canvas, uniforms: { shift: liveShift }, wgsl: barWgsl }) }),
});

const PARAMS = { born: 'start', amount: 60, maxPoints: 1000, speed: 0, randomSpeed: 0, gravity: 10, drag: 0, swirl: 0, life: 100, lifeSpread: 0, floorOn: false, floorY: 0.9, grip: 1, thickness: 0.03, leaveEdge: false, inherit: false };

function graph(h: Harness, source: string, params: Record<string, unknown>): { g: GraphDoc; sim: string; pic: string } {
  let g = createGraph();
  g.project = { ...g.project, width: 128, height: 64, fps: 30, duration: 4, loop: false };
  const a = addNode(g, h.registry, source, { x: 0, y: 0 }, params);
  const b = addNode(a.graph, h.registry, 'simulate-points', { x: 300, y: 0 }, PARAMS);
  g = connect(b.graph, h.registry, { node: a.node.id, port: 'image' }, { node: b.node.id, port: 'collide' });
  return { g, sim: b.node.id, pic: a.node.id };
}

async function state(h: Harness, g: GraphDoc, sim: string, frame: number): Promise<{ P: Float32Array; size: Float32Array }> {
  const v = (await h.evalGraph(g, sim, { seconds: frame / 30 })) as PointsValue;
  const c = await pointsOnCpu(h.gpu.facade(), v);
  return { P: c.P, size: c.attrs.size.data as Float32Array };
}
const bytes = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const meanY = (s: { P: Float32Array; size: Float32Array }) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < s.size.length; i++) if (s.size[i] > 0) (sum += s.P[i * 3 + 1]), n++;
  expect(n).toBe(60);
  return sum / n;
};
const fresh = async () => {
  const h = await harness([bar, liveBar]);
  clearPointsRuns(h.gpu.device);
  return h;
};
const allocOf = (g: Awaited<ReturnType<typeof testGpu>>): SimAlloc => ({
  create: (d) => g.createBuffer(d, 'test'), destroy: (b) => g.destroyBuffer(b),
  createTexture: (d) => g.createTexture(d, 'test'), destroyTexture: (t) => g.destroyTexture(t),
});

describe('simulate-points: the field built on the card', () => {
  const cases: [string, number, number, (x: number, y: number) => [number, number, number, number]][] = [
    ['shape by transparency', 160, 90, (x, y) => ((x - 50) ** 2 + (y - 40) ** 2 < 400 || (x > 100 && x < 150 && y > 60 && y < 66) ? [20, 20, 20, 255] : [255, 255, 255, 0])],
    ['soft edges and half see-through', 200, 120, (x, y) => [200, 90, 30, Math.max(0, Math.min(255, Math.round((40 - Math.hypot(x - 90, y - 60)) * 16 + 128)))]],
    ['no transparency: brightness', 300, 200, (x, y) => (Math.abs(x - 150) + Math.abs(y - 100) < 70 || x % 90 === 3 ? [230, 230, 200, 255] : [40, 20, 60, 255])],
    ['larger than the grid', 1500, 900, (x, y) => (Math.hypot(x - 500, y - 450) < 220 || (x > 900 && x < 1400 && y > 700 - (x - 900) / 2 && y < 760 - (x - 900) / 2) ? [255, 255, 255, 255] : [0, 0, 0, 0])],
    ['nothing solid', 64, 64, () => [0, 0, 0, 0]],
    ['all solid', 64, 64, () => [255, 255, 255, 255]],
  ];
  it.each(cases)('matches the processor field: %s', { timeout: 120_000 }, async (_name, w, hgt, fn) => {
    const h = await harness();
    const image = h.fromFn(w, hgt, fn);
    const cpu = colliderFromPixels(await h.gpu.read(image, true), w, hgt);
    const field = new GpuField(h.gpu.device, allocOf(h.gpu));
    const made = field.build(image);
    expect(made.geom).toMatchObject({ gw: cpu.gw, gh: cpu.gh, cell: cpu.cell, halfW: cpu.halfW, halfH: cpu.halfH });
    const perRow = Math.ceil((cpu.gw * 4) / 256) * 256;
    const stage = h.gpu.createBuffer({ size: perRow * cpu.gh, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }, 'test');
    const enc = h.gpu.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: made.texture }, { buffer: stage, bytesPerRow: perRow }, [cpu.gw, cpu.gh]);
    h.gpu.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(stage.getMappedRange().slice(0));
    stage.unmap();
    let worst = 0;
    let flips = 0;
    for (let y = 0; y < cpu.gh; y++)
      for (let x = 0; x < cpu.gw; x++) {
        const a = cpu.field[y * cpu.gw + x];
        const b = out[(y * perRow) / 4 + x];
        if (Math.abs(a) > cpu.cell) worst = Math.max(worst, Math.abs(a - b));
        if (Math.abs(a) > cpu.cell / 2 && Math.sign(a) !== Math.sign(b)) flips++;
      }
    console.log(`[field] ${_name}: ${cpu.gw}x${cpu.gh}, worst ${(worst / cpu.cell).toFixed(3)} cells, sign flips ${flips}`);
    expect(worst).toBeLessThanOrEqual(cpu.cell);
    expect(flips).toBe(0);
    field.dispose();
    h.gpu.destroyBuffer(stage);
  });
});

describe('simulate-points: a picture that changes', () => {
  it('a still picture gives the same bytes as the field read on the processor, and is drawn once', { timeout: 120_000 }, async () => {
    const h = await fresh();
    const { g, sim, pic } = graph(h, 'test-bar', {});
    barDraws = 0;
    const node: Awaited<ReturnType<typeof state>>[] = [];
    for (let f = 0; f <= 45; f++) node.push(await state(h, g, sim, f));
    expect(barDraws).toBe(1);
    // the path as it was: the processor field of the picture, one run
    const image = (await h.evalGraph(g, pic)) as ImageValue;
    const data = colliderFromPixels(await h.gpu.read(image, true), 128, 64);
    const run = new PointsSimRun(h.gpu.device, specOf(PARAMS, 30, true), null, allocOf(h.gpu), h.gpu.device, data);
    await run.ensure(45);
    const r = await run.solver.read();
    for (let i = 0; i < 1000; i++) for (let c = 0; c < 3; c++) if (node[45].size[i] > 0) expect(node[45].P[i * 3 + c]).toBe(r.pos[i * 4 + c]);
    expect(meanY(node[45])).toBeGreaterThan(-0.2);
    run.dispose();
  });

  it('points resting on a bar fall when it moves away', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const still = graph(h, 'test-bar', {});
    const moving = graph(h, 'test-bar', { move: 160 });
    let s = await state(h, still.g, still.sim, 0);
    let m = await state(h, moving.g, moving.sim, 0);
    for (let f = 1; f <= 75; f++) {
      if (f === 45) {
        s = await state(h, still.g, still.sim, f);
        clearPointsRuns(h.gpu.device);
        for (let k = 0; k <= f; k++) m = await state(h, moving.g, moving.sim, k);
        expect(meanY(m)).toBeCloseTo(meanY(s), 2); // the bar has not left yet
      } else if (f > 45) m = await state(h, moving.g, moving.sim, f);
    }
    expect(meanY(s)).toBeGreaterThan(-0.2);
    expect(meanY(m)).toBeLessThan(-1.5);
  });

  it('scrub equals play, also when a far jump is done in pieces', { timeout: 240_000 }, async () => {
    const h = await fresh();
    const { g, sim } = graph(h, 'test-bar', { move: 40, from: 0.5 });
    let played = await state(h, g, sim, 0);
    const at: Record<number, Float32Array> = {};
    for (let f = 1; f <= 100; f++) {
      played = await state(h, g, sim, f);
      if (f === 30 || f === 100) at[f] = played.P;
    }
    // back to a frame behind: rebuilt from the start
    expect(bytes((await state(h, g, sim, 30)).P).equals(bytes(at[30]))).toBe(true);
    // a fresh start straight at a far frame: more pictures than one render takes, so it says it is catching up
    clearPointsRuns(h.gpu.device);
    h.engine.clear();
    let r = await h.engine.evaluate({ graph: g, node: sim, seconds: 100 / 30 });
    expect(r.provisional?.get(sim)).toMatch(/Catching up/);
    for (let i = 0; i < 5 && r.provisional; i++) r = await h.engine.evaluate({ graph: g, node: sim, seconds: 100 / 30 });
    expect(r.provisional).toBeUndefined();
    const jumped = await pointsOnCpu(h.gpu.facade(), r.value as PointsValue);
    expect(bytes(jumped.P).equals(bytes(at[100]))).toBe(true);
  });

  it('a live picture: the newest one is used and the simulation does not start over', { timeout: 180_000 }, async () => {
    const h = await fresh();
    const { g, sim, pic } = graph(h, 'test-live-bar', {});
    let tick = 0;
    const live = (shift: number): GraphDoc => {
      liveShift = shift;
      return { ...g, nodes: g.nodes.map((n) => (n.id === pic ? { ...n, params: { ...n.params, liveTick: String(++tick) } } : n)) };
    };
    let s = await state(h, live(0), sim, 0);
    for (let f = 1; f <= 45; f++) s = await state(h, live(0), sim, f);
    expect(meanY(s)).toBeGreaterThan(-0.2);
    for (let f = 46; f <= 75; f++) s = await state(h, live(200), sim, f);
    // fell for one second from where it lay (a restart would have it 18 units down)
    expect(meanY(s)).toBeLessThan(-2);
    expect(meanY(s)).toBeGreaterThan(-8);
  });

  it('Cache simulation with a moving picture stores what live play shows', { timeout: 240_000 }, async () => {
    const h = await fresh();
    const { g, sim, pic } = graph(h, 'test-bar', { move: 40, from: 0.5 });
    const chunks: Uint32Array[] = [];
    const job = {
      frames: 50,
      fps: 30,
      // what the app's jobs offer: the card and reading back, no allocator
      gpu: { device: h.gpu.device, read: (img: ImageValue, straight?: boolean) => h.gpu.read(img, straight) },
      yield: async () => undefined,
      progress: () => undefined,
      store: { array: (_n: string, a: Uint32Array) => void chunks.push(a) },
      pull: async (name: string, at: { frame: number }) => ({ value: name === 'collide' ? await h.evalGraph(g, pic, { seconds: at.frame / 30, quality: 'final' }) : null, release: () => undefined }),
    } as never;
    await runPointsCache(job, specOf(PARAMS, 30), 'sig');
    let live = await state(h, g, sim, 0);
    for (let f = 1; f <= 49; f++) live = await state(h, g, sim, f);
    const cap = PARAMS.maxPoints;
    const player = new PackedPlayer(h.gpu.device, PARAMS.maxPoints);
    const tex = h.gpu.scoped(() => gpuPointsTextures(h.gpu.facade(), PARAMS.maxPoints, false));
    player.show(chunks[0], 49 * cap * 3, tex);
    const back = await pointsOnCpu(h.gpu.facade(), { kind: 'points', count: PARAMS.maxPoints, P: new Float32Array(0), attrs: {}, gpu: tex });
    let worst = 0;
    for (let i = 0; i < 1000; i++) if (live.size[i] > 0) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(back.P[i * 3 + c] - live.P[i * 3 + c]));
    expect(worst).toBeLessThan(0.005);
    expect(meanY(live)).toBeLessThan(-0.5);
    player.dispose();
  });
});

