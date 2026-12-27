import { describe, expect, it, vi } from 'vitest';
import { DEPTH_ANYTHING_3_LARGE_ID, DEPTH_ANYTHING_V2_SMALL_ID, modelEntry } from './model-catalogue';
import { MemoryModelBackend, ModelStore } from './models';
import { createOnDevice, keptDevice } from './ort-load';
import { createDepthAiRuntime, isDeviceLost, type OrtLike, type OrtSessionLike } from './depth-ai';

/** A fake onnxruntime-web: records providers, returns a ramp as "depth", can fail on WebGPU or lose the device. */
function fakeOrt(o: { webgpuFails?: string; loseDeviceAtRun?: number; half?: boolean } = {}) {
  const log = { created: [] as string[], runs: 0, released: 0, dims: [] as number[][], concurrent: 0, maxConcurrent: 0 };
  const ort: OrtLike = {
    env: { wasm: {} },
    Tensor: class {
      constructor(public type: string, public data: Float32Array, public dims: readonly number[]) {}
    } as unknown as OrtLike['Tensor'],
    InferenceSession: {
      async create(_m, options) {
        const ep = (options.executionProviders as string[])[0];
        if (ep === 'webgpu' && o.webgpuFails) throw new Error(o.webgpuFails);
        log.created.push(ep);
        const session: OrtSessionLike = {
          inputNames: ['pixel_values'],
          outputNames: ['predicted_depth'],
          async run(feeds) {
            log.concurrent++;
            log.maxConcurrent = Math.max(log.maxConcurrent, log.concurrent);
            await new Promise((r) => setTimeout(r, 2));
            log.concurrent--;
            log.runs++;
            if (o.loseDeviceAtRun === log.runs) throw new Error('Device is lost');
            const t = feeds.pixel_values as { dims: number[] };
            log.dims.push(t.dims);
            const [, , h, w] = t.dims;
            const data = new Float32Array(w * h).map((_, i) => (i % w) / w);
            return { predicted_depth: { dims: [1, h, w], type: 'float32', getData: async () => data, dispose: () => undefined } };
          },
          async release() {
            log.released++;
          },
        };
        return session;
      },
    },
  };
  return { ort, log };
}

async function make(o: Parameters<typeof fakeOrt>[0] & { gpu?: boolean; ready?: boolean } = {}) {
  const entry = modelEntry(DEPTH_ANYTHING_V2_SMALL_ID)!;
  const backend = new MemoryModelBackend();
  if (o.ready !== false) await backend.put(entry.id, new Blob([new Uint8Array(entry.bytes)]));
  const store = new ModelStore({ fetch: vi.fn() as unknown as typeof fetch, backend });
  const f = fakeOrt(o);
  const rt = createDepthAiRuntime({ store, loadOrt: async () => f.ort, hasWebGpu: async () => o.gpu !== false, idleMs: 0 });
  return { rt, ...f };
}

const rgba = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(128);

