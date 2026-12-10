/**
 * All the model work of the Animal Pose node: the finder (EfficientDet-Lite0 through MediaPipe), the crop, the skeleton model
 * (onnxruntime-web) and the decoding. It runs inside a Web Worker (animal-pose.worker.ts) so the page never waits for it, or on the page
 * itself when no worker can start, or in tests with fakes. It knows no page, no node and no GPU picture: pixels in, plain animals out.
 *
 *  - FINDER: made once with a low score (0.2); it never gets new options per frame. The node's "Min confidence" is applied here, in code.
 *  - SKELETON: on the graphics card (WebGPU, `ANIMAL_POSE_MODEL_GPU`) when the browser has one, else on the processor (WebAssembly,
 *    `ANIMAL_POSE_MODEL`). If the card cannot make the session or its first run fails, it falls back to the processor for good.
 *  - Model files SHIP with the app (public/models/); each is fetched on first use and SHA-256 checked.
 *    ONE of each, jobs serialised, released after a while idle.
 */
import {
  ANIMAL_DETECTOR_MODEL,
  ANIMAL_POSE_MODEL,
  ANIMAL_POSE_MODEL_GPU,
  type AnimalFound,
  type AnimalPoseOptions,
} from '../engine/lib/animal-pose-bridge';
import {
  cropPointToPicture,
  cropRect,
  cropToInput,
  decodeHeatmaps,
  keepClass,
} from '../engine/lib/animal-pose';
import type { OrtLike, OrtSessionLike } from './depth-ai';
import { defaultLoadOrt } from './ort-load';

/** What we use of an object detection result (tests pass a fake). Boxes are in pixels. */
export interface DetectorLike {
  detect(image: ImageData, minScore: number): { box: [number, number, number, number]; label: string; score: number }[];
  close(): void;
}

