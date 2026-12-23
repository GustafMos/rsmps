import { afterEach, describe, expect, it, vi } from 'vitest';
import { Gpu } from '../../gpu/gpu';
import { setDepthAiService, type DepthAiService } from '../../lib/depth-ai-bridge';
import { setLightDevice } from '../../lib/device-class';
import { onFaceChange } from '../../lib/face-signal';
import { setLiveDetectClock } from '../../lib/live-detect';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import depthLive from './depth-live.node';

afterEach(() => {
  setLiveDetectClock(null);
  setDepthAiService(null);
  setLightDevice(false);
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** Call 1: near on the right. Later calls: near on the left, and held back until released. */
function fake(ready = true, card: 'none' | 'works' | 'refuses' = 'none') {
  const f = { calls: 0, cpuCalls: 0, cardCalls: 0, release: () => {} };
  const gate = new Promise<void>((r) => (f.release = r));
  const wait = async () => {
    const call = ++f.calls;
    if (call > 1) await gate;
    return call;
  };
  const service: DepthAiService = {
    modelReady: async () => ready,
    open: async () => ({
      provider: 'fake',
      infer: async () => {
        f.cpuCalls++;
        const call = await wait();
        return { data: Float32Array.from({ length: 32 }, (_, i) => (call === 1 ? i % 8 : 7 - (i % 8))), width: 8, height: 4 };
      },
      ...(card === 'none'
        ? {}
        : {
            inferGpu: async (device: GPUDevice, input: GPUBuffer, width: number, height: number) => {
              if (card === 'refuses') return null;
              f.cardCalls++;
              const call = await wait();
              // a left-to-right ramp written into the input, flipped after the first call, then "the model"
              const n = width * height;
              const ramp = Float32Array.from({ length: 3 * n }, (_, i) => (call === 1 ? i % width : width - (i % width)));
              device.queue.writeBuffer(input, 0, ramp);
              return meanOnCard(device, input, width, height);
            },
          }),
    }),
  };
  setDepthAiService(service);
  return f;
}

async function scene() {
  const t = await harness();
  let g = createGraph('t');
  g = { ...g, project: { ...g.project, width: 80, height: 40 } };
  const src = addNode(g, t.registry, 'solid', { x: 0, y: 0 }, {});
  const d = addNode(src.graph, t.registry, 'depth-live', { x: 0, y: 0 }, { edge: 0 });
  g = connect(d.graph, t.registry, { node: src.node.id, port: 'image' }, { node: d.node.id, port: 'image' });
  const at = (seconds: number, quality?: 'preview' | 'final') => t.evalGraph(g, d.node.id, { seconds, port: 'depth', quality });
  /** Right minus left of the depth picture, on the middle row. */
  const slope = async (v: unknown) => {
    const img = v as ImageValue;
    const px = await t.pixels(img);
    const y = Math.floor(img.height / 2);
    return px.at(img.width - 2, y)[0] - px.at(1, y)[0];
  };
  return { t, d, at, slope };
}

describe('depth-live frames', () => {
  for (const card of ['none', 'works', 'refuses'] as const) {
    const how = { none: 'reading the picture back', works: 'staying on the graphics card', refuses: 'after the card path refuses' }[card];
    it(`live frames do not wait for a slow model and show the previous result; final waits for its own frame (${how})`, async () => {
      let wall = 0;
      setLiveDetectClock(() => (wall += 33));
      const f = fake(true, card);
      const s = await scene();
      const errors: string[] = [];
      const onError = (e: Event) => errors.push((e as GPUUncapturedErrorEvent).error.message);
      s.t.gpu.device.addEventListener('uncapturederror', onError);
      expect(await s.slope(await s.at(0))).toBeGreaterThan(100);
      expect(await s.slope(await s.at(0.03))).toBeGreaterThan(100); // job 2 starts, the old depth is shown
      expect(await s.slope(await s.at(0.06))).toBeGreaterThan(100); // busy
      await sleep(30);
      expect(f.calls).toBe(2);
      let done = false;
      const fin = s.at(0.09, 'final').then((r) => {
        done = true;
        return r;
      });
      await sleep(60);
      expect(done).toBe(false);
      f.release();
      // its own result, with nothing of the earlier frames blended in
      expect(await s.slope(await fin)).toBeLessThan(-100);
      expect(f.calls).toBe(3);
      expect([f.cpuCalls, f.cardCalls]).toEqual(card === 'works' ? [0, 3] : [3, 0]);
      const said = card === 'works' ? 'Live depth · Medium · on the GPU' : 'Medium · via the processor, slower';
      expect(depthLive.summary!({ size: '392' } as never, new Set(['image']))).toBe(said);
      s.t.gpu.device.removeEventListener('uncapturederror', onError);
      expect(errors).toEqual([]);
    });
  }

  it('without the model it shows the quick guess and runs nothing', async () => {
    const f = fake(false);
    const s = await scene();
    const img = await s.at(0) as ImageValue;
    expect([img.width, img.height]).toEqual([80, 40]);
    expect((await s.t.pixels(img)).data[3]).toBe(255);
    expect(f.calls).toBe(0);
  });
});

describe('depth-live Speed on Automatic', () => {
  /** A still picture with a model that answers at once: the size it was run at, the note and the node face. */
  async function once(size: string | undefined, light: boolean, provider = 'fake') {
    setLightDevice(light);
    let ran = 0;
    setDepthAiService({
      modelReady: async () => true,
      open: async () => ({
        provider,
        infer: async (_rgba, width, height) => {
          ran = Math.max(width, height);
          return { data: new Float32Array(32), width: 8, height: 4 };
        },
      }),
    });
    const s = await scene();
    // wider than any model size, so the size the model is asked for shows
    s.d.graph.project = { ...s.d.graph.project, width: 640, height: 320 };
    s.t.engine.clear();
    const node = s.d.node;
    const graph = { ...s.d.graph };
    if (size === undefined) delete node.params.size;
    else node.params.size = size;
    const wired = connect(graph, s.t.registry, { node: graph.nodes[0].id, port: 'image' }, { node: node.id, port: 'image' });
    const r = await s.t.engine.evaluate({ graph: wired, node: node.id, port: 'depth' });
    expect([...r.errors.values()]).toEqual([]);
    return { ran, note: r.notes?.get(node.id), face: depthLive.summary!(node.params as never, new Set(['image'])) };
  }

  it('is what a new node has: Fast on a phone, Medium elsewhere; saved without the setting it stays Medium', async () => {
    expect(depthLive.params.size.default).toBe('auto');
    const phone = await once('auto', true);
    const computer = await once('auto', false);
    const old = await once(undefined, true);
    expect([phone.ran, computer.ran, old.ran]).toEqual([252, 392, 392]);
    // the fake engine takes pictures through the processor: that is said on any device
    expect([phone.note, computer.note]).toEqual(['Pictures are copied: slower', 'Pictures are copied: slower']);
    expect(phone.face).toContain('Fast');
    expect(computer.face).toContain('Medium');
  });

  it('a heavy choice says so on a phone, and the CPU is said too', async () => {
    expect((await once('392', true)).note).toBe('Pictures are copied: slower. Heavy for a phone');
    expect((await once('518', false)).note).toBe('Pictures are copied: slower');
    expect((await once('252', true)).note).toBe('Pictures are copied: slower');
    const cpu = await once('518', true, 'wasm');
    expect(cpu.note).toBe('On the CPU: depth updates slowly. Heavy for a phone');
    expect(cpu.face).toBe('On the CPU, slow');
  });
});

describe('depth-live edge snap on a phone', () => {
  it('Automatic snaps at most at 480 on the long side and still gives a depth of the picture’s size', async () => {
    setDepthAiService({
      modelReady: async () => true,
      open: async () => ({ provider: 'fake', infer: async () => ({ data: Float32Array.from({ length: 32 }, (_, i) => i % 8), width: 8, height: 4 }) }),
    });
    const s = await scene();
    const graph = { ...s.d.graph, project: { ...s.d.graph.project, width: 640, height: 320 } };
    s.d.node.params.edge = 0.5;
    const wired = connect(graph, s.t.registry, { node: graph.nodes[0].id, port: 'image' }, { node: s.d.node.id, port: 'image' });
    const snappedAt = async (size: string, light: boolean) => {
      setLightDevice(light);
      s.t.engine.clear();
      s.d.node.params.size = size;
      const sizes: number[] = [];
      const pass = vi.spyOn(Gpu.prototype, 'pass');
      const out = (await s.t.evalGraph({ ...wired }, s.d.node.id, { port: 'depth' })) as ImageValue;
      for (const [o] of pass.mock.calls) if (o.label === 'ai depth edge detail') sizes.push((o.size as { width: number }).width);
      pass.mockRestore();
      expect(out.width).toBe(640);
      return sizes;
    };
    expect(await snappedAt('auto', true)).toEqual([480]);
    expect(await snappedAt('auto', false)).toEqual([640]);
    expect(await snappedAt('252', true)).toEqual([640]);
  });
});

describe('depth-live node face', () => {
  it('is told again as soon as a run has finished, and only when something changed', async () => {
    const face = () => depthLive.summary!({ size: '392' } as never, new Set(['image']));
    /** One run of a model of that kind; what the face was told during it. */
    const run = async (card: 'none' | 'works') => {
      const f = fake(true, card);
      f.release();
      const s = await scene();
      const told: string[] = [];
      const stop = onFaceChange(() => told.push(face()));
      await s.at(0, 'final');
      stop();
      return told;
    };
    await run('works');
    expect(face()).toBe('Live depth · Medium · on the GPU');
    expect((await run('none')).at(-1)).toBe('Medium · via the processor, slower');
    expect(await run('none')).toEqual([]);
  });

  it('offers Use Automatic for a heavy Speed on a phone only, and only with the model', async () => {
    fake();
    const s = await scene();
    await s.at(0, 'final');
    const fix = (size: string, light: boolean) => depthLive.noteFix!({ size } as never, { light });
    expect(fix('392', true)).toEqual({ note: 'Heavy for a phone', label: 'Use Automatic', set: { size: 'auto' } });
    expect([fix('518', false), fix('252', true), fix('auto', true)]).toEqual([null, null, null]);
    setDepthAiService(null);
    expect(fix('392', true)).toBeNull();
  });
});
