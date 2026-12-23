/**
 * Body finder runtime for the Body Pose node: Google's pose landmarker through `@mediapipe/tasks-vision`, used through `BodyPoseService`
 * (src/engine/lib/body-pose-bridge.ts).
 *
 *  - The model file SHIPS with the app (public/models/, so it is also inside the desktop and phone apps); it is fetched on first use and its
 *    SHA-256 is checked. The package's WebAssembly ships as `mediapipe/` (vite-plugins/mediapipe-files.ts). Nothing loads until a node asks,
 *    and nothing is downloaded from the internet.
 *  - Runs in video mode with rising timestamps; when the frame time jumps back (scrubbing, looping) or another node asks, tracking starts fresh.
 *    Not on a live input (`liveInput`): there only another node asking starts fresh, since a rebuild takes long enough to freeze the picture.
 *  - Tries the graphics card first, then the processor.
 */
import { BODY_POSE_MODEL, setBodyPoseService, type BodyPoseEngine, type BodyPoseService } from '../engine/lib/body-pose-bridge';
import { convertPerson, type RawLandmark } from '../engine/lib/body-pose';
import { sha256Hex } from './face-detect';
import { createWorkerLandmarker } from './mediapipe-proxy';

type PoseResult = { landmarks: RawLandmark[][]; worldLandmarks: RawLandmark[][] };

/** The slice of the pose landmarker that we use (tests pass a fake). */
export interface LandmarkerLike {
  setOptions(o: { runningMode?: 'IMAGE' | 'VIDEO'; numPoses?: number }): Promise<void> | void;
  detectForVideo(image: ImageData, timestampMs: number): PoseResult | Promise<PoseResult>; // a promise when it runs in a worker
  close(): void;
}

export interface CreateArgs {
  model: Uint8Array;
  delegate: 'GPU' | 'CPU';
  numPoses: number;
}

export interface BodyPoseRuntimeOptions {
  /** The model file's bytes. Default: fetch `models/<file>` next to the page. */
  loadModel?: () => Promise<Uint8Array>;
  /** Make a landmarker. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  create?: (a: CreateArgs) => Promise<LandmarkerLike>;
  /** Release the landmarker after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface BodyPoseRuntime extends BodyPoseService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${BODY_POSE_MODEL.file}`, base()).href);
  if (!res.ok) throw new Error(`The body finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The landmarker on the page's own thread (where there is no worker, or the worker could not start). */
async function createOnPage(a: CreateArgs): Promise<LandmarkerLike> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', base()).href); // the package adds the slash
  return (await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: a.model, delegate: a.delegate },
    runningMode: 'VIDEO',
    numPoses: a.numPoses,
  })) as unknown as LandmarkerLike;
}

/**
 * Default: in a Web Worker, so finding people never holds up the page. When the worker cannot start (or, for the graphics card, cannot get WebGL
 * there) the same landmarker runs on the page's own thread, as before.
 */
async function defaultCreate(a: CreateArgs): Promise<LandmarkerLike> {
  try {
    return (await createWorkerLandmarker({ task: 'pose', model: a.model, delegate: a.delegate, count: a.numPoses, wasmBase: new URL('mediapipe', base()).href })) as unknown as LandmarkerLike;
  } catch {
    return createOnPage(a);
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

export function createBodyPoseRuntime(opts: BodyPoseRuntimeOptions = {}): BodyPoseRuntime {
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const create = opts.create ?? defaultCreate;
  const idleMs = opts.idleMs ?? 30000;
  type Live = { lm: LandmarkerLike; provider: string; numPoses: number; model: Uint8Array };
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
      if ((await sha256Hex(model)) !== BODY_POSE_MODEL.sha256) throw new Error('The body finder model file is not the expected one.');
      try {
        return { lm: await create({ model, delegate: 'GPU', numPoses: 1 }), provider: 'gpu', numPoses: 1, model };
      } catch {
        return { lm: await create({ model, delegate: 'CPU', numPoses: 1 }), provider: 'cpu', numPoses: 1, model };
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

  const engine: BodyPoseEngine = {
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
          await live.lm.setOptions({ runningMode: 'IMAGE', numPoses: o.max });
          await live.lm.setOptions({ runningMode: 'VIDEO' });
          stamp += 33;
        } else stamp += o.liveInput && timeMs <= lastTime ? 33 : Math.max(1, Math.round(timeMs - lastTime)); // always rising, as video mode requires
        if (live.numPoses !== o.max) {
          await live.lm.setOptions({ numPoses: o.max });
          live.numPoses = o.max;
        }
        lastKey = key;
        lastTime = timeMs;
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
        let res: PoseResult;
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
          const lm = await create({ model: live.model, delegate: 'CPU', numPoses: o.max });
          live = { lm, provider: 'cpu', numPoses: o.max, model: live.model };
          provider = 'cpu';
          loading = Promise.resolve(live);
          stamp += 33;
          res = await lm.detectForVideo(frame, stamp);
        }
        touch();
        const people = res.landmarks.map((lm, i) => convertPerson(lm, res.worldLandmarks[i] ?? []));
        return people.filter((p) => p.score >= o.minConfidence).slice(0, o.max);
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

let runtime: BodyPoseRuntime | null = null;

/** App start: make the body finder available to Body Pose. Creating it loads nothing. */
export function installBodyPose(): BodyPoseRuntime {
  runtime ??= createBodyPoseRuntime();
  setBodyPoseService(runtime);
  return runtime;
}
