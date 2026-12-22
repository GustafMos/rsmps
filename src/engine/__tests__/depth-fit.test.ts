/**
 * Depth fit: with a live source, the depth found in picture N is shown on picture N. A stand-in camera paints a bar at position
 * frame * STEP, a fake depth model answers with the brightness of the input it was given (read when the job finishes, so a job's input
 * must still be its own) after a set delay, and the output joins picture and depth. The offset (in pictures) between the two bars is
 * measured on every frame.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { defineNode } from '../define';
import { setDepthAiService, type DepthAiService } from '../lib/depth-ai-bridge';
import { setLiveDetectClock } from '../lib/live-detect';
import depthLive from '../nodes/layers/depth-live.node';
import { harness, type Harness } from '../testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type ImageValue, type NodeInstance } from '../types';

const W = 128;
const H = 56;
const STEP = 8;
const BAR = 24;
const SPAN = W - BAR;
const N = SPAN / STEP;

const camera = defineNode({
  id: 'fit-camera',
  title: 'camera',
  category: 'input',
  description: 'a stand-in camera',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: { liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false }, still: { type: 'bool', default: false, label: 'Still' } },
  render: (ctx) => {
    const frame = ctx.time.frame;
    const x = ctx.params.still ? 40 : (frame * STEP) % SPAN;
    return { image: ctx.gpu.pass({ label: 'fit-camera', size: ctx.canvas, uniforms: { x0: x / W, x1: (x + BAR) / W }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = select(0.1, 0.9, uv.x > u.x0 && uv.x < u.x1); return vec4f(v, v, v, 1.0); }' }) };
  },
});

const join = defineNode({
  id: 'fit-join',
  title: 'join',
  category: 'composite',
  description: 'red = picture, green = depth',
  inputs: { a: { type: 'image', required: true }, b: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  params: {},
  render: (ctx) => ({
    image: ctx.gpu.pass({ label: 'fit-join', size: ctx.in.a, textures: { ta: ctx.in.a, tb: ctx.in.b }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(textureSampleLevel(ta, smpNearest, uv, 0.0).r, textureSampleLevel(tb, smpNearest, uv, 0.0).r, 0.0, 1.0); }' }),
  }),
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const edge = (from: string, to: string, out: string, port: string): Edge => ({ id: `${from}-${to}-${port}`, from: { node: from, port: out }, to: { node: to, port } });

/** A project as saved before "Hold picture" existed (no setting on the node). */
const graph = (dl: Record<string, unknown> = {}, still = false): GraphDoc => ({
  schema: 'rsmps/graph',
  version: 2,
  name: 'fit',
  project: { ...DEFAULT_PROJECT, width: W, height: H, fps: 10, duration: 1000, loop: false },
  nodes: [node('cam', 'fit-camera', { still }), node('dl', 'depth-live', { edge: 0, size: '252', ...dl }), node('out', 'fit-join')],
  edges: [edge('cam', 'dl', 'image', 'image'), edge('cam', 'out', 'image', 'a'), edge('dl', 'out', 'depth', 'b')],
});

/** The model's channel mean as one compute pass: stands for a model that runs on the card. */
const MEAN = `
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read_write> o: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = arrayLength(&o);
  if (id.x < n) { o[id.x] = (a[id.x] + a[n + id.x] + a[2u * n + id.x]) / 3.0; }
}`;
function meanOnCard(device: GPUDevice, input: GPUBuffer, width: number, height: number) {
  const out = device.createBuffer({ size: width * height * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: MEAN }), entryPoint: 'main' } });
  const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: out } }] });
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.ceil((width * height) / 64));
  pass.end();
  device.queue.submit([enc.finish()]);
  return { buffer: out, width, height, type: 'float32' as const, dispose: () => out.destroy() };
}

/** How many renders after the one it was asked in each job finishes (0 = before the next render). */
const LATENCY: Record<string, (i: number) => number> = {
  'within the picture': () => 0,
  'just after the next one started': () => 1,
  '2.5 pictures': (i) => 2 + (i % 2),
  jitter: (i) => [0, 2, 1, 3, 1, 0, 2, 2][(i * 5) % 8],
};

