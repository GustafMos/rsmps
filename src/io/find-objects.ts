/**
 * Object Detection runtime, used through `FindObjectsService` (src/engine/lib/find-objects-bridge.ts).
 *
 * The model work is find-objects-core.ts. By default it runs in a Web Worker (find-objects.worker.ts, through find-objects-proxy.ts) so the
 * page never waits for it; when no worker can start it runs on the page. Tests inject fakes.
 *
 * Boxes and shapes: both models ship with the app (public/models/) and load on first use, SHA-256 checked, inside the core. Nothing is
 * downloaded from the internet. Creating the runtime fetches nothing.
 */
import {
  setFindObjectsService,
  setShapesReadyHint,
  shapesModelPublished,
  type FindObjectsEngine,
  type FindObjectsOptions,
  type FindObjectsService,
} from '../engine/lib/find-objects-bridge';
import { createFindObjectsCore, type FindObjectsCore, type FindObjectsCoreOptions } from './find-objects-core';
import { createWorkerFindObjects } from './find-objects-proxy';
import { WorkerUnavailable, type WorkerLike } from './mediapipe-proxy';

export interface FindObjectsRuntimeOptions extends FindObjectsCoreOptions {
  where?: 'worker' | 'page';
  spawn?: () => WorkerLike;
}

export interface FindObjectsRuntime extends FindObjectsService {
  dispose(): Promise<void>;
}

export function createFindObjectsRuntime(opts: FindObjectsRuntimeOptions = {}): FindObjectsRuntime {
  const injected = !!(opts.loadOrt || opts.loadModel || opts.createDetector || opts.hasWebGpu);
  const where = opts.where ?? (injected ? 'page' : 'worker');
  let core: Promise<FindObjectsCore> | null = null;
  let opened: Promise<FindObjectsEngine> | null = null;
  let current: FindObjectsCore | null = null;
  let wp: FindObjectsCore | null = null;

  const reset = (isCurrent: () => boolean) => {
    if (!isCurrent()) return;
    const c = core;
    core = null;
    opened = null;
    current = null;
    void c?.then((x) => x.dispose()).catch(() => undefined);
  };
  const onPage = () => createFindObjectsCore(opts);
  const make = async (): Promise<FindObjectsCore> => {
    if (where === 'page') return onPage();
    const pageBase = opts.pageBase ?? (typeof document !== 'undefined' ? document.baseURI : typeof self !== 'undefined' ? self.location.href : 'http://localhost/');
    try {
      const w = await createWorkerFindObjects({ pageBase, idleMs: opts.idleMs, onDead: () => reset(() => current === wp) }, opts.spawn);
      wp = w;
      try {
        await w.open();
        return w;
      } catch (e) {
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

  const engineFor = (c: FindObjectsCore): FindObjectsEngine => ({
    get provider() {
      return c.provider;
    },
    async detect(rgba, width, height, timeMs, key, o: FindObjectsOptions) {
      return c.detect(rgba, width, height, timeMs, key, o);
    },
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

let runtime: FindObjectsRuntime | null = null;

/**
 * App start: make the object finder available to Object Detection. Creating it loads and fetches nothing.
 */
export function installFindObjects(): FindObjectsRuntime {
  runtime ??= createFindObjectsRuntime();
  setFindObjectsService(runtime);
  // The shapes model ships with the app and loads on first use; if it cannot run, the answer says so and falls back to boxes.
  setShapesReadyHint(shapesModelPublished());
  return runtime;
}
