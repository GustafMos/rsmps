/**
 * AI Mask runtime: the two onnxruntime-web sessions of SlimSAM-77 (the picture reader, "encoder", and the prompt encoder + mask
 * maker, "decoder") that the AI Mask node uses through `AiMaskService` (src/engine/lib/ai-mask-bridge.ts). The same rules as the
 * depth and style runtimes (src/io/depth-ai.ts, style-ai.ts):
 *
 *  - LAZY. Nothing loads until the node calls `open()`. The runtime files are the ones the build already ships (`ort/`); the model files
 *    come from the model store (src/io/models.ts) and are never downloaded from here.
 *  - ONE pair of sessions, calls serialised, released after a while idle, on request and when the GPU is lost.
 *  - WebGPU when the browser has it; if the sessions cannot be made there, or a run fails there, the exact error is kept in `note` and
 *    everything runs on the WASM processor instead (slow, but it works everywhere).
 *  - The picture's EMBEDDING (the encoder's two outputs, kept as runtime tensors) is remembered for the last few pictures, keyed by the
 *    picture's pixels, so a new tap runs the decoder only.
 *
 * What is assumed of the files (the transformers.js export of SlimSAM, not measured here, so every name is looked up and a mismatch is a
 * sentence, not a wrong picture):
 *   encoder: input  `pixel_values` float32 [1, 3, 1024, 1024] (long side scaled to 1024, ImageNet mean / std, padded with 0 at right and bottom)
 *            output `image_embeddings` [1, 256, 64, 64] and `image_positional_embeddings` [1, 256, 64, 64]
 *   decoder: input  `image_embeddings`, `image_positional_embeddings`, `input_points` float32 [1, 1, N, 2] (pixels of the SCALED picture),
 *                   `input_labels` int64 [1, 1, N] (1 keep, 0 remove)
 *            output `iou_scores` [1, 1, 3] and `pred_masks` [1, 1, 3, 256, 256] (logits; they cover the padded square)
 */
import { AI_MASK_MESSAGES, AI_MASK_MODEL, setAiMaskReadyHint, setAiMaskService, type AiMaskEngine, type AiMaskResult, type AiMaskService, type PromptPoint } from '../engine/lib/ai-mask-bridge';
import { halfToFloat } from '../engine/lib/depth-ai-math';
import { logitsToMask, pickBest, preprocessSam, samResize, toModelPoints, workSize } from '../engine/lib/ai-mask-math';
import { defaultLoadOrt, isDeviceLost, type OrtLike, type OrtSessionLike, type OrtTensorLike } from './depth-ai';
import { modelEntry } from './model-catalogue';
import { modelStore, type ModelStore } from './models';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

export function isOutOfMemory(e: unknown): boolean {
  return /out of memory|bad_alloc|allocation failed|failed to allocate|memory access out of bounds|Array buffer allocation|OOM/i.test(e instanceof Error ? e.message : String(e));
}

type TensorCtor = new (type: string, data: ArrayBufferView, dims: readonly number[]) => unknown;

