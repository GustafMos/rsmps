/**
 * Find Objects runtime, used through `FindObjectsService` (src/engine/lib/find-objects-bridge.ts).
 *
 * The model work is find-objects-core.ts. By default it runs in a Web Worker (find-objects.worker.ts, through find-objects-proxy.ts) so the
 * page never waits for it; when no worker can start it runs on the page. Tests inject fakes.
 *
 * Boxes: the small finder that ships with the app, nothing to download. Shapes: only after the user pressed "Get shapes model" (the model store,
 * src/io/models.ts, does the one download); this file only reads the stored, checked file and hands it to the worker. Creating the runtime fetches nothing.
 */
import {
  FIND_OBJECTS_MODEL,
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
import { modelStore, type ModelStore } from './models';

export interface FindObjectsRuntimeOptions extends FindObjectsCoreOptions {
  where?: 'worker' | 'page';
  spawn?: () => WorkerLike;
  store?: ModelStore;
}

export interface FindObjectsRuntime extends FindObjectsService {
  dispose(): Promise<void>;
}

export function createFindObjectsRuntime(opts: FindObjectsRuntimeOptions = {}): FindObjectsRuntime {
  const injected = !!(opts.loadOrt || opts.loadModel || opts.createDetector || opts.hasWebGpu);
  const where = opts.where ?? (injected ? 'page' : 'worker');
  let core: Promise<FindObjectsCore> | null = null;
  let opened: Promise<FindObjectsEngine> | null = null;
  /** Is the shapes model's file inside the finder right now? */
  let sent = false;
  let current: FindObjectsCore | null = null;
  let wp: FindObjectsCore | null = null;

  const reset = (isCurrent: () => boolean) => {
    if (!isCurrent()) return;
    const c = core;
    core = null;
    opened = null;
    current = null;
    sent = false;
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

  /** Make the finder hold the shapes model exactly when the user has it and asks for it. */
  const syncShapes = async (c: FindObjectsCore, want: boolean) => {
    const store = opts.store ?? modelStore();
    if (want && !sent && shapesModelPublished()) {
      const bytes = await store.read(FIND_OBJECTS_MODEL.id);
      if (bytes) {
        await c.setShapesModel(bytes);
        sent = true;
      }
    } else if (!want && sent) {
      await c.setShapesModel(null);
      sent = false;
    }
  };

  const engineFor = (c: FindObjectsCore): FindObjectsEngine => ({
    get provider() {
      return c.provider;
    },
    async detect(rgba, width, height, timeMs, key, o: FindObjectsOptions) {
      await syncShapes(c, o.shapes);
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
      sent = false;
      await (await c?.catch(() => null))?.dispose();
    },
  };
}

let runtime: FindObjectsRuntime | null = null;

/**
 * App start: make the object finder available to Find Objects. Creating it loads and fetches nothing. `onReady` is called when the shapes
 * model has just arrived (so the node draws again with outlines).
 */
export function installFindObjects(onReady?: () => void): FindObjectsRuntime {
  runtime ??= createFindObjectsRuntime();
  setFindObjectsService(runtime);
  if (shapesModelPublished()) {
    const store = modelStore();
    const id = FIND_OBJECTS_MODEL.id;
    let started = false;
    let was = false;
    store.subscribe(() => {
      if (!started) return;
      const now = store.status(id).state === 'ready';
      setShapesReadyHint(now);
      if (now && !was) onReady?.();
      was = now;
    });
    void store.refresh(id).then(
      () => {
        started = true;
        was = store.status(id).state === 'ready';
        setShapesReadyHint(was);
      },
      () => undefined,
    );
  } else setShapesReadyHint(false);
  return runtime;
}
