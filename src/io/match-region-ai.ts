/**
 * Match Cut's "Custom region" runtime: one onnxruntime-web session of DINOv2 small, used through `RegionService`
 * (src/engine/lib/match-region-bridge.ts). The same rules as the AI Mask runtime (src/io/ai-mask-ai.ts):
 *
 *  - LAZY. Nothing loads until Process calls `open()`. The runtime files are the ones the build already ships (`ort/`); the model file
 *    comes from the model store (src/io/models.ts) and is never downloaded from here.
 *  - ONE session, calls serialised, released after a while idle and when the GPU is lost.
 *  - WebGPU when the browser has it; if the session cannot be made there, or a run fails there, everything runs on the WASM processor.
 *
 * The file (measured on the pinned one): input `pixel_values` float32 [1, 3, H, W] with H and W multiples of 14, output
 * `last_hidden_state` float32 [1, 1 + (H / 14) * (W / 14), 384]; the first vector stands for the whole picture and is left out.
 */
import { halfToFloat } from '../engine/lib/depth-ai-math';
import { PATCH, type FeatureMap } from '../engine/lib/match-region';
import { REGION_MESSAGES, REGION_MODEL, setRegionReadyHint, setRegionService, type RegionEngine, type RegionService } from '../engine/lib/match-region-bridge';
import { defaultLoadOrt, isDeviceLost, type OrtLike, type OrtSessionLike } from './depth-ai';
import { modelStore, type ModelStore } from './models';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);
const outOfMemory = (e: unknown) => /out of memory|bad_alloc|allocation failed|failed to allocate|memory access out of bounds|OOM/i.test(e instanceof Error ? e.message : String(e));
const MEMORY = 'The Match Cut image model needs more memory than this device has free. Close other tabs and try again.';

export interface RegionOptions {
  store?: ModelStore;
  loadOrt?: () => Promise<OrtLike>;
  /** Has WebGPU an adapter? Default: ask the browser. */
  hasWebGpu?: () => Promise<boolean>;
  /** Release the session after this many ms without a call (0 = never). Default 30 s. */
  idleMs?: number;
}

type TensorCtor = new (type: string, data: ArrayBufferView, dims: readonly number[]) => unknown;

export function createRegionRuntime(opts: RegionOptions = {}): RegionService & { dispose(): Promise<void> } {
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

  interface Loaded {
    ort: OrtLike;
    session: OrtSessionLike;
    provider: string;
    note: string | null;
  }
  let loading: Promise<Loaded> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let cpuOnly: string | null = null;

  const release = async () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const l = loading;
    loading = null;
    try {
      await (await l)?.session.release();
    } catch {
      /* never loaded, or the device is already gone */
    }
  };

  const load = async (): Promise<Loaded> => {
    const bytes = await store.read(REGION_MODEL.id);
    if (!bytes) throw new Error(REGION_MESSAGES.needsModel);
    const ort = await loadOrt();
    const make = (provider: string) => ort.InferenceSession.create(bytes, { executionProviders: [provider], graphOptimizationLevel: 'all' });
    let note = cpuOnly;
    if (!note) {
      if (await hasWebGpu()) {
        try {
          return { ort, session: await make('webgpu'), provider: 'webgpu', note: null };
        } catch (e) {
          if (outOfMemory(e)) throw new Error(MEMORY);
          note = `WebGPU could not run the model (${errText(e)}), using the processor`;
        }
      } else note = 'no WebGPU in this browser, using the processor';
    }
    try {
      return { ort, session: await make('wasm'), provider: 'wasm', note: `${note}: slow` };
    } catch (e) {
      throw new Error(outOfMemory(e) ? MEMORY : `The Match Cut image model could not be started: ${errText(e)}`);
    }
  };

  const ensure = () => {
    loading ??= load().catch((e) => {
      loading = null;
      throw e;
    });
    return loading;
  };

  const once = async (c: Loaded, pixels: Float32Array, width: number, height: number): Promise<FeatureMap> => {
    const Tensor = c.ort.Tensor as unknown as TensorCtor;
    const out = await c.session.run({ [c.session.inputNames[0]]: new Tensor('float32', pixels, [1, 3, height, width]) });
    const t = out[c.session.outputNames[0]];
    const raw = (await t.getData()) as ArrayLike<number>;
    const w = width / PATCH;
    const h = height / PATCH;
    const dim = raw.length / (w * h + 1);
    if (!Number.isInteger(dim) || dim < 1) throw new Error(`The Match Cut image model returned ${raw.length} values for ${w} x ${h} patches. The model file does not fit this version of the app.`);
    const data = new Float32Array(w * h * dim);
    const half = t.type === 'float16' && raw instanceof Uint16Array;
    for (let i = 0; i < data.length; i++) data[i] = half ? halfToFloat(raw[i + dim]) : raw[i + dim];
    t.dispose?.();
    return { data, w, h, dim };
  };

  const features = (pixels: Float32Array, width: number, height: number): Promise<FeatureMap> => {
    const job = chain.then(async () => {
      if (idleTimer) clearTimeout(idleTimer);
      const live = await ensure();
      try {
        return await once(live, pixels, width, height);
      } catch (e) {
        if (isDeviceLost(e) || outOfMemory(e)) {
          await release();
          throw new Error(outOfMemory(e) ? MEMORY : 'The GPU was reset while the model was running. Press Process again.');
        }
        if (live.provider !== 'webgpu') throw new Error(`The Match Cut image model stopped: ${errText(e)}`);
        // WebGPU made the session but cannot run it (a missing operator, a driver bug): the processor can.
        cpuOnly = `WebGPU could not run the model (${errText(e)}), using the processor`;
        await release();
        return once(await ensure(), pixels, width, height);
      } finally {
        if (idleMs > 0) idleTimer = setTimeout(() => void release(), idleMs);
      }
    });
    chain = job.catch(() => undefined);
    return job;
  };

  return {
    async modelReady() {
      return (await store.refresh(REGION_MODEL.id)).state === 'ready';
    },
    async open(): Promise<RegionEngine> {
      const c = await ensure();
      return { features, provider: c.provider, note: c.note ?? undefined };
    },
    dispose: release,
  };
}

/** App start: make the runtime available to Match Cut. Creating it fetches and loads nothing. */
export function installRegionAi(onReady?: () => void): void {
  setRegionService(createRegionRuntime());
  const store = modelStore();
  let was: boolean | null = null;
  const sync = () => {
    const ready = store.status(REGION_MODEL.id).state === 'ready';
    setRegionReadyHint(ready);
    if (ready && was === false) onReady?.();
    was = ready;
  };
  void store.refresh(REGION_MODEL.id).then(
    () => {
      sync();
      store.subscribe(sync);
    },
    () => undefined,
  );
}
