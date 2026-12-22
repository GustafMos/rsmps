/**
 * Person finder runtime for the Person Mask node: Google's selfie segmenters (Fast and Better) through `@mediapipe/tasks-vision`, used through
 * `PersonMaskService` (src/engine/lib/person-mask-bridge.ts). Same shape as src/io/body-pose.ts.
 *
 *  - The model files SHIP with the app (public/models/); one is fetched on first use of its quality and its SHA-256 is checked. The package's
 *    WebAssembly ships as `mediapipe/`. Nothing loads until a node asks, and nothing is downloaded from the internet.
 *  - Each quality has a segmenter of its own, so Fast and Better nodes live side by side.
 *  - Runs in video mode with rising timestamps (a documented exception to the engine's rule 9, like Body Pose).
 *  - Tries the graphics card first, then the processor. Released after 30 s without a job.
 */
import { PERSON_MASK_MODELS, setPersonMaskService, type PersonMaskEngine, type PersonMaskQuality, type PersonMaskService, type PersonMaskStatus } from '../engine/lib/person-mask-bridge';
import { sha256Hex } from './face-detect';

/** One mask as the segmenter hands it out. */
export interface MaskLike {
  width: number;
  height: number;
  getAsFloat32Array(): Float32Array;
  close?(): void;
}

/** The slice of the image segmenter that we use (tests pass a fake). */
export interface SegmenterLike {
  segmentForVideo(image: ImageData, timestampMs: number): { confidenceMasks?: MaskLike[]; close?(): void };
  close(): void;
}

export interface CreateArgs {
  model: Uint8Array;
  delegate: 'GPU' | 'CPU';
}

export interface PersonMaskRuntimeOptions {
  /** The model file's bytes. Default: fetch `models/<file>` next to the page. */
  loadModel?: (file: string) => Promise<Uint8Array>;
  /** Make a segmenter. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  create?: (a: CreateArgs) => Promise<SegmenterLike>;
  /** Release the segmenter after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface PersonMaskRuntime extends PersonMaskService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(file: string): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${file}`, base()).href);
  if (!res.ok) throw new Error(`The person finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

async function defaultCreate(a: CreateArgs): Promise<SegmenterLike> {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(new URL('mediapipe', base()).href); // the package adds the slash
  return (await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: a.model, delegate: a.delegate },
    runningMode: 'VIDEO',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  })) as unknown as SegmenterLike;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);

/** A failed load is remembered this long before the next node asking tries again. */
const RETRY_MS = 15_000;

export function createPersonMaskRuntime(opts: PersonMaskRuntimeOptions = {}): PersonMaskRuntime {
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const create = opts.create ?? defaultCreate;
  const idleMs = opts.idleMs ?? 30000;
  // The package loads its WebAssembly through one global, so two segmenters are never built at the same time.
  let building: Promise<unknown> = Promise.resolve();
  const build = (a: CreateArgs) => {
    const made = building.then(() => create(a));
    building = made.catch(() => undefined);
    return made;
  };
  const slots = { fast: createSlot('fast', loadModel, build, idleMs), better: createSlot('better', loadModel, build, idleMs) };
  return {
    open: (quality = 'fast') => slots[quality].open(),
    status: (quality) => slots[quality].status(),
    async dispose() {
      await Promise.all([slots.fast.release(), slots.better.release()]);
    },
  };
}

/** One model's segmenter: loaded on first use, its jobs one after the other, released when idle. */
function createSlot(quality: PersonMaskQuality, loadModel: (file: string) => Promise<Uint8Array>, create: (a: CreateArgs) => Promise<SegmenterLike>, idleMs: number) {
  const info = PERSON_MASK_MODELS[quality];
  type Live = { seg: SegmenterLike; provider: string; model: Uint8Array };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;
  let stamp = 0;
  let provider = 'none';
  let loaded = false;
  let failed: { error: string; at: number } | null = null;

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const l = loading;
    loading = null;
    try {
      (await l)?.seg.close();
    } catch {
      /* already gone */
    }
  };
  const ensure = () => {
    loading ??= (async () => {
      failed = null;
      const model = await loadModel(info.file);
      if ((await sha256Hex(model)) !== info.sha256) throw new Error('The person finder model file is not the expected one.');
      let live: Live;
      try {
        live = { seg: await create({ model, delegate: 'GPU' }), provider: 'gpu', model };
      } catch {
        live = { seg: await create({ model, delegate: 'CPU' }), provider: 'cpu', model };
      }
      // The big model's first run prepares the graphics card for a while: done here, on a blank picture, not on a frame that is playing.
      if (quality === 'better') {
        try {
          take(live.seg.segmentForVideo(frameOf(new Uint8ClampedArray(info.long * info.long * 4), info.long, info.long), (stamp += 33)));
        } catch {
          /* the first real picture reports it (and falls back to the processor) */
        }
      }
      loaded = true;
      return live;
    })().catch((e) => {
      loading = null;
      loaded = false;
      failed = { error: errText(e), at: Date.now() };
      throw new Error(errText(e));
    });
    return loading;
  };
  const touch = () => {
    if (idle) clearTimeout(idle);
    // Released through the job chain, so a job that started just before the timer fired finishes first.
    if (idleMs > 0) idle = setTimeout(() => { chain = chain.then(release, release); }, idleMs);
  };

  const frameOf = (data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): ImageData =>
    typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);

  /** Copy the person mask out (the segmenter owns its masks) and free them. */
  const take = (res: { confidenceMasks?: MaskLike[]; close?(): void }) => {
    try {
      const ms = res.confidenceMasks ?? [];
      // Fast: one mask = person, two = background, person. Better: six, the first is the background.
      const m = info.person === 'last-mask' ? ms[ms.length - 1] : ms.length === info.classes ? ms[0] : undefined;
      if (!m) throw new Error('The person finder gave no mask.');
      const data = new Float32Array(m.getAsFloat32Array());
      if (info.person === 'not-background') for (let i = 0; i < data.length; i++) data[i] = 1 - data[i];
      return { data, width: m.width, height: m.height };
    } finally {
      for (const m of res.confidenceMasks ?? []) m.close?.();
      res.close?.();
    }
  };

  const engine: PersonMaskEngine = {
    get provider() {
      return provider;
    },
    segment(rgba, width, height) {
      const job = chain.then(async () => {
        let live = await ensure();
        provider = live.provider;
        stamp += 33; // rising timestamps whatever the picture's own time does
        const frame = frameOf(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4), width, height);
        let out;
        try {
          out = take(live.seg.segmentForVideo(frame, stamp));
        } catch (e) {
          if (live.provider !== 'gpu') throw e;
          // The graphics card path failed while running: carry on with the processor.
          try {
            live.seg.close();
          } catch {
            /* ignore */
          }
          const seg = await create({ model: live.model, delegate: 'CPU' });
          live = { seg, provider: 'cpu', model: live.model };
          provider = 'cpu';
          loading = Promise.resolve(live);
          stamp += 33;
          out = take(seg.segmentForVideo(frame, stamp));
        }
        touch();
        return out;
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
    status(): PersonMaskStatus {
      if (loaded) return { state: 'ready' };
      if (failed && Date.now() - failed.at < RETRY_MS) return { state: 'failed', error: failed.error };
      return { state: loading ? 'loading' : 'new' };
    },
    release,
  };
}

let runtime: PersonMaskRuntime | null = null;

/** App start: make the person finder available to Person Mask. Creating it loads nothing. */
export function installPersonMask(): PersonMaskRuntime {
  runtime ??= createPersonMaskRuntime();
  setPersonMaskService(runtime);
  return runtime;
}
