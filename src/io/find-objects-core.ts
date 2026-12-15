/**
 * All the model work of the Object Detection node. It runs inside a Web Worker (find-objects.worker.ts) so the page never waits for it, or on the
 * page when no worker can start, or in tests with fakes. Pixels in, plain things out; it knows no page, no node and no GPU picture.
 *
 *  - BOXES: the small object finder that ships with the app (object-finder.ts), made on first use.
 *  - SHAPES: RF-DETR-Seg Nano with onnxruntime-web. The file ships in public/models/ and is fetched on first use (SHA-256 checked), unless the
 *    caller hands one over with `setShapesModel` (tests). WebGPU first, WebAssembly when the card cannot run it. If the model cannot be loaded or
 *    run at all, the answer falls back to boxes (and says so through `shapesFailed`).
 *  - Jobs run one at a time; everything is released after a while idle.
 */
import { FIND_OBJECTS_MODEL, type FindObjectsAnswer, type FindObjectsOptions, type FoundObject } from '../engine/lib/find-objects-bridge';
import { decodeSeg, pickObjects, preprocessSquare } from '../engine/lib/find-objects-math';
import { halfToFloat } from '../engine/lib/depth-ai-math';
import { defaultLoadOrt } from './ort-load';
import type { OrtLike, OrtSessionLike, OrtTensorLike } from './depth-ai';
import { defaultCreateDetector, defaultLoadModel, loadObjectFinder, sha256Hex, type DetectorLike } from './object-finder';

export interface FindObjectsCoreOptions {
  loadOrt?: () => Promise<OrtLike>;
  loadModel?: (file: string) => Promise<Uint8Array>;
  createDetector?: (model: Uint8Array) => Promise<DetectorLike>;
  hasWebGpu?: () => Promise<boolean>;
  pageBase?: string;
  idleMs?: number;
  /** Mean and standard deviation the shapes model's input is normalised with (ImageNet). */
  mean?: [number, number, number];
  std?: [number, number, number];
}

export interface FindObjectsCore {
  open(): Promise<string>;
  /** Hand over (or take away, with null) the shapes model's file. The page has checked it. */
  setShapesModel(bytes: Uint8Array | null): Promise<void>;
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, o: FindObjectsOptions): Promise<FindObjectsAnswer>;
  readonly provider: string;
  dispose(): Promise<void>;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);
