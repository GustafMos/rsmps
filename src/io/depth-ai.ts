/**
 * AI depth runtime: one onnxruntime-web session (WebGPU, with a slow CPU/WASM fallback) that the AI Depth node's job uses through
 * `DepthAiService` (src/engine/lib/depth-ai-bridge.ts).
 *
 *  - LAZY. Nothing here loads until a job calls `open()`: the ort module (~70 KB of JS) and its WebAssembly (~30 MB) are copied next to the
 *    app at build time (`ort/`, see vite-plugins/ort-files.ts) and imported only then. The model file comes from the model store
 *    (src/io/models.ts) and is never downloaded from here.
 *  - ONE session, reused for every frame, jobs serialised, released after a while idle, on request (`dispose`) and when the GPU device is lost.
 *  - The model has dynamic height / width axes: the picture is resized to a multiple of 14 with its aspect kept (no letterbox), normalised with
 *    the model's mean / std (CPU, after the engine's own GPU already shrank the frame) and run as NCHW float32.
 *  - In the app the session runs on the APP'S graphics device (see ort-load.ts), so Live Depth can hand it GPU buffers and get GPU buffers
 *    back (`inferGpu`). Whenever that cannot be had it runs on the runtime's own device and everything goes through the processor.
 *  - If WebGPU is missing or the fp16 model fails on it, the exact error is kept (`note`) and the model runs on the WASM CPU provider instead.
 *    That works everywhere but takes seconds per frame; the job says so.
 */
import { setDepthAiReadyHint, setDepthAiService, type DepthAiService, type DepthEngine, type DepthGpuOutput, type DepthInferenceResult } from '../engine/lib/depth-ai-bridge';
import { halfToFloat, modelDims, rgbaToInput } from '../engine/lib/depth-ai-math';
import { DEPTH_ANYTHING_V2_SMALL_ID, modelEntry } from './model-catalogue';
import { modelStore, type ModelStore } from './models';

/** The small part of onnxruntime-web this file uses (the module is loaded from a URL, so there are no imported types). */
export interface OrtTensorLike {
  readonly dims: readonly number[];
  readonly type: string;
  readonly gpuBuffer?: GPUBuffer;
  getData(): Promise<ArrayLike<number>>;
  dispose?(): void;
}
export interface OrtSessionLike {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>;
  release(): Promise<void>;
}
export interface OrtLike {
  env: { wasm: { wasmPaths?: unknown; proxy?: boolean; numThreads?: number }; webgpu?: { readonly device?: unknown }; logLevel?: string };
  Tensor: (new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown) & {
    fromGpuBuffer?(buffer: GPUBuffer, options: { dataType: 'float32'; dims: readonly number[] }): unknown;
  };
  InferenceSession: { create(model: Uint8Array, options: Record<string, unknown>): Promise<OrtSessionLike> };
}

import { createOnDevice, defaultLoadOrt, keptDevice, loadPrivateOrt } from './ort-load';
export { defaultLoadOrt, ORT_DIR, ORT_MODULE } from './ort-load';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

export function isDeviceLost(e: unknown): boolean {
  return /device.*(lost|destroyed)|context lost|GPUDevice.*lost|DXGI_ERROR_DEVICE|device is lost/i.test(e instanceof Error ? e.message : String(e));
}

export interface DepthAiOptions {
  store?: ModelStore;
  loadOrt?: () => Promise<OrtLike>;
  /** The app's graphics device now, so the model can run on it. Absent or null: the runtime's own device. */
  device?: () => GPUDevice | null;
  /** A private runtime copy to put on the app's device (ort-load.ts), and the create that does so. Tests pass fakes. */
  loadOwnOrt?: () => Promise<OrtLike>;
  onDevice?: typeof createOnDevice;
  /** Has WebGPU an adapter? Default: ask the browser. */
  hasWebGpu?: () => Promise<boolean>;
  /** Release the session after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface DepthAiRuntime extends DepthAiService {
  /** Release the session now (memory and the GPU). The next `open()` loads it again. */
  dispose(): Promise<void>;
  /** What is loaded right now. */
  info(): { loaded: boolean; provider: string | null; note: string | null };
}