export interface AnimalPoseCoreOptions {
  loadOrt?: () => Promise<OrtLike>;
  /** A model file's bytes by file name. Default: fetch `models/<file>` next to the page. */
  loadModel?: (file: string) => Promise<Uint8Array>;
  /** Make the finder from its file. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  createDetector?: (model: Uint8Array) => Promise<DetectorLike>;
  /** Has the browser a graphics card for the skeleton model? Default: ask `navigator.gpu`. */
  hasWebGpu?: () => Promise<boolean>;
  /** The page's URL, for the default loaders (a worker's own location is not the page's). Default: this page. */
  pageBase?: string;
  /** Release the models after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface AnimalPoseCore {
  /** Load the models (once). Resolves with where the skeleton model runs. */
  open(): Promise<string>;
  detect(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, key: string, o: AnimalPoseOptions): Promise<AnimalFound[]>;
  readonly provider: string;
  dispose(): Promise<void>;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

const pageBaseNow = () => (typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' ? self.location.href : 'http://localhost/');

export function defaultLoadModel(pageBase: string) {
  return async (file: string): Promise<Uint8Array> => {
    const res = await fetch(new URL(`models/${file}`, pageBase).href);
    if (!res.ok) throw new Error(`The animal model "${file}" could not be loaded (${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  };
}

export function defaultCreateDetector(pageBase: string) {
  return async (model: Uint8Array): Promise<DetectorLike> => {
    const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', pageBase).href);
    // Made once, with the lowest score we ever want; the node's own minimum is applied to the answer. (setOptions rebuilds the graph.)
    const od = await ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
      runningMode: 'IMAGE',
      maxResults: 20,
      scoreThreshold: 0.2,
    });
    return {
      detect(image) {
        return od.detect(image).detections.flatMap((d) => {
          const b = d.boundingBox;
          const c = d.categories[0];
          return b && c ? [{ box: [b.originX, b.originY, b.originX + b.width, b.originY + b.height] as [number, number, number, number], label: c.categoryName, score: c.score }] : [];
        });
      },
      close: () => od.close(),
    };
  };
}

export async function defaultHasWebGpu(): Promise<boolean> {
  try {
    const gpu = (typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu : undefined);
    return !!gpu && !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

/** Skeleton for one animal: crop, run, decode, back to picture coordinates. `run` gets the model input and gives the heatmaps. */
export async function skeletonFor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  boxPx: [number, number, number, number],
  run: (input: Float32Array) => Promise<ArrayLike<number>>,
): Promise<{ points: [number, number][]; pointScores: number[] }> {
  const { input, heat, keypoints } = ANIMAL_POSE_MODEL;
  const crop = cropRect(boxPx);
  const x = cropToInput(rgba, width, height, crop, input);
  const hm = await run(x);
  const d = decodeHeatmaps(hm, keypoints, heat, heat, input);
  return { points: d.points.map((p) => cropPointToPicture(p, crop, input, width, height)), pointScores: d.conf.map((c) => Math.max(0, Math.min(1, c))) };
}

/** A cheap fingerprint of a picture: about 300 000 sampled bytes of a 960 x 540 one (well under a millisecond). Same fingerprint = the same picture for our purpose. */
export function pictureFingerprint(rgba: Uint8ClampedArray, width: number, height: number): string {
  let h = 2166136261;
  const n = width * height * 4;
  for (let i = 0; i < n; i += 7) h = Math.imul(h ^ rgba[i], 16777619);
  return `${width}x${height}:${n}:${h >>> 0}`;
}

const area = (b: readonly number[]) => (b[2] - b[0]) * (b[3] - b[1]);

export function createAnimalPoseCore(opts: AnimalPoseCoreOptions = {}): AnimalPoseCore {
  const pageBase = opts.pageBase ?? pageBaseNow();
  const loadOrt = opts.loadOrt ?? (() => defaultLoadOrt(pageBase));
  const loadModel = opts.loadModel ?? defaultLoadModel(pageBase);
  const createDetector = opts.createDetector ?? defaultCreateDetector(pageBase);
  const hasWebGpu = opts.hasWebGpu ?? defaultHasWebGpu;
  const idleMs = opts.idleMs ?? 30000;

  type Live = { session: OrtSessionLike; ort: OrtLike; detector: DetectorLike; provider: 'webgpu' | 'wasm'; proven: boolean };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;
  /** The graphics card failed once: stay on the processor. */
  let gpuBroken = false;
  let provider = 'wasm';

  const checked = async (file: string, sha256: string, what: string): Promise<Uint8Array> => {
    const bytes = await loadModel(file);
    if ((await sha256Hex(bytes)) !== sha256) throw new Error(`The animal ${what} model file is not the expected one.`);
    return bytes;
  };
  const wasmSession = async (ort: OrtLike) => ort.InferenceSession.create(await checked(ANIMAL_POSE_MODEL.file, ANIMAL_POSE_MODEL.sha256, 'skeleton'), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const l = loading;
    loading = null;
    try {
      const live = await l;
      live?.detector.close();
      lastAnswer.clear();
      await live?.session.release();
    } catch {
      /* already gone */
    }
  };
  const ensure = () => {
    loading ??= (async () => {
      const det = await checked(ANIMAL_DETECTOR_MODEL.file, ANIMAL_DETECTOR_MODEL.sha256, 'finder');
      const ort = await loadOrt();
      // The finder first: if it throws, no skeleton session exists yet to leak on every retry.
      const detector = await createDetector(det);
      let session: OrtSessionLike | null = null;
      try {
        let prov: 'webgpu' | 'wasm' = 'wasm';
        const card = !gpuBroken && (await hasWebGpu());
        if (!card && !gpuBroken) console.info('Animal pose: no graphics card for the skeleton model here, using the processor');
        if (card) {
          try {
            session = await ort.InferenceSession.create(await checked(ANIMAL_POSE_MODEL_GPU.file, ANIMAL_POSE_MODEL_GPU.sha256, 'skeleton'), { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
            prov = 'webgpu';
          } catch (e) {
            gpuBroken = true;
            console.info('Animal pose: the graphics card could not start the skeleton model, using the processor:', errText(e));
          }
        }
        session ??= await wasmSession(ort);
        provider = prov;
        return { session, ort, detector, provider: prov, proven: prov === 'wasm' };
      } catch (e) {
        try {
          detector.close();
        } catch {
          /* gone */
        }
        throw e;
      }
    })().catch((e) => {
      loading = null;
      throw new Error(errText(e));
    });
    return loading;
  };
  const touch = () => {
    if (idle) clearTimeout(idle);
    // Released through the job chain, so a job that started just before the timer fired finishes first.
    if (idleMs > 0) idle = setTimeout(() => { chain = chain.then(release, release); }, idleMs);
  };

  /** One run of the skeleton model. The first run on the card that throws moves everything to the processor for good. */
  const runModel = async (live: Live, input: Float32Array): Promise<ArrayLike<number>> => {
    const size = ANIMAL_POSE_MODEL.input;
    const go = async () => {
      const out = await live.session.run({ [live.session.inputNames[0]]: new live.ort.Tensor('float32', input, [1, 3, size, size]) });
      return (await out[live.session.outputNames[0]].getData()) as ArrayLike<number>;
    };
    if (live.provider === 'wasm' || live.proven) return go();
    try {
      const r = await go();
      live.proven = true;
      return r;
    } catch (e) {
      gpuBroken = true;
      console.info('Animal pose: the skeleton model failed on the graphics card, using the processor:', errText(e));
      try {
        await live.session.release();
      } catch {
        /* gone */
      }
      live.session = await wasmSession(live.ort);
      live.provider = 'wasm';
      live.proven = true;
      provider = 'wasm';
      return go();
    }
  };

  const skeletons = async (live: Live, rgba: Uint8ClampedArray, width: number, height: number, boxes: [number, number, number, number][]) => {
    const out: { points: [number, number][]; pointScores: number[] }[] = [];
    for (const b of boxes) {
      out.push(await skeletonFor(rgba, width, height, b, (input) => runModel(live, input)));
    }
    return out;
  };

  /** The newest answer per node and what it was made from: a picture that did not change (a still, a paused video) is not searched again. */
  const lastAnswer = new Map<string, { sig: string; found: AnimalFound[] }>();

  const core: AnimalPoseCore = {
    get provider() {
      return provider;
    },
    async open() {
      if (idle) clearTimeout(idle);
      idle = null;
      const live = await ensure();
      touch();
      return live.provider;
    },
    detect(rgba, width, height, timeMs, key, o) {
      // A job is starting: no release may be queued behind it by a timer that fires meanwhile.
      if (idle) clearTimeout(idle);
      idle = null;
      const job = chain.then(async () => {
        const live = await ensure();
        const sig = `${pictureFingerprint(rgba, width, height)}|${o.kind}|${o.max}|${o.minConfidence}`;
        const same = lastAnswer.get(key);
        if (same && same.sig === sig) {
          touch();
          return same.found;
        }
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const norm = (b: readonly number[]): [number, number, number, number] => [Math.max(0, b[0] / width), Math.max(0, b[1] / height), Math.min(1, b[2] / width), Math.min(1, b[3] / height)];

        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
        const boxes = live.detector
          .detect(frame, o.minConfidence)
          .filter((d) => d.score >= o.minConfidence && keepClass(d.label, o.kind))
          .sort((a, b) => area(b.box) - area(a.box))
          .slice(0, o.max);
        const sk = await skeletons(live, data, width, height, boxes.map((d) => d.box));
        const found = boxes.map((d, i): AnimalFound => ({ label: d.label.toLowerCase(), score: d.score, box: norm(d.box), ...sk[i] }));
        if (lastAnswer.size > 32) lastAnswer.delete(lastAnswer.keys().next().value as string);
        lastAnswer.set(key, { sig, found });
        touch();
        return found;
      });
      chain = job.catch(() => undefined);
      return job;
    },
    dispose: release,
  };
  return core;
}
