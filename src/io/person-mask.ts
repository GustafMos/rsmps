/**
 * Person finder runtime for the Person Mask node: Google's selfie segmenter through `@mediapipe/tasks-vision`, used through
 * `PersonMaskService` (src/engine/lib/person-mask-bridge.ts). Same shape as src/io/body-pose.ts.
 *
 *  - The model file SHIPS with the app (public/models/); it is fetched on first use and its SHA-256 is checked. The package's WebAssembly
 *    ships as `mediapipe/`. Nothing loads until a node asks, and nothing is downloaded from the internet.
 *  - Runs in video mode with rising timestamps (a documented exception to the engine's rule 9, like Body Pose).
 *  - Tries the graphics card first, then the processor. Released after 30 s without a job.
 */
import { PERSON_MASK_MODEL, setPersonMaskService, type PersonMaskEngine, type PersonMaskService } from '../engine/lib/person-mask-bridge';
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
  loadModel?: () => Promise<Uint8Array>;
  /** Make a segmenter. Default: the real package, WebAssembly from `mediapipe/` next to the page. */
  create?: (a: CreateArgs) => Promise<SegmenterLike>;
  /** Release the segmenter after this many ms without a job (0 = never). Default 30 s. */
  idleMs?: number;
}

export interface PersonMaskRuntime extends PersonMaskService {
  dispose(): Promise<void>;
}

const base = () => (typeof document !== 'undefined' ? document.baseURI : self.location.href);

async function defaultLoadModel(): Promise<Uint8Array> {
  const res = await fetch(new URL(`models/${PERSON_MASK_MODEL.file}`, base()).href);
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

export function createPersonMaskRuntime(opts: PersonMaskRuntimeOptions = {}): PersonMaskRuntime {
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const create = opts.create ?? defaultCreate;
  const idleMs = opts.idleMs ?? 30000;
  type Live = { seg: SegmenterLike; provider: string; model: Uint8Array };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;
  let stamp = 0;
  let provider = 'none';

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
      const model = await loadModel();
      if ((await sha256Hex(model)) !== PERSON_MASK_MODEL.sha256) throw new Error('The person finder model file is not the expected one.');
      try {
        return { seg: await create({ model, delegate: 'GPU' }), provider: 'gpu', model };
      } catch {
        return { seg: await create({ model, delegate: 'CPU' }), provider: 'cpu', model };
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

  /** Copy the person mask out (the segmenter owns its masks) and free them. One mask = person; two = background, person. */
  const take = (res: { confidenceMasks?: MaskLike[]; close?(): void }) => {
    try {
      const ms = res.confidenceMasks ?? [];
      const m = ms[ms.length - 1];
      if (!m) throw new Error('The person finder gave no mask.');
      return { data: new Float32Array(m.getAsFloat32Array()), width: m.width, height: m.height };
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
        const data = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
        const frame = typeof ImageData !== 'undefined' ? new ImageData(data, width, height) : ({ data, width, height } as ImageData);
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
    dispose: release,
  };
}

let runtime: PersonMaskRuntime | null = null;

/** App start: make the person finder available to Person Mask. Creating it loads nothing. */
export function installPersonMask(): PersonMaskRuntime {
  runtime ??= createPersonMaskRuntime();
  setPersonMaskService(runtime);
  return runtime;
}