export function createDepthAiRuntime(opts: DepthAiOptions = {}): DepthAiRuntime {
  const store = opts.store ?? modelStore();
  const loadOrt = opts.loadOrt ?? defaultLoadOrt;
  const hasWebGpu =
    opts.hasWebGpu ??
    (async () => {
      try {
        return !!(typeof navigator !== 'undefined' && navigator.gpu && (await navigator.gpu.requestAdapter()));
      } catch {
        return false;
      }
    });
  const idleMs = opts.idleMs ?? 30000;
  const entry = modelEntry(DEPTH_ANYTHING_V2_SMALL_ID)!;

  interface Loaded {
    session: OrtSessionLike;
    ort: OrtLike;
    provider: string;
    note: string | null;
    /** Set when the session runs on the app's device. */
    device: GPUDevice | null;
  }
  const loadOwnOrt = opts.loadOwnOrt ?? loadPrivateOrt;
  const onDevice = opts.onDevice ?? createOnDevice;
  const appDevice = () => opts.device?.() ?? null;
  /** One private runtime per app device. */
  const own = new WeakMap<GPUDevice, Promise<OrtLike>>();
  /** App devices the model failed on: the runtime's own device from then on. */
  const refused = new WeakSet<GPUDevice>();

  let loading: Promise<Loaded> | null = null;
  let current: Loaded | null = null;
  /** The app device when the current load began. */
  let loadedFor: GPUDevice | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const drop = async (c: Loaded | null) => {
    try {
      await c?.session.release();
    } catch {
      /* the device may already be gone */
    }
  };

  const release = async () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const c = current;
    current = null;
    loading = null;
    await drop(c);
  };

  const loadOnAppDevice = async (bytes: Uint8Array, device: GPUDevice): Promise<Loaded | null> => {
    try {
      let copy = own.get(device);
      if (!copy) own.set(device, (copy = loadOwnOrt()));
      const ort = await copy;
      const session = await onDevice(device, () => ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all', preferredOutputLocation: 'gpu-buffer' }));
      // the check that counts: is the session really on OUR device?
      if (ort.Tensor.fromGpuBuffer && (await ort.env.webgpu?.device) === keptDevice(device)) return { session, ort, provider: 'webgpu', note: null, device };
      await session.release();
    } catch (e) {
      console.warn(`Depth model cannot run on the app's graphics device (${errText(e)})`);
    }
    refused.add(device);
    return null;
  };

  const load = async (device: GPUDevice | null): Promise<Loaded> => {
    const bytes = await store.read(DEPTH_ANYTHING_V2_SMALL_ID);
    if (!bytes) throw new Error('The AI depth model is not on this computer. Download it from Plugins, AI models.');
    const webgpu = await hasWebGpu();
    if (webgpu && device && !refused.has(device)) {
      const onApp = await loadOnAppDevice(bytes, device);
      if (onApp) return onApp;
    }
    const ort = await loadOrt();
    let note: string | null = null;
    if (webgpu) {
      try {
        const session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
        return { session, ort, provider: 'webgpu', note: null, device: null };
      } catch (e) {
        note = `WebGPU could not run the model (${errText(e)}), using the CPU`;
      }
    } else {
      note = 'no WebGPU in this browser, using the CPU';
    }
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return { session, ort, provider: 'wasm', note: `${note}: slow, seconds per frame`, device: null };
  };

  /** The loaded session, loading or (after the app's device was replaced) reloading it. */
  const ensure = async (): Promise<Loaded> => {
    const device = appDevice();
    if (loading && device !== loadedFor) await release();
    if (!loading) {
      loadedFor = device;
      const p: Promise<Loaded> = load(device).then(
        (c) => {
          if (loading === p) current = c;
          else void drop(c); // released or replaced while it loaded
          return c;
        },
        (e) => {
          if (loading === p) loading = null;
          throw e;
        },
      );
      loading = p;
    }
    return loading;
  };

  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleMs > 0) idleTimer = setTimeout(() => void release(), idleMs);
  };

  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const job = chain.then(fn);
    chain = job.catch(() => undefined);
    return job;
  };

  const runCpu = async (live: Loaded, rgba: Uint8ClampedArray, width: number, height: number, long: number): Promise<DepthInferenceResult> => {
    const dims = modelDims(width, height, long, entry.inputMultiple);
    const input = rgbaToInput(rgba, width, height, dims.width, dims.height, entry.mean, entry.std);
    const tensor = new live.ort.Tensor('float32', input, [1, 3, dims.height, dims.width]);
    const out = await live.session.run({ [live.session.inputNames[0]]: tensor });
    const t = out[live.session.outputNames[0]];
    const raw = await t.getData();
    const n = dims.width * dims.height;
    if (raw.length !== n) throw new Error(`The model returned ${raw.length} values for a ${dims.width}x${dims.height} picture (expected ${n}).`);
    const data = new Float32Array(n);
    if (t.type === 'float16' && raw instanceof Uint16Array) for (let i = 0; i < n; i++) data[i] = halfToFloat(raw[i]);
    else for (let i = 0; i < n; i++) data[i] = raw[i];
    t.dispose?.();
    touch();
    return { data, width: dims.width, height: dims.height };
  };

  const lost = async (): Promise<never> => {
    await release(); // the next job loads a fresh session
    throw new Error('The GPU was reset while the model was running. Press Estimate depth again.');
  };

  const engineFor = (c: Loaded): DepthEngine => ({
    provider: c.provider,
    note: c.note ?? undefined,
    infer(rgba, width, height, long, signal) {
      return serial(async () => {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const live = await ensure();
        try {
          return await runCpu(live, rgba, width, height, long);
        } catch (e) {
          if (isDeviceLost(e)) return await lost();
          if (!live.device) throw e;
          // failed on the app's device: once more on the runtime's own
          refused.add(live.device);
          await release();
          return await runCpu(await ensure(), rgba, width, height, long);
        }
      });
    },
    ...(c.device
      ? {
          inferGpu: (device: GPUDevice, input: GPUBuffer, width: number, height: number) =>
            serial(async (): Promise<DepthGpuOutput | null> => {
              const live = await ensure();
              if (live.device !== device) return null;
              try {
                const tensor = live.ort.Tensor.fromGpuBuffer!(input, { dataType: 'float32', dims: [1, 3, height, width] });
                const out = await live.session.run({ [live.session.inputNames[0]]: tensor });
                const t = out[live.session.outputNames[0]];
                const n = t.dims.reduce((a, b) => a * b, 1);
                if (!t.gpuBuffer || (t.type !== 'float32' && t.type !== 'float16') || n !== width * height) {
                  t.dispose?.();
                  throw new Error(`unusable model output (${t.type}, ${n} values)`);
                }
                touch();
                return { buffer: t.gpuBuffer, width, height, type: t.type, dispose: () => t.dispose?.() };
              } catch (e) {
                if (!isDeviceLost(e)) {
                  console.warn(`Depth model failed with GPU buffers (${errText(e)})`);
                  refused.add(device);
                }
                await release();
                return null;
              }
            }),
        }
      : {}),
  });

  return {
    async modelReady() {
      const s = await store.refresh(DEPTH_ANYTHING_V2_SMALL_ID);
      return s.state === 'ready';
    },
    async open(signal) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const c = await ensure();
      touch();
      return engineFor(c);
    },
    dispose: release,
    info: () => ({ loaded: !!current, provider: current?.provider ?? null, note: current?.note ?? null }),
  };
}

