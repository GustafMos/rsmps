/**
 * Animal finder runtime for the Animal Pose node, used through `AnimalPoseService` (src/engine/lib/animal-pose-bridge.ts).
 *
 *  - FINDER: Google's EfficientDet-Lite0 through `@mediapipe/tasks-vision` (WebAssembly shared with Body Pose, `mediapipe/`), picture mode,
 *    on the processor. Only animal classes are kept.
 *  - SKELETON: our own 17-point model through onnxruntime-web (the lazily loaded `ort/` files AI Depth and Detect Faces share), on the
 *    processor (WebAssembly). It looks at the animal cropped by its box, exactly as scripts/animal-pose/train.py does.
 *  - Both model files SHIP with the app (public/models/, so also inside the desktop and phone apps); each is fetched on first use and its
 *    SHA-256 is checked. Nothing is downloaded from the internet. ONE of each, jobs serialised, released after a while idle.
 */
import {
  ANIMAL_DETECTOR_MODEL,
  ANIMAL_POSE_MODEL,
  setAnimalPoseService,
  type AnimalFound,
  type AnimalPoseEngine,
  type AnimalPoseService,
} from '../engine/lib/animal-pose-bridge';
import { cropPointToPicture, cropRect, cropToInput, decodeHeatmaps, keepClass } from '../engine/lib/animal-pose';
import { defaultLoadOrt, type OrtLike } from './depth-ai';
import { sha256Hex } from './face-detect';

/** What we use of an object detection result (tests pass a fake). Boxes are in pixels. */
export interface DetectorLike {
  detect(image: ImageData, minScore: number): { box: [number, number, number, number]; label: string; score: number }[];
  close(): void;
}

export interface AnimalPoseRuntimeOptions {
  loadOrt?: () => Promise<OrtLike>;
  /** A model file's bytes by file name. Default: fetch `models/<file>` next to the page. */
  loadModel?: (file: string) => Promise<Uint8Array>;
  /** Make the finder from its file. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  createDetector?: (model: Uint8Array) => Promise<DetectorLike>;
  /** Release the models after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface AnimalPoseRuntime extends AnimalPoseService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(file: string): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${file}`, base()).href);
  if (!res.ok) throw new Error(`The animal finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

async function defaultCreateDetector(model: Uint8Array): Promise<DetectorLike> {
  const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', base()).href);
  const od = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
    runningMode: 'IMAGE',
    maxResults: 20,
    scoreThreshold: 0.2,
  });
  return {
    detect(image, minScore) {
      void od.setOptions({ scoreThreshold: minScore });
      return od.detect(image).detections.flatMap((d) => {
        const b = d.boundingBox;
        const c = d.categories[0];
        return b && c ? [{ box: [b.originX, b.originY, b.originX + b.width, b.originY + b.height] as [number, number, number, number], label: c.categoryName, score: c.score }] : [];
      });
    },
    close: () => od.close(),
  };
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
  const hm = await run(cropToInput(rgba, width, height, crop, input));
  const d = decodeHeatmaps(hm, keypoints, heat, heat, input);
  return { points: d.points.map((p) => cropPointToPicture(p, crop, input, width, height)), pointScores: d.conf.map((c) => Math.max(0, Math.min(1, c))) };
}

export function createAnimalPoseRuntime(opts: AnimalPoseRuntimeOptions = {}): AnimalPoseRuntime {
  const loadOrt = opts.loadOrt ?? defaultLoadOrt;
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const createDetector = opts.createDetector ?? defaultCreateDetector;
  const idleMs = opts.idleMs ?? 30000;
  type Live = { session: Awaited<ReturnType<OrtLike['InferenceSession']['create']>>; ort: OrtLike; detector: DetectorLike };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const l = loading;
    loading = null;
    try {
      const live = await l;
      live?.detector.close();
      await live?.session.release();
    } catch {
      /* already gone */
    }
  };
  const ensure = () => {
    loading ??= (async () => {
      const det = await loadModel(ANIMAL_DETECTOR_MODEL.file);
      if ((await sha256Hex(det)) !== ANIMAL_DETECTOR_MODEL.sha256) throw new Error('The animal finder model file is not the expected one.');
      const pose = await loadModel(ANIMAL_POSE_MODEL.file);
      // TODO(animal-pose): the check is skipped while the constant is empty; fill ANIMAL_POSE_MODEL.sha256 when the trained file is committed.
      if (ANIMAL_POSE_MODEL.sha256 && (await sha256Hex(pose)) !== ANIMAL_POSE_MODEL.sha256) throw new Error('The animal skeleton model file is not the expected one.');
      const ort = await loadOrt();
      const session = await ort.InferenceSession.create(pose, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      const detector = await createDetector(det);
      return { session, ort, detector };
    })().catch((e) => {
      loading = null;
      throw e;
    });
    return loading;
  };
  const touch = () => {
    if (idle) clearTimeout(idle);
    // Released through the job chain, so a job that started just before the timer fired finishes first.
    if (idleMs > 0) idle = setTimeout(() => { chain = chain.then(release, release); }, idleMs);
  };

  const engine: AnimalPoseEngine = {
    provider: 'wasm',
    detect(rgba, width, height, _timeMs, _key, o) {
      const job = chain.then(async () => {
        const live = await ensure();
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
        const boxes = live.detector
          .detect(frame, o.minConfidence)
          .filter((d) => d.score >= o.minConfidence && keepClass(d.label, o.kind))
          .sort((a, b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) - (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]))
          .slice(0, o.max);
        const found: AnimalFound[] = [];
        for (const d of boxes) {
          const sk = await skeletonFor(rgba, width, height, d.box, async (input) => {
            const out = await live.session.run({ [live.session.inputNames[0]]: new live.ort.Tensor('float32', input, [1, 3, ANIMAL_POSE_MODEL.input, ANIMAL_POSE_MODEL.input]) });
            return (await out[live.session.outputNames[0]].getData()) as ArrayLike<number>;
          });
          found.push({
            label: d.label.toLowerCase(),
            score: d.score,
            box: [Math.max(0, d.box[0] / width), Math.max(0, d.box[1] / height), Math.min(1, d.box[2] / width), Math.min(1, d.box[3] / height)],
            ...sk,
          });
        }
        touch();
        return found;
      });
      chain = job.catch(() => undefined);
      return job;
    },
  };
  return {
    async open() {
      await ensure();
      touch();
      return engine;
    },
    dispose: release,
  };
}

let runtime: AnimalPoseRuntime | null = null;

/** App start: make the animal finder available to Animal Pose. Creating it loads nothing. */
export function installAnimalPose(): AnimalPoseRuntime {
  runtime ??= createAnimalPoseRuntime();
  setAnimalPoseService(runtime);
  return runtime;
}