describe('depth runtime', () => {
  it('gives the large model a float16 square and stretches its answer back to the picture', async () => {
    const big = modelEntry(DEPTH_ANYTHING_3_LARGE_ID)!;
    const backend = new MemoryModelBackend();
    // the fake store only checks the size, so a sparse stand-in of the right length will do
    backend.size = async () => big.bytes;
    backend.get = async () => new Blob([new Uint8Array(1)]);
    const store = new ModelStore({ fetch: vi.fn() as unknown as typeof fetch, backend });
    const f = fakeOrt();
    const rt = createDepthAiRuntime({ store, loadOrt: async () => f.ort, hasWebGpu: async () => true, idleMs: 0 });
    const engine = await rt.open(undefined, big.id);
    const r = await engine.infer(rgba(160, 90), 160, 90, 700);
    expect(f.log.dims).toEqual([[1, 3, 728, 728]]);
    expect([r.width, r.height, r.data.length]).toEqual([700, 392, 700 * 392]);
    expect(engine.inferGpu).toBeUndefined();
  });

  it('says whether the model file is present without loading anything', async () => {
    const a = await make({ ready: false });
    expect(await a.rt.modelReady()).toBe(false);
    expect(a.rt.info().loaded).toBe(false);
    const b = await make();
    expect(await b.rt.modelReady()).toBe(true);
    expect(b.log.created).toEqual([]); // still nothing loaded
  });

  it('refuses to open without the model (it never downloads it)', async () => {
    const a = await make({ ready: false });
    await expect(a.rt.open()).rejects.toThrow(/not on this computer/);
  });

  it('loads one WebGPU session, reuses it for every frame, and resizes to a multiple of 14 keeping the aspect', async () => {
    const { rt, log } = await make();
    const e = await rt.open();
    expect(e.provider).toBe('webgpu');
    const r1 = await e.infer(rgba(160, 90), 160, 90, 518);
    const r2 = await e.infer(rgba(160, 90), 160, 90, 518);
    expect(log.created).toEqual(['webgpu']);
    expect(log.runs).toBe(2);
    expect(log.dims[0]).toEqual([1, 3, 294, 518]);
    expect(r1).toMatchObject({ width: 518, height: 294 });
    expect(r1.data.length).toBe(518 * 294);
    expect(r2.data[1]).toBeCloseTo(1 / 518, 6);
    await rt.open(); // opening again reuses it
    expect(log.created).toEqual(['webgpu']);
  });

  it('serialises jobs: two inferences never overlap', async () => {
    const { rt, log } = await make();
    const e = await rt.open();
    await Promise.all([e.infer(rgba(28, 14), 28, 14, 392), e.infer(rgba(28, 14), 28, 14, 392), e.infer(rgba(28, 14), 28, 14, 392)]);
    expect(log.runs).toBe(3);
    expect(log.maxConcurrent).toBe(1);
  });

  it('falls back to WASM and keeps the exact WebGPU error in a note when the model fails on WebGPU', async () => {
    const { rt, log } = await make({ webgpuFails: 'Failed to run JSEP kernel: unsupported op Foo' });
    const e = await rt.open();
    expect(log.created).toEqual(['wasm']);
    expect(e.provider).toBe('wasm');
    expect(e.note).toMatch(/Failed to run JSEP kernel: unsupported op Foo/);
    expect(e.note).toMatch(/slow/);
  });

  it('uses WASM with a clear note when there is no WebGPU at all', async () => {
    const { rt } = await make({ gpu: false });
    const e = await rt.open();
    expect(e.provider).toBe('wasm');
    expect(e.note).toMatch(/no WebGPU/);
  });

  it('on device loss it releases the session, tells the user, and the next job loads a fresh one', async () => {
    const { rt, log } = await make({ loseDeviceAtRun: 1 });
    const e = await rt.open();
    await expect(e.infer(rgba(28, 14), 28, 14, 392)).rejects.toThrow(/GPU was reset/);
    expect(log.released).toBe(1);
    expect(rt.info().loaded).toBe(false);
    const e2 = await rt.open();
    await e2.infer(rgba(28, 14), 28, 14, 392);
    expect(log.created).toEqual(['webgpu', 'webgpu']);
  });

  it('dispose releases the session on demand', async () => {
    const { rt, log } = await make();
    await rt.open();
    expect(rt.info().loaded).toBe(true);
    await rt.dispose();
    expect(log.released).toBe(1);
    expect(rt.info().loaded).toBe(false);
  });

  it('aborted before it starts: nothing runs', async () => {
    const { rt, log } = await make();
    const e = await rt.open();
    const ctl = new AbortController();
    ctl.abort();
    await expect(e.infer(rgba(28, 14), 28, 14, 392, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(log.runs).toBe(0);
  });

  it('recognises device-loss errors', () => {
    expect(isDeviceLost(new Error('Device is lost'))).toBe(true);
    expect(isDeviceLost(new Error('GPUDevice was destroyed'))).toBe(true);
    expect(isDeviceLost(new Error('out of memory'))).toBe(false);
  });
});

describe('depth runtime on the app graphics device', () => {
  const dev = (name: string) => ({ name }) as unknown as GPUDevice;
  /** A shared fake runtime plus private ones whose default device is whatever `onDevice` hands them. */
  async function shared(o: { ownFails?: boolean; runFails?: boolean; wrongDevice?: boolean } = {}) {
    const entry = modelEntry(DEPTH_ANYTHING_V2_SMALL_ID)!;
    const backend = new MemoryModelBackend();
    await backend.put(entry.id, new Blob([new Uint8Array(entry.bytes)]));
    const store = new ModelStore({ fetch: vi.fn() as unknown as typeof fetch, backend });
    const main = fakeOrt();
    const app = { device: dev('a') };
    const own: { given: GPUDevice | null; log: ReturnType<typeof fakeOrt>['log']; options: Record<string, unknown>[] }[] = [];
    const rt = createDepthAiRuntime({
      store,
      loadOrt: async () => main.ort,
      hasWebGpu: async () => true,
      idleMs: 0,
      device: () => app.device,
      loadOwnOrt: async () => {
        const f = fakeOrt();
        const copy = { given: null as GPUDevice | null, log: f.log, options: [] as Record<string, unknown>[] };
        own.push(copy);
        const create = f.ort.InferenceSession.create;
        f.ort.InferenceSession.create = async (m, options) => {
          if (o.ownFails) throw new Error('requires f16');
          copy.options.push(options);
          const session = await create(m, options);
          const run = session.run;
          session.run = async (feeds) => {
            const t = feeds.pixel_values as { gpu?: boolean; dims: number[] };
            if (o.runFails) throw new Error('shader failed');
            if (!t.gpu) return run(feeds);
            const [, , h, w] = t.dims;
            return { predicted_depth: { dims: [1, h, w], type: 'float32', gpuBuffer: {} as GPUBuffer, getData: async () => new Float32Array(w * h), dispose: () => undefined } };
          };
          return session;
        };
        f.ort.Tensor.fromGpuBuffer = (_b, x) => ({ gpu: true, dims: x.dims });
        (f.ort.env as { webgpu?: unknown }).webgpu = {
          get device() {
            return Promise.resolve(o.wrongDevice ? dev('other') : keptDevice(copy.given!));
          },
        };
        return f.ort;
      },
      onDevice: async (device, create) => {
        own[own.length - 1].given = device;
        return create();
      },
    });
    return { rt, app, own, main };
  }
  const input = {} as GPUBuffer;

  it('runs GPU buffers on a private runtime put on the app device, and ordinary pictures too', async () => {
    const a = await shared();
    const e = await a.rt.open();
    const out = await e.inferGpu!(a.app.device, input, 28, 14);
    expect([out?.width, out?.height, out?.type]).toEqual([28, 14, 'float32']);
    expect(a.own[0].options[0].preferredOutputLocation).toBe('gpu-buffer');
    await e.infer(rgba(28, 14), 28, 14, 28);
    expect(a.own[0].log.runs).toBe(1);
    expect(a.main.log.created).toEqual([]);
    expect(await e.inferGpu!(dev('not the app'), input, 28, 14)).toBeNull();
  });

  it('starts again with a new runtime when the app device is replaced, and releases the old session', async () => {
    const a = await shared();
    const e = await a.rt.open();
    const first = a.app.device;
    a.app.device = dev('b');
    expect(await e.inferGpu!(first, input, 28, 14)).toBeNull();
    expect(a.own[0].log.released).toBe(1);
    expect(a.own.length).toBe(2);
    expect(a.own[1].given).toBe(a.app.device);
    expect(await (await a.rt.open()).inferGpu!(a.app.device, input, 28, 14)).not.toBeNull();
  });

  it('falls back to the runtime own device when the app device cannot be used', async () => {
    for (const o of [{ ownFails: true }, { wrongDevice: true }]) {
      const a = await shared(o);
      const e = await a.rt.open();
      expect(e.provider).toBe('webgpu');
      expect(e.inferGpu).toBeUndefined();
      expect(a.main.log.created).toEqual(['webgpu']);
    }
  });

  it('gives null and moves to its own device when a run on the app device fails', async () => {
    const a = await shared({ runFails: true });
    const e = await a.rt.open();
    expect(await e.inferGpu!(a.app.device, input, 28, 14)).toBeNull();
    expect((await a.rt.open()).inferGpu).toBeUndefined();
    await e.infer(rgba(28, 14), 28, 14, 28);
    expect(a.main.log.created).toEqual(['webgpu']);
  });
});

describe('createOnDevice', () => {
  it('answers the runtime request for a device once, leaves the app requests alone and puts the method back', async () => {
    const mine = { mine: true } as unknown as GPUDevice;
    const other = {} as GPUDevice;
    const original = async () => other;
    const proto = { requestDevice: original as (d?: GPUDeviceDescriptor) => Promise<GPUDevice> };
    const got = await createOnDevice(
      mine,
      async () => [await proto.requestDevice({ requiredFeatures: [] }), await proto.requestDevice({ requiredLimits: { maxComputeWorkgroupsPerDimension: 1 } }), await proto.requestDevice({ requiredLimits: { maxComputeWorkgroupsPerDimension: 1 } })],
      proto,
    );
    expect(got[0]).toBe(other);
    expect(got[1]).toBe(keptDevice(mine));
    expect(got[2]).toBe(other);
    expect(proto.requestDevice).toBe(original);
    // the app asking again (a replaced device) while a session is being made: same limits, its own label, left alone
    const app = await createOnDevice(mine, () => proto.requestDevice({ label: 'rsmps', requiredLimits: { maxComputeWorkgroupsPerDimension: 1 } }), proto);
    expect(app).toBe(other);
    await expect(createOnDevice(mine, async () => Promise.reject(new Error('no')), proto)).rejects.toThrow('no');
    expect(proto.requestDevice).toBe(original);
  });
});

describe('keptDevice', () => {
  it('passes everything through but cannot destroy the app device or replace its error handler', () => {
    let destroyed = 0;
    const real = {
      label: 'app',
      onuncapturederror: null as unknown,
      destroy: () => void destroyed++,
      createBuffer(this: { label: string }) {
        return this.label;
      },
    };
    const stand = keptDevice(real as unknown as GPUDevice) as unknown as typeof real;
    stand.destroy();
    stand.onuncapturederror = () => undefined;
    expect(destroyed).toBe(0);
    expect(real.onuncapturederror).toBeNull();
    expect(stand.createBuffer()).toBe('app');
    expect(keptDevice(real as unknown as GPUDevice)).toBe(stand);
  });
});