let runtime: DepthAiRuntime | null = null;

/**
 * Follow the depth model in the store: `onChange` is called when it arrives or goes away, so what was drawn without it (Live Depth's and AI
 * Depth's quick guess, kept in the caches) is drawn again: nothing else about a still picture changes then. A download made elsewhere
 * (another tab) is looked for again when the page is shown. Returns the way to stop.
 */
export function watchDepthModel(store: ModelStore, onChange: () => void, page: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null = typeof document === 'undefined' ? null : document): () => void {
  const id = DEPTH_ANYTHING_V2_SMALL_ID;
  let was: boolean | null = null;
  const sync = () => {
    const now = store.status(id).state === 'ready';
    setDepthAiReadyHint(now);
    const changed = was !== null && now !== was;
    was = now;
    if (changed) onChange();
  };
  let off: (() => void) | null = null;
  let stopped = false;
  const shown = () => {
    if (page?.visibilityState === 'visible' && !was) void store.refresh(id).catch(() => undefined);
  };
  void store.refresh(id).then(() => {
    if (stopped) return;
    sync(); // what is stored at start: nothing has been drawn differently yet
    off = store.subscribe(sync);
    page?.addEventListener('visibilitychange', shown);
  }, () => undefined);
  return () => {
    stopped = true;
    off?.();
    page?.removeEventListener('visibilitychange', shown);
    setDepthAiReadyHint(null);
  };
}

let watching = false;

/** App start: make the runtime available to AI Depth jobs. Creating it fetches and loads nothing. `device` is the app's graphics device now, `onModelChange` see `watchDepthModel`. */
export function installDepthAi(device?: () => GPUDevice | null, onModelChange?: () => void): DepthAiRuntime {
  runtime ??= createDepthAiRuntime({ device });
  setDepthAiService(runtime);
  if (onModelChange && !watching) {
    watching = true;
    watchDepthModel(modelStore(), onModelChange);
  }
  return runtime;
}

export function depthAiRuntime(): DepthAiRuntime | null {
  return runtime;
}