interface Opts {
  latency: (i: number) => number;
  card?: boolean;
  /** One inference after the other, like the one session of the real runtime. */
  serial?: boolean;
  /** Job numbers that fail. */
  fail?: number[];
  /** Depth values per job instead of the input's brightness (CPU path). */
  values?: (job: number) => Float32Array;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function fake(o: Opts) {
  const s = { render: 0, jobs: 0, running: 0, most: 0, gates: [] as { due: number; open: () => void }[], free: 0 };
  /** The first job (the exact first frame) is answered at once. */
  const wait = () => {
    const job = s.jobs++;
    const fails = o.fail?.includes(job);
    s.most = Math.max(s.most, ++s.running);
    let due = s.render + (job ? o.latency(job) : 0);
    if (o.serial && job) due = s.free = Math.max(s.render, s.free) + o.latency(job);
    return new Promise<number>((resolve, reject) => {
      const open = () => {
        s.running--;
        if (fails) reject(new Error('the fake model failed'));
        else resolve(job);
      };
      if (!job) open();
      else s.gates.push({ due, open });
    });
  };
  const service: DepthAiService = {
    modelReady: async () => true,
    open: async () => ({
      provider: 'fake',
      infer: async (rgba: Uint8ClampedArray, width: number, height: number) => {
        const seen = Float32Array.from({ length: width * height }, (_, i) => rgba[i * 4] / 255);
        const job = await wait();
        return { data: o.values ? o.values(job) : seen, width: o.values ? 8 : width, height: o.values ? 4 : height };
      },
      ...(o.card === false
        ? {}
        : {
            inferGpu: async (device: GPUDevice, input: GPUBuffer, width: number, height: number) => {
              await wait();
              return meanOnCard(device, input, width, height);
            },
          }),
    }),
  };
  setDepthAiService(service);
  const open = async (t: Harness) => {
    await t.gpu.device.queue.onSubmittedWorkDone();
    for (let i = 0; i < 6; i++) await tick();
    for (const g of s.gates.filter((x) => x.due <= s.render)) g.open();
    s.gates = s.gates.filter((x) => x.due > s.render);
    for (let i = 0; i < 6; i++) await tick();
    // the grid read-back of the results that just arrived
    await t.gpu.device.queue.onSubmittedWorkDone();
    for (let i = 0; i < 6; i++) await tick();
    await t.gpu.device.queue.onSubmittedWorkDone();
    for (let i = 0; i < 6; i++) await tick();
  };
  return { s, open };
}

afterEach(() => {
  setLiveDetectClock(null);
  setDepthAiService(null);
});

const textures = (t: Harness) => t.gpu.stats().categories['depth-live'] ?? { count: 0, bytes: 0 };

async function play(o: Opts, opts: { frames?: number; extra?: boolean; dl?: Record<string, unknown>; still?: boolean; onFrame?: (f: number, t: Harness) => void } = {}) {
  let clock = 0;
  setLiveDetectClock(() => clock);
  const model = fake(o);
  const t = await harness([camera, join, depthLive]);
  const errors: string[] = [];
  const onError = (e: Event) => errors.push((e as GPUUncapturedErrorEvent).error.message);
  t.gpu.device.addEventListener('uncapturederror', onError);
  const before = textures(t);
  const g = graph(opts.dl, opts.still);
  let stamp = 0;
  const nodeErrors: string[] = [];
  const draw = async (frame: number, nodeId: string, port: string, proxy = 1) => {
    const stamped: GraphDoc = { ...g, nodes: g.nodes.map((n) => (n.id === 'cam' ? { ...n, params: { ...n.params, liveTick: String(++stamp) } } : n)) };
    // an exact frame (after an error or a clear) waits for the model, which here only finishes when let go
    const stuck = setInterval(() => model.s.gates.splice(0).forEach((g) => g.open()), 1000);
    const r = await t.engine.evaluate({ graph: stamped, node: nodeId, port, seconds: frame / 10, proxy }).finally(() => clearInterval(stuck));
    if (r.errors.size) nodeErrors.push(...[...r.errors.values()].map(String));
    else return r.value as ImageValue;
    return null;
  };
  /** Left edge of the bar in a middle row of a channel, or -1. */
  const left = (px: { at(x: number, y: number): number[] }, ch: number) => {
    for (let x = 0; x < W; x++) if (px.at(x, H / 2)[ch] > 127) return x;
    return -1;
  };
  const offsets: number[] = [];
  const delay: number[] = [];
  const rows: string[] = [];
  let mid = 0;
  for (let f = 0; f < (opts.frames ?? 60); f++) {
    model.s.render = f;
    clock += 100;
    const out = await draw(f, 'out', 'image');
    if (out) {
      const px = await t.pixels(out);
      const shown = left(px, 0);
      const depth = left(px, 1);
      const diff = (a: number, b: number) => (((Math.round((a - b) / STEP) % N) + N) % N);
      let off = depth < 0 ? NaN : diff(shown, depth);
      if (off > N / 2) off -= N;
      offsets.push(off);
      delay.push(diff((f * STEP) % SPAN, shown));
      rows.push(Array.from({ length: 8 }, (_, i) => px.at(i * 16 + 4, H / 2)[1]).join(','));
    }
    await model.open(t);
    if (opts.extra) {
      // the player also draws other things between its frames: a thumbnail of the camera, and a feed of the tracker alone
      clock += 10;
      await draw(f, 'cam', 'image');
      clock += 10;
      await draw(f, 'dl', 'depth');
      clock -= 20;
      await model.open(t);
    }
    if (f === (opts.frames ?? 60) / 2) mid = textures(t).count;
    opts.onFrame?.(f, t);
  }
  const end = textures(t).count;
  model.s.render = 1e9;
  await model.open(t); // the runs still in flight finish
  t.engine.clear();
  const cleared = textures(t);
  t.gpu.device.removeEventListener('uncapturederror', onError);
  expect(errors).toEqual([]);
  return { offsets, delay, rows, nodeErrors, most: model.s.most, mid: mid - before.count, end: end - before.count, cleared: cleared.count - before.count, jobs: model.s.jobs };
}

const SETTLE = 24;
const LONG = 120000;
const uniq = (a: unknown[]) => [...new Set(a)].join(',');

describe('depth fit', () => {
  for (const [name, latency] of Object.entries(LATENCY)) {
    for (const extra of [false, true]) {
      it(`fits every picture: ${name}${extra ? ', with other drawings in between' : ''}`, async () => {
        const r = await play({ latency }, { extra });
        const tail = r.offsets.slice(SETTLE);
        console.log(`[depth-fit] on, ${name}${extra ? ' +extra' : ''}: offsets ${uniq(tail)} off frames ${tail.filter((o) => o !== 0).length}/${tail.length}; delay ${uniq(r.delay.slice(SETTLE))}`);
        expect(r.nodeErrors).toEqual([]);
        expect(tail).toEqual(tail.map(() => 0));
      });
    }
  }

  it('fits when the picture is read back (a model off the card)', async () => {
    const r = await play({ latency: LATENCY.jitter, card: false });
    expect(r.offsets.slice(SETTLE)).toEqual(r.offsets.slice(SETTLE).map(() => 0));
  });

  it('Hold picture off: the picture is never late and the depth trails', async () => {
    for (const [name, latency] of Object.entries(LATENCY)) {
      const r = await play({ latency }, { dl: { holdPicture: false }, frames: 40 });
      const tail = r.offsets.slice(SETTLE);
      console.log(`[depth-fit] off, ${name}: offsets ${uniq(tail)}`);
      expect(r.delay.slice(SETTLE)).toEqual(tail.map(() => 0));
      expect(tail.every((o) => o >= 1)).toBe(true);
    }
  }, LONG);

  it('a model slower than the camera, one inference at a time: the queue stays short', async () => {
    for (const each of [2, 12]) {
      const r = await play({ latency: () => each, serial: true }, { frames: 120 });
      console.log(`[depth-fit] serial ${each} pictures per run: most queued ${r.most}, jobs ${r.jobs} in 120 pictures, delay ${uniq(r.delay.slice(60))}, offsets ${uniq(r.offsets.slice(60))}, textures and buffers ${r.end}`);
      expect(r.nodeErrors).toEqual([]);
      expect(r.most).toBeLessThanOrEqual(10);
      // and it does not grow: far fewer jobs than pictures
      expect(r.jobs).toBeLessThan(120 / each + 15);
    }
  }, LONG);

  it('keeps a bounded number of textures over 200 pictures, and Engine.clear lets them go', async () => {
    const r = await play({ latency: LATENCY['2.5 pictures'] }, { frames: 200 });
    const off = await play({ latency: LATENCY['2.5 pictures'] }, { frames: 40, dl: { holdPicture: false } });
    console.log(`[depth-fit] textures and buffers: at 100 ${r.mid}, at 200 ${r.end}, after clear ${r.cleared}; off ${off.end}`);
    expect(r.end).toBeLessThanOrEqual(r.mid + 2);
    expect(r.end).toBeLessThanOrEqual(20);
    // the uniform and the two grid buffers stay
    expect(r.cleared).toBeLessThanOrEqual(3);
  }, LONG);

  it('after Engine.clear it carries on', async () => {
    const r = await play({ latency: LATENCY['just after the next one started'] }, { onFrame: (f, t) => f === 20 && t.engine.clear() });
    expect(r.nodeErrors).toEqual([]);
    expect(r.offsets.slice(45)).toEqual(r.offsets.slice(45).map(() => 0));
  }, LONG);

  /** A still scene whose model output flickers a little from job to job: what the steadying makes of it depends on the order. */
  const flicker = (job: number) => Float32Array.from({ length: 32 }, (_, i) => (i % 8) + (i % 3 === 0 ? (job % 2) * 0.4 : 0));

  it('steadies in picture order, whatever order the runs finish in', async () => {
    const run = async (latency: (i: number) => number) => (await play({ latency, card: false, values: flicker }, { still: true, dl: { holdPicture: true }, frames: 40 })).rows.slice(28);
    const even = await run(() => 1);
    const odd = await run((i) => (i % 2 ? 3 : 1));
    // settled: the flicker is blended away, the same amount whichever way the runs finished
    expect(new Set(even).size).toBeLessThanOrEqual(2);
    for (const row of odd) expect(even).toContain(row);
  }, LONG);

  it('after a run that failed, the next result is not blended with an older one', async () => {
    const rows = async (fail: number[], steady: number) => (await play({ latency: () => 0, card: false, values: flicker, fail }, { still: true, dl: { holdPicture: false, steady }, frames: 14 })).rows;
    const fresh = await rows([], 0);
    const blended = await rows([], 1);
    const broken = await rows([6], 1);
    // the result of job 7 (the first after the failed one) is the model's own, like with no steadying
    expect(blended.some((r) => !fresh.includes(r))).toBe(true);
    expect(broken.slice(6).some((r) => fresh.includes(r))).toBe(true);
  }, LONG);
});
