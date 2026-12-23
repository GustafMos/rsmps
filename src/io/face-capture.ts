/**
 * Face finder runtime for the Face Capture node: Google's face landmarker through `@mediapipe/tasks-vision`, used through `FaceCaptureService`
 * (src/engine/lib/face-capture-bridge.ts).
 *
 *  - The model file SHIPS with the app (public/models/, so it is also inside the desktop and phone apps); it is fetched on first use and its
 *    SHA-256 is checked. The package's WebAssembly ships as `mediapipe/` (vite-plugins/mediapipe-files.ts). Nothing loads until a node asks,
 *    and nothing is downloaded from the internet.
 *  - Runs in video mode with rising timestamps; when the frame time jumps back (scrubbing, looping) or another node asks, tracking starts fresh.
 *    Not on a live input (`liveInput`): there only another node asking starts fresh, since a rebuild takes long enough to freeze the picture.
 *  - Tries the graphics card first, then the processor.
 */
import { FACE_CAPTURE_MODEL, setFaceCaptureService, type FaceCaptureEngine, type FaceCaptureService } from '../engine/lib/face-capture-bridge';
import { convertFace } from '../engine/lib/face-capture';
import { sha256Hex } from './face-detect';
import { createWorkerLandmarker } from './mediapipe-proxy';

/** What the landmarker returns, as far as we read it. */
export interface RawFaceResult {
  faceLandmarks: { x: number; y: number; z?: number }[][];
  faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[];
  facialTransformationMatrixes?: { data: ArrayLike<number> }[];
}

/** The slice of the face landmarker that we use (tests pass a fake). */
export interface LandmarkerLike {
  setOptions(o: { runningMode?: 'IMAGE' | 'VIDEO'; numFaces?: number; minFaceDetectionConfidence?: number; minFacePresenceConfidence?: number; minTrackingConfidence?: number }): Promise<void> | void;
  detectForVideo(image: ImageData, timestampMs: number): RawFaceResult | Promise<RawFaceResult>; // a promise when it runs in a worker
  close(): void;
}

export interface CreateArgs {
  model: Uint8Array;
  delegate: 'GPU' | 'CPU';
  numFaces: number;
}

export interface FaceCaptureRuntimeOptions {
  /** The model file's bytes. Default: fetch `models/<file>` next to the page. */
  loadModel?: () => Promise<Uint8Array>;
  /** Make a landmarker. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  create?: (a: CreateArgs) => Promise<LandmarkerLike>;
  /** Release the landmarker after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface FaceCaptureRuntime extends FaceCaptureService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${FACE_CAPTURE_MODEL.file}`, base()).href);
  if (!res.ok) throw new Error(`The face finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The landmarker on the page's own thread (where there is no worker, or the worker could not start). */
async function createOnPage(a: CreateArgs): Promise<LandmarkerLike> {
  const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', base()).href); // the package adds the slash
  return (await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: a.model, delegate: a.delegate },
    runningMode: 'VIDEO',
    numFaces: a.numFaces,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  })) as unknown as LandmarkerLike;
}

/**
 * Default: in a Web Worker, so finding faces never holds up the page. When the worker cannot start (or, for the graphics card, cannot get WebGL
 * there) the same landmarker runs on the page's own thread, as before.
 */
async function defaultCreate(a: CreateArgs): Promise<LandmarkerLike> {
  try {
    return (await createWorkerLandmarker({ task: 'face', model: a.model, delegate: a.delegate, count: a.numFaces, wasmBase: new URL('mediapipe', base()).href })) as unknown as LandmarkerLike;
  } catch {
    return createOnPage(a);
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

export function createFaceCaptureRuntime(opts: FaceCaptureRuntimeOptions = {}): FaceCaptureRuntime {
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const create = opts.create ?? defaultCreate;
  const idleMs = opts.idleMs ?? 30000;
  type Live = { lm: LandmarkerLike; provider: string; numFaces: number; model: Uint8Array; conf: number };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;
  // Continuity of the video the landmarker is following.
  let lastKey = '';
  let lastTime = -Infinity;
  let stamp = 0;
  let provider = 'none';

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const l = loading;
    loading = null;
    lastKey = '';
    lastTime = -Infinity;
    try {
      (await l)?.lm.close();
    } catch {
      /* already gone */
    }
  };
  const ensure = () => {
    loading ??= (async () => {
      const model = await loadModel();
      if ((await sha256Hex(model)) !== FACE_CAPTURE_MODEL.sha256) throw new Error('The face finder model file is not the expected one.');
      try {
        return { lm: await create({ model, delegate: 'GPU', numFaces: 1 }), provider: 'gpu', numFaces: 1, model, conf: -1 };
      } catch {
        return { lm: await create({ model, delegate: 'CPU', numFaces: 1 }), provider: 'cpu', numFaces: 1, model, conf: -1 };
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

  const engine: FaceCaptureEngine = {
    get provider() {
      return provider;
    },
    detect(rgba, width, height, timeMs, key, o) {
      const job = chain.then(async () => {
        let live = await ensure();
        provider = live.provider;
        // Behind a live source the pictures keep coming in real time, so a jump in project time (the loop restarting) is not one for the tracker.
        const jump = key !== lastKey || (!o.liveInput && (timeMs < lastTime || timeMs - lastTime > 1500));
        if (jump) {
          // Switching the mode forgets who was being followed, so a new video or a rewind starts from a fresh look.
          await live.lm.setOptions({ runningMode: 'IMAGE', numFaces: o.max });
          await live.lm.setOptions({ runningMode: 'VIDEO' });
          stamp += 33;
        } else stamp += o.liveInput && timeMs <= lastTime ? 33 : Math.max(1, Math.round(timeMs - lastTime)); // always rising, as video mode requires
        if (live.numFaces !== o.max) {
          await live.lm.setOptions({ numFaces: o.max });
          live.numFaces = o.max;
        }
        if (live.conf !== o.minConfidence) {
          await live.lm.setOptions({ minFaceDetectionConfidence: o.minConfidence, minFacePresenceConfidence: o.minConfidence, minTrackingConfidence: o.minConfidence });
          live.conf = o.minConfidence;
        }
        lastKey = key;
        lastTime = timeMs;
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
        let res: RawFaceResult;
        try {
          res = await live.lm.detectForVideo(frame, stamp);
        } catch (e) {
          if (live.provider !== 'gpu') throw e;
          // The graphics card path failed while running: carry on with the processor.
          try {
            live.lm.close();
          } catch {
            /* ignore */
          }
          const lm = await create({ model: live.model, delegate: 'CPU', numFaces: o.max });
          live = { lm, provider: 'cpu', numFaces: o.max, model: live.model, conf: -1 };
          provider = 'cpu';
          loading = Promise.resolve(live);
          stamp += 33;
          res = await lm.detectForVideo(frame, stamp);
        }
        touch();
        return res.faceLandmarks.slice(0, o.max).map((pts, i) => convertFace(pts, res.faceBlendshapes?.[i]?.categories, res.facialTransformationMatrixes?.[i]?.data));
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

let runtime: FaceCaptureRuntime | null = null;

/** App start: make the face finder available to Face Capture. Creating it loads nothing. */
export function installFaceCapture(): FaceCaptureRuntime {
  runtime ??= createFaceCaptureRuntime();
  setFaceCaptureService(runtime);
  return runtime;
}
