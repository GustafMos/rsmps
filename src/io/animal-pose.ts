/**
 * Animal finder runtime for the Animal Pose node, used through `AnimalPoseService` (src/engine/lib/animal-pose-bridge.ts).
 *
 * All the model work (the finder, the crop, the skeleton model on the graphics card or the processor, the decoding) is
 * animal-pose-core.ts. By default it runs in a Web Worker (animal-pose.worker.ts, through animal-pose-proxy.ts) so the page never waits
 * for it; when no worker can start, or the worker cannot load the models, it runs on the page instead. Tests inject fakes
 * (`loadOrt`, `loadModel`, `createDetector`, `hasWebGpu`) and then it always runs on the page.
 * Both model files SHIP with the app (public/models/, so also inside the desktop and phone apps); nothing is downloaded from the internet.
 */
import { setAnimalPoseService, type AnimalPoseEngine, type AnimalPoseService } from '../engine/lib/animal-pose-bridge';
import { createAnimalPoseCore, type AnimalPoseCore, type AnimalPoseCoreOptions } from './animal-pose-core';
import { createWorkerAnimalPose } from './animal-pose-proxy';
import { WorkerUnavailable, type WorkerLike } from './mediapipe-proxy';

export { skeletonFor, type DetectorLike } from './animal-pose-core';

export interface AnimalPoseRuntimeOptions extends AnimalPoseCoreOptions {
  /** Where the work runs. Default: in a worker when one can start, else on the page. Injecting any loader above means 'page'. */
  where?: 'worker' | 'page';
  /** Make the worker (tests pass a fake). */
  spawn?: () => WorkerLike;
}

export interface AnimalPoseRuntime extends AnimalPoseService {
  dispose(): Promise<void>;
}

export function createAnimalPoseRuntime(opts: AnimalPoseRuntimeOptions = {}): AnimalPoseRuntime {
  const injected = !!(opts.loadOrt || opts.loadModel || opts.createDetector || opts.hasWebGpu);
  const where = opts.where ?? (injected ? 'page' : 'worker');
  let core: Promise<AnimalPoseCore> | null = null;
  let opened: Promise<AnimalPoseEngine> | null = null;

  const onPage = () => createAnimalPoseCore(opts);
  let current: AnimalPoseCore | null = null;
  let wp: AnimalPoseCore | null = null;
  /** The worker died after it was ready: forget the engine so the next open() builds a new worker (or the page fallback). */
  const reset = (isCurrent: () => boolean) => {
    if (!isCurrent()) return;
    const c = core;
    core = null;
    opened = null;
    current = null;
    void c?.then((x) => x.dispose()).catch(() => undefined);
  };
  const make = async (): Promise<AnimalPoseCore> => {
    if (where === 'page') return onPage();
    const pageBase = opts.pageBase ?? (typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' ? self.location.href : 'http://localhost/');
    try {
      const w = await createWorkerAnimalPose({ pageBase, idleMs: opts.idleMs, onDead: () => reset(() => current === wp) }, opts.spawn);
      wp = w;
      try {
        await w.open();
        return w;
      } catch (e) {
        // The worker started but could not load the models (an older browser, a blocked file): try on the page before giving up.
        await w.dispose();
        const p = onPage();
        try {
          await p.open();
        } catch {
          throw e;
        }
        return p;
      }
    } catch (e) {
      if (!(e instanceof WorkerUnavailable)) throw e;
      return onPage();
    }
  };

  const engineFor = (c: AnimalPoseCore): AnimalPoseEngine => ({
    get provider() {
      return c.provider;
    },
    detect: (rgba, width, height, timeMs, key, o) => c.detect(rgba, width, height, timeMs, key, o),
  });

  return {
    open() {
      opened ??= (async () => {
        core ??= make();
        const c = await core;
        current = c;
        await c.open();
        return engineFor(c);
      })().catch((e) => {
        opened = null;
        core = null;
        throw e;
      });
      return opened;
    },
    async dispose() {
      const c = core;
      core = null;
      opened = null;
      await (await c?.catch(() => null))?.dispose();
    },
  };
}

let runtime: AnimalPoseRuntime | null = null;

/** App start: make the animal finder available to Animal Pose. Creating it loads nothing. */
export function installAnimalPose(): AnimalPoseRuntime {
  runtime ??= createAnimalPoseRuntime();
  setAnimalPoseService(runtime);
  return runtime;
}
