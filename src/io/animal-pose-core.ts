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
import { defaultCreateDetector, defaultLoadModel, sha256Hex, type DetectorLike } from './object-finder';

export { defaultCreateDetector, defaultLoadModel, sha256Hex, type DetectorLike };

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

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

const pageBaseNow = () => (typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' ? self.location.href : 'http://localhost/');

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

/**
 * The box to crop the skeleton model around when the finder is skipped: the last skeleton's confident points (it follows the animal as it
 * moves) joined with the last box, grown by 20%. Normalised 0..1 in, normalised 0..1 out.
 */
export function followBox(prev: { box: readonly number[]; points: readonly (readonly number[])[]; pointScores: readonly number[] }): [number, number, number, number] {
  let [x0, y0, x1, y1] = prev.box;
  prev.points.forEach((p, i) => {
    if ((prev.pointScores[i] ?? 0) < 0.3) return;
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  });
  const gx = (x1 - x0) * 0.1;
  const gy = (y1 - y0) * 0.1;
  return [Math.max(0, x0 - gx), Math.max(0, y0 - gy), Math.min(1, x1 + gx), Math.min(1, y1 + gy)];
}

/** Mean point confidence below this: the animal is lost, the finder runs again at once. */
export const LOST_BELOW = 0.2;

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
      sinceFind.clear();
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
  /** Pictures since the finder last ran, per node (live frames only). */
  const sinceFind = new Map<string, number>();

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
        const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
        const every = Math.max(1, Math.floor(o.findEvery ?? 1));
        const prevFound = lastAnswer.get(key)?.found ?? [];
        const n = (sinceFind.get(key) ?? 0) + 1;
        let found: AnimalFound[] | null = null;
        // Live and the finder ran recently: skip it, run the skeleton model on the last boxes (it moves with the animal).
        if (o.live && every > 1 && n < every && prevFound.length > 0) {
          const boxes = prevFound.map((f) => followBox(f));
          const sk = await skeletons(live, data, width, height, boxes.map((b): [number, number, number, number] => [b[0] * width, b[1] * height, b[2] * width, b[3] * height]));
          if (sk.every((k) => mean(k.pointScores) >= LOST_BELOW)) {
            found = prevFound.map((f, i): AnimalFound => ({ label: f.label, score: f.score, box: boxes[i], ...sk[i] }));
            sinceFind.set(key, n);
          }
        }
        if (!found) {
          const boxes = live.detector
            .detect(frame, o.minConfidence)
            .filter((d) => d.score >= o.minConfidence && keepClass(d.label, o.kind))
            .sort((a, b) => area(b.box) - area(a.box))
            .slice(0, o.max);
          const sk = await skeletons(live, data, width, height, boxes.map((d) => d.box));
          found = boxes.map((d, i): AnimalFound => ({ label: d.label.toLowerCase(), score: d.score, box: norm(d.box), ...sk[i] }));
          sinceFind.set(key, 0);
        }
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
