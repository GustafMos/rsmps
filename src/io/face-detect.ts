/**
 * Face finder runtime for the Detect Faces node: one onnxruntime-web session on the CPU (WebAssembly; YuNet is 230 KB and fast enough
 * there, and the CPU path works on every phone), used through `FaceDetectService` (src/engine/lib/face-detect-bridge.ts).
 *
 *  - The model file SHIPS with the app (public/models/, copied to `models/` next to the page, so it is also inside the desktop app); it is
 *    fetched on first use, its SHA-256 is checked, and nothing is downloaded by a button.
 *  - The ort module and its WebAssembly are the same lazily loaded copies AI Depth uses (`ort/`, vite-plugins/ort-files.ts).
 *  - ONE session, jobs serialised, released after a while idle.
 */
import { FACE_DETECT_MODEL, setFaceDetectService, type FaceDetectEngine, type FaceDetectService } from '../engine/lib/face-detect-bridge';
import { rgbaToYunetInput, yunetDetections, yunetSize } from '../engine/lib/face-detect-math';
import { defaultLoadOrt, type OrtLike } from './depth-ai';

export interface FaceDetectOptions {
  loadOrt?: () => Promise<OrtLike>;
  /** The model file's bytes. Default: fetch `models/<file>` next to the page. */
  loadModel?: () => Promise<Uint8Array>;
  /** Release the session after this many ms without a job (0 = never). Default 20 s. */
  idleMs?: number;
}

export interface FaceDetectRuntime extends FaceDetectService {
  dispose(): Promise<void>;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function defaultLoadModel(): Promise<Uint8Array> {
  const base = typeof document !== 'undefined' ? document.baseURI : self.location.href;
  const res = await fetch(new URL(`models/${FACE_DETECT_MODEL.file}`, base).href);
  if (!res.ok) throw new Error(`The face finder model could not be loaded (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

export function createFaceDetectRuntime(opts: FaceDetectOptions = {}): FaceDetectRuntime {
  const loadOrt = opts.loadOrt ?? defaultLoadOrt;
  const loadModel = opts.loadModel ?? defaultLoadModel;
  const idleMs = opts.idleMs ?? 20000;
  type Live = { session: Awaited<ReturnType<OrtLike['InferenceSession']['create']>>; ort: OrtLike };
  let loading: Promise<Live> | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | null = null;

  const release = async () => {
    if (idle) clearTimeout(idle);
    idle = null;
    const l = loading;
    loading = null;
    try {
      await (await l)?.session.release();
    } catch {
      /* already gone */
    }
  };
  const ensure = () => {
    loading ??= (async () => {
      const bytes = await loadModel();
      if ((await sha256Hex(bytes)) !== FACE_DETECT_MODEL.sha256) throw new Error('The face finder model file is not the expected one.');
      const ort = await loadOrt();
      const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { session, ort };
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

  const engine: FaceDetectEngine = {
    provider: 'wasm',
    detect(rgba, width, height, o) {
      const job = chain.then(async () => {
        const live = await ensure();
        const size = yunetSize(width, height, Math.max(width, height));
        const input = rgbaToYunetInput(rgba, width, height, size.width, size.height);
        const tensor = new live.ort.Tensor('float32', input, [1, 3, size.height, size.width]);
        const out = await live.session.run({ [live.session.inputNames[0]]: tensor });
        const grab = async (kind: string) => {
          const list: ArrayLike<number>[] = [];
          for (const s of [8, 16, 32]) list.push(await out[`${kind}_${s}`].getData());
          return list;
        };
        const res = yunetDetections({ cls: await grab('cls'), obj: await grab('obj'), bbox: await grab('bbox'), kps: await grab('kps') }, size.width, size.height, o.threshold, o.max);
        touch();
        return res;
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

let runtime: FaceDetectRuntime | null = null;

/** App start: make the face finder available to Detect Faces. Creating it loads nothing. */
export function installFaceDetect(): FaceDetectRuntime {
  runtime ??= createFaceDetectRuntime();
  setFaceDetectService(runtime);
  return runtime;
}
