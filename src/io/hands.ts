/**
 * Hand finder runtime for the Hand Tracking node: Google's hand landmarker through `@mediapipe/tasks-vision`, used through `HandService`
 * (src/engine/lib/hands-bridge.ts). Same shape as src/io/body-pose.ts: the model ships with the app and its SHA-256 is checked, nothing
 * loads until a node asks, it runs in a worker, and tries the graphics card first, then the processor.
 */
import { HAND_MODEL, setHandService, type HandEngine, type HandService } from '../engine/lib/hands-bridge';
import { convertHand } from '../engine/lib/hands';
import { sha256Hex } from './face-detect';
import { createWorkerLandmarker } from './mediapipe-proxy';

type HandResult = { landmarks: { x: number; y: number }[][] };

/** The slice of the hand landmarker that we use (tests pass a fake). */
export interface LandmarkerLike {
  setOptions(o: { runningMode?: 'IMAGE' | 'VIDEO'; numHands?: number }): Promise<void> | void;
  detectForVideo(image: ImageData, timestampMs: number): HandResult | Promise<HandResult>; // a promise when it runs in a worker
  close(): void;
}

export interface CreateArgs {
  model: Uint8Array;
  delegate: 'GPU' | 'CPU';
  numHands: number;
}

export interface HandRuntimeOptions {
  /** The model file's bytes. Default: fetch `models/<file>` next to the page. */
  loadModel?: () => Promise<Uint8Array>;
  /** Make a landmarker. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  create?: (a: CreateArgs) => Promise<LandmarkerLike>;
  /** Release the landmarker after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface HandRuntime extends HandService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${HAND_MODEL.file}`, base()).href);
  if (!res.ok) throw new Error(`The hand finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The landmarker on the page's own thread (where there is no worker, or the worker could not start). */
async function createOnPage(a: CreateArgs): Promise<LandmarkerLike> {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', base()).href); // the package adds the slash
  return (await HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: a.model, delegate: a.delegate },
    runningMode: 'VIDEO',
    numHands: a.numHands,
  })) as unknown as LandmarkerLike;
}

/**
 * Default: in a Web Worker, so finding hands never holds up the page. When the worker cannot start (or, for the graphics card, cannot get WebGL
 * there) the same landmarker runs on the page's own thread, as before.
 */
async function defaultCreate(a: CreateArgs): Promise<LandmarkerLike> {
  try {
    return (await createWorkerLandmarker({ task: 'hand', model: a.model, delegate: a.delegate, count: a.numHands, wasmBase: new URL('mediapipe', base()).href })) as unknown as LandmarkerLike;
  } catch {
    return createOnPage(a);
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

export function createHandRuntime(opts: HandRuntimeOptions = {}): HandRuntime {
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const create = opts.create ?? defaultCreate;
  const idleMs = opts.idleMs ?? 30000;
  type Live = { lm: LandmarkerLike; provider: string; numHands: number; model: Uint8Array };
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
      if ((await sha256Hex(model)) !== HAND_MODEL.sha256) throw new Error('The hand finder model file is not the expected one.');
      try {
        return { lm: await create({ model, delegate: 'GPU', numHands: 1 }), provider: 'gpu', numHands: 1, model };
      } catch {
        return { lm: await create({ model, delegate: 'CPU', numHands: 1 }), provider: 'cpu', numHands: 1, model };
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

  const engine: HandEngine = {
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
          // Switching the mode forgets the hands being followed, so a new video or a rewind starts from a fresh look.
          await live.lm.setOptions({ runningMode: 'IMAGE', numHands: o.max });
          await live.lm.setOptions({ runningMode: 'VIDEO' });
          stamp += 33;
        } else stamp += o.liveInput && timeMs <= lastTime ? 33 : Math.max(1, Math.round(timeMs - lastTime)); // always rising, as video mode requires
        if (live.numHands !== o.max) {
          await live.lm.setOptions({ numHands: o.max });
          live.numHands = o.max;
        }
        lastKey = key;
        lastTime = timeMs;
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
        let res: HandResult;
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
          const lm = await create({ model: live.model, delegate: 'CPU', numHands: o.max });
          live = { lm, provider: 'cpu', numHands: o.max, model: live.model };
          provider = 'cpu';
          loading = Promise.resolve(live);
          stamp += 33;
          res = await lm.detectForVideo(frame, stamp);
        }
        touch();
        return res.landmarks.slice(0, o.max).map(convertHand);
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

let runtime: HandRuntime | null = null;

/** App start: make the hand finder available to Hand Tracking. Creating it loads nothing. */
export function installHands(): HandRuntime {
  runtime ??= createHandRuntime();
  setHandService(runtime);
  return runtime;
}