const pageBaseNow = () => (typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' ? self.location.href : 'http://localhost/');

async function defaultHasWebGpu(): Promise<boolean> {
  try {
    const gpu = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu : undefined;
    return !!gpu && !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

function floats(t: OrtTensorLike, raw: ArrayLike<number>): Float32Array {
  const out = new Float32Array(raw.length);
  if (t.type === 'float16' && raw instanceof Uint16Array) for (let i = 0; i < raw.length; i++) out[i] = halfToFloat(raw[i]);
  else for (let i = 0; i < raw.length; i++) out[i] = raw[i];
  return out;
}

/** The session's output called `want`, else the one at position `fallback`. */
function outputName(names: readonly string[], wants: readonly string[], fallback: number): string {
  for (const w of wants) {
    const f = names.find((n) => n === w);
    if (f) return f;
  }
  return wants.map((w) => names.find((n) => n.includes(w))).find(Boolean) ?? names[fallback];
}

export function createFindObjectsCore(opts: FindObjectsCoreOptions = {}): FindObjectsCore {
  const pageBase = opts.pageBase ?? pageBaseNow();
  const loadOrt = opts.loadOrt ?? (() => defaultLoadOrt(pageBase));
  const loadModel = opts.loadModel ?? defaultLoadModel(pageBase);
  const createDetector = opts.createDetector ?? defaultCreateDetector(pageBase);
  const hasWebGpu = opts.hasWebGpu ?? defaultHasWebGpu;
  const idleMs = opts.idleMs ?? 30000;
  const mean = opts.mean ?? [0.485, 0.456, 0.406];
  const std = opts.std ?? [0.229, 0.224, 0.225];

  let detector: Promise<DetectorLike> | null = null;
  let shapesBytes: Uint8Array | null = null;
  let session: Promise<{ s: OrtSessionLike; ort: OrtLike; provider: string }> | null = null;
  let shapesBroken = false;
  let gpuBroken = false;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;
  let provider = 'boxes';

  const finder = () => {
    detector ??= loadObjectFinder(loadModel, createDetector).catch((e) => {
      detector = null;
      throw new Error(errText(e));
    });
    return detector;
  };

  const makeSession = async () => {
    const ort = await loadOrt();
    if (!shapesBytes) {
      const loaded = await loadModel(FIND_OBJECTS_MODEL.file);
      if ((await sha256Hex(loaded)) !== FIND_OBJECTS_MODEL.sha256) throw new Error('The outline model file is not the expected one.');
      shapesBytes = loaded;
    }
    const bytes = shapesBytes;
    if (!gpuBroken && (await hasWebGpu())) {
      try {
        return { s: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }), ort, provider: 'webgpu' };
      } catch (e) {
        gpuBroken = true;
        console.info('Object Detection: the graphics card could not start the shapes model, using the processor:', errText(e));
      }
    }
    return { s: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), ort, provider: 'wasm' };
  };
  const shapesSession = () => {
    session ??= makeSession().catch((e) => {
      session = null;
      throw e;
    });
    return session;
  };

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const d = detector;
    const s = session;
    detector = null;
    session = null;
    try {
      (await d)?.close();
    } catch {
      /* gone */
    }
    try {
      await (await s)?.s.release();
    } catch {
      /* gone */
    }
  };
  const touch = () => {
    if (idle) clearTimeout(idle);
    if (idleMs > 0) idle = setTimeout(() => { chain = chain.then(release, release); }, idleMs);
  };

  const withBoxes = async (rgba: Uint8ClampedArray, width: number, height: number, o: FindObjectsOptions): Promise<FindObjectsAnswer> => {
    const det = await finder();
    const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
    const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
    const raw: FoundObject[] = det.detect(frame, Math.min(o.sure, 0.2)).map((d) => ({
      label: d.label.toLowerCase(),
      score: d.score,
      box: [Math.max(0, d.box[0] / width), Math.max(0, d.box[1] / height), Math.min(1, d.box[2] / width), Math.min(1, d.box[3] / height)],
    }));
    provider = 'boxes';
    return { objects: pickObjects(raw, o), withShapes: false };
  };

  const withShapes = async (rgba: Uint8ClampedArray, width: number, height: number, o: FindObjectsOptions): Promise<FindObjectsAnswer> => {
    const { s, ort, provider: prov } = await shapesSession();
    const size = FIND_OBJECTS_MODEL.input;
    const input = preprocessSquare(rgba, width, height, size, mean, std);
    const Tensor = ort.Tensor as unknown as new (type: string, data: ArrayBufferView, dims: readonly number[]) => unknown;
    const out = await s.run({ [s.inputNames[0]]: new Tensor('float32', input, [1, 3, size, size]) });
    const names = s.outputNames;
    const get = async (wants: string[], i: number) => {
      const t = out[outputName(names, wants, i)];
      const v = floats(t, (await t.getData()) as ArrayLike<number>);
      return v;
    };
    let dets: Float32Array, labels: Float32Array, masks: Float32Array;
    try {
      dets = await get(['dets', 'pred_boxes'], 0);
      labels = await get(['labels', 'pred_logits'], 1);
      masks = await get(['masks', 'pred_masks'], 2);
    } finally {
      for (const t of Object.values(out)) (t as OrtTensorLike).dispose?.();
    }
    const n = dets.length / 4;
    const classes = Math.round(labels.length / Math.max(1, n));
    const side = Math.round(Math.sqrt(masks.length / Math.max(1, n)));
    if (n < 1 || dets.length !== n * 4 || classes !== FIND_OBJECTS_MODEL.classes || masks.length !== n * side * side) {
      throw new Error(`The shapes model does not look as expected (answers of ${dets.length}, ${labels.length} and ${masks.length} numbers). The model file does not fit this version of the app.`);
    }
    provider = prov;
    return { objects: pickObjects(decodeSeg({ dets, labels, masks, n, classes, side }, Math.min(o.sure, 0.2)), o), withShapes: true };
  };

  const core: FindObjectsCore = {
    get provider() {
      return provider;
    },
    async open() {
      if (idle) clearTimeout(idle);
      idle = null;
      if (!o_wantsShapes()) await finder();
      touch();
      return provider;
    },
    async setShapesModel(bytes) {
      shapesBytes = bytes;
      shapesBroken = false;
      const s = session;
      session = null;
      try {
        await (await s)?.s.release();
      } catch {
        /* gone */
      }
    },
    detect(rgba, width, height, _timeMs, _key, o) {
      if (idle) clearTimeout(idle);
      idle = null;
      const job = chain.then(async (): Promise<FindObjectsAnswer> => {
        try {
          let failed = false;
          if (o.shapes && !shapesBroken) {
            const drop = () => {
              const s = session;
              session = null;
              void s?.then((x) => x.s.release()).catch(() => undefined);
            };
            try {
              return await withShapes(rgba, width, height, o);
            } catch (e) {
              const wasGpu = (await session?.catch(() => undefined))?.provider === 'webgpu';
              console.info('Object Detection: the shapes model could not run:', errText(e));
              drop();
              if (wasGpu) {
                // A card that starts the model but fails while running it: try once more on the processor before giving up.
                gpuBroken = true;
                try {
                  return await withShapes(rgba, width, height, o);
                } catch (e2) {
                  console.info('Object Detection: the shapes model could not run on the processor either, finding boxes only:', errText(e2));
                  drop();
                }
              }
              shapesBroken = true;
              failed = true;
            }
          }
          const boxes = await withBoxes(rgba, width, height, o);
          return failed ? { ...boxes, shapesFailed: true } : boxes;
        } finally {
          touch();
        }
      });
      chain = job.catch(() => undefined);
      return job;
    },
    dispose: release,
  };
  const o_wantsShapes = () => !!shapesBytes && !shapesBroken;
  return core;
}