/** A cheap fingerprint of a picture (dimensions and every pixel), the key of the embedding cache. */
export function pictureKey(rgba: Uint8ClampedArray, width: number, height: number): string {
  let a = 2166136261;
  let b = 5381;
  const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2);
  for (let i = 0; i < words.length; i++) {
    a = Math.imul(a ^ words[i], 16777619);
    b = (Math.imul(b, 33) + words[i]) | 0;
  }
  return `${width}x${height}:${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

/** Plain numbers out of a tensor's data, whatever the runtime handed over (an fp16 output may arrive as raw 16-bit words). */
function toFloats(t: OrtTensorLike, raw: ArrayLike<number>): Float32Array {
  const out = new Float32Array(raw.length);
  if (t.type === 'float16' && raw instanceof Uint16Array) for (let i = 0; i < raw.length; i++) out[i] = halfToFloat(raw[i]);
  else for (let i = 0; i < raw.length; i++) out[i] = raw[i];
  return out;
}

export interface AiMaskOptions {
  store?: ModelStore;
  loadOrt?: () => Promise<OrtLike>;
  /** Has WebGPU an adapter? Default: ask the browser. */
  hasWebGpu?: () => Promise<boolean>;
  /** Release the sessions after this many ms without a call (0 = never). Default 60 s. */
  idleMs?: number;
}

export interface AiMaskRuntime extends AiMaskService {
  /** Release the sessions now (memory and the GPU). The next `open()` loads them again. */
  dispose(): Promise<void>;
  /** What is loaded right now. */
  info(): { loaded: boolean; provider: string | null; note: string | null };
}

interface Loaded {
  ort: OrtLike;
  encoder: OrtSessionLike;
  decoder: OrtSessionLike;
  provider: string;
  note: string | null;
}

interface Embedding {
  image: unknown;
  pos: unknown;
  tensors: OrtTensorLike[];
}

/** Find the one of `names` the session really has, or say what it has. */
function pick(have: readonly string[], want: string, what: string): string {
  const hit = have.find((n) => n === want) ?? have.find((n) => n.includes(want));
  if (!hit) throw new Error(`The AI Mask model does not look as expected: ${what} has no "${want}" (it has ${have.join(', ') || 'nothing'}). The model file does not fit this version of the app.`);
  return hit;
}

export function createAiMaskRuntime(opts: AiMaskOptions = {}): AiMaskRuntime {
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
  const idleMs = opts.idleMs ?? 60000;
  const encEntry = modelEntry(AI_MASK_MODEL.encoder)!;

  let loading: Promise<Loaded> | null = null;
  let current: Loaded | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let cpuOnly: string | null = null;
  const cache = new Map<string, Embedding>();

  const dropCache = () => {
    for (const e of cache.values()) for (const t of e.tensors) t.dispose?.();
    cache.clear();
  };

  const release = async () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const c = current;
    current = null;
    loading = null;
    dropCache();
    for (const s of [c?.encoder, c?.decoder]) {
      try {
        await s?.release();
      } catch {
        /* the device may already be gone */
      }
    }
  };

  const load = async (): Promise<Loaded> => {
    const enc = await store.read(AI_MASK_MODEL.encoder);
    const dec = await store.read(AI_MASK_MODEL.decoder);
    if (!enc || !dec) throw new Error(AI_MASK_MESSAGES.needsModel);
    const ort = await loadOrt();
    const pair = async (provider: string) => {
      const encoder = await ort.InferenceSession.create(enc, { executionProviders: [provider], graphOptimizationLevel: 'all' });
      try {
        return { encoder, decoder: await ort.InferenceSession.create(dec, { executionProviders: [provider], graphOptimizationLevel: 'all' }) };
      } catch (e) {
        await encoder.release().catch(() => undefined);
        throw e;
      }
    };
    let note = cpuOnly;
    if (!note) {
      if (await hasWebGpu()) {
        try {
          return { ort, ...(await pair('webgpu')), provider: 'webgpu', note: null };
        } catch (e) {
          if (isOutOfMemory(e)) throw new Error('The AI Mask model needs more memory than this device has free. Close other tabs and try again.');
          note = `WebGPU could not run the model (${errText(e)}), using the processor`;
        }
      } else {
        note = 'no WebGPU in this browser, using the processor';
      }
    }
    try {
      return { ort, ...(await pair('wasm')), provider: 'wasm', note: `${note}: slow, many seconds per picture` };
    } catch (e) {
      throw isOutOfMemory(e) ? new Error('The AI Mask model needs more memory than this device has free. Close other tabs and try again.') : new Error(`The AI Mask model could not be started: ${errText(e)}`);
    }
  };

  const ensure = () => {
    loading ??= load().then(
      (c) => {
        current = c;
        return c;
      },
      (e) => {
        loading = null;
        throw e;
      },
    );
    return loading;
  };

  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleMs > 0) idleTimer = setTimeout(() => void release(), idleMs);
  };

  const embed = async (c: Loaded, key: string, rgba: Uint8ClampedArray, width: number, height: number): Promise<Embedding> => {
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit); // most recent last
      return hit;
    }
    const { w, h } = samResize(width, height, AI_MASK_MODEL.size);
    const input = preprocessSam(rgba, width, height, w, h, AI_MASK_MODEL.size, encEntry.mean, encEntry.std);
    const Tensor = c.ort.Tensor as unknown as TensorCtor;
    const inName = pick(c.encoder.inputNames, 'pixel_values', 'the picture reader');
    const outs = await c.encoder.run({ [inName]: new Tensor('float32', input, [1, 3, AI_MASK_MODEL.size, AI_MASK_MODEL.size]) });
    const image = outs[pick(c.encoder.outputNames, 'image_embeddings', 'the picture reader')];
    const pos = outs[pick(c.encoder.outputNames.filter((n) => n.includes('positional')), 'image_positional_embeddings', 'the picture reader')];
    const e: Embedding = { image, pos, tensors: [image, pos] };
    cache.set(key, e);
    while (cache.size > 3) {
      const [oldest, v] = cache.entries().next().value as [string, Embedding];
      cache.delete(oldest);
      for (const t of v.tensors) t.dispose?.();
    }
    return e;
  };

  const once = async (c: Loaded, rgba: Uint8ClampedArray, width: number, height: number, points: readonly PromptPoint[]): Promise<AiMaskResult> => {
    const ws = workSize(width, height, AI_MASK_MODEL.workLong);
    if (!points.some((p) => p.keep)) return { mask: new Uint8Array(ws.w * ws.h), width: ws.w, height: ws.h, score: 0 };
    const key = pictureKey(rgba, width, height);
    const e = await embed(c, key, rgba, width, height);
    const { w, h } = samResize(width, height, AI_MASK_MODEL.size);
    const { coords, labels } = toModelPoints(points, w, h);
    const Tensor = c.ort.Tensor as unknown as TensorCtor;
    const names = c.decoder.inputNames;
    const feeds: Record<string, unknown> = {
      [pick(names, 'image_embeddings', 'the mask maker')]: e.image,
      [pick(names.filter((n) => n.includes('positional')), 'image_positional_embeddings', 'the mask maker')]: e.pos,
      [pick(names, 'input_points', 'the mask maker')]: new Tensor('float32', coords, [1, 1, points.length, 2]),
      [pick(names, 'input_labels', 'the mask maker')]: new Tensor('int64', BigInt64Array.from(labels, (v) => BigInt(v)), [1, 1, points.length]),
    };
    const unknown = names.filter((n) => !(n in feeds));
    if (unknown.length) throw new Error(`The AI Mask model does not look as expected: the mask maker also wants ${unknown.join(', ')}. The model file does not fit this version of the app.`);
    const out = await c.decoder.run(feeds);
    const iouT = out[pick(c.decoder.outputNames, 'iou_scores', 'the mask maker')];
    const maskT = out[pick(c.decoder.outputNames, 'pred_masks', 'the mask maker')];
    const iou = toFloats(iouT, await iouT.getData());
    const raw = toFloats(maskT, await maskT.getData());
    iouT.dispose?.();
    maskT.dispose?.();
    const grid = 256 * 256;
    const count = Math.max(1, Math.round(raw.length / grid));
    if (raw.length !== count * grid || count > 4) throw new Error(`The AI Mask model returned ${raw.length} mask values (expected 3 x 256 x 256). The model file does not fit this version of the app.`);
    const best = pickBest(iou, count);
    const logits = raw.subarray(best * grid, (best + 1) * grid);
    return { mask: logitsToMask(logits, w, h, ws.w, ws.h), width: ws.w, height: ws.h, score: Number.isFinite(iou[best]) ? Math.min(1, Math.max(0, iou[best])) : 0 };
  };

  const engineFor = (c: Loaded): AiMaskEngine => ({
    provider: c.provider,
    note: c.note ?? undefined,
    segment(rgba, width, height, points, signal) {
      const job = chain.then(async (): Promise<AiMaskResult> => {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const live = current ?? (await ensure());
        try {
          const r = await once(live, rgba, width, height, points);
          touch();
          return r;
        } catch (e) {
          if (isDeviceLost(e)) {
            await release(); // the next call loads fresh sessions
            throw new Error('The GPU was reset while the model was running. Tap again.');
          }
          if (isOutOfMemory(e)) {
            await release();
            throw new Error('The AI Mask model ran out of memory. Close other tabs and tap again.');
          }
          if (live.provider !== 'webgpu' || /does not look as expected|does not fit/.test(errText(e))) throw e instanceof Error ? e : new Error(errText(e));
          // WebGPU made the sessions but cannot run them (a missing operator, a driver bug): the processor can.
          cpuOnly = `WebGPU could not run the model (${errText(e)}), using the processor`;
          await release();
          const cpu = await ensure();
          const r = await once(cpu, rgba, width, height, points).catch((e2) => {
            throw new Error(`The AI Mask model stopped: ${errText(e2)}`);
          });
          touch();
          return r;
        }
      });
      chain = job.catch(() => undefined);
      return job;
    },
  });

  return {
    async modelReady() {
      const states = await Promise.all([AI_MASK_MODEL.encoder, AI_MASK_MODEL.decoder].map((id) => store.refresh(id)));
      return states.every((s) => s.state === 'ready');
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

let runtime: AiMaskRuntime | null = null;

/**
 * App start: make the runtime available to the AI Mask node. Creating it fetches and loads nothing. `onReady` is called when the model
 * files have just arrived (so the node can draw again instead of showing "needs the model").
 */
export function installAiMaskAi(onReady?: () => void): AiMaskRuntime {
  runtime ??= createAiMaskRuntime();
  setAiMaskService(runtime);
  const store = modelStore();
  const ids = [AI_MASK_MODEL.encoder, AI_MASK_MODEL.decoder];
  const allReady = () => ids.every((id) => store.status(id).state === 'ready');
  let started = false;
  let was = false;
  const sync = () => {
    if (!started) return; // the first answer comes from the refresh below
    const all = allReady();
    setAiMaskReadyHint(all);
    if (all && !was) onReady?.();
    was = all;
  };
  store.subscribe(sync);
  void Promise.all(ids.map((id) => store.refresh(id))).then(() => {
    started = true;
    was = allReady();
    setAiMaskReadyHint(was);
  }, () => undefined);
  return runtime;
}

export function aiMaskRuntime(): AiMaskRuntime | null {
  return runtime;
}
