/** "Make depth maps": the one run at a time, its progress for the dialog and the Inspector, and Cancel. */
import { getDepthAiService } from '../../engine/lib/depth-ai-bridge';
import { groupAtPath, levelGraph } from '../../engine/group';
import { encodePngOffThread } from '../../io/encoders/worker-session';
import type { AppCtx as App } from './context';
import { createStore } from './createStore';
import { DEPTH_MAP_SIDE, runDepthMaps, type DepthMapDeps } from '../lib/depth-maps';
import { frameGraph } from '../graph/gestures';

export type DepthMapsJob =
  | { state: 'running'; node: string; n: number; of: number; name: string }
  | { state: 'no-model' | 'no-runtime'; node: string }
  | { state: 'error'; node: string; text: string };

export const depthMapsStore = createStore<{ job: DepthMapsJob | null }>({ job: null });

let abort: AbortController | null = null;
/** Maps made in this session, per media library. */
const made = new WeakMap<object, Map<string, string>>();

function depsFor(app: App): DepthMapDeps {
  const { ed } = app;
  const { io } = ed;
  const path = [...ed.state.path];
  const doc = ed.state.docRev;
  let cache = made.get(io.library);
  if (!cache) made.set(io.library, (cache = new Map()));
  return {
    registry: ed.registry,
    made: cache,
    level: () => (ed.state.docRev !== doc || (path.length && !groupAtPath(ed.state.graph, path)) ? null : levelGraph(ed.state.graph, path)),
    info: (id) => io.library.assetInfo(id) ?? null,
    service: getDepthAiService,
    async picture(id) {
      const frame = await io.library.assetFrame(id, 0, DEPTH_MAP_SIDE);
      if (!frame) throw new Error('It could not be read.');
      const { texture, width, height } = frame;
      return { rgba: await io.engine.gpu.read({ texture, width, height }, true), width, height };
    },
    png: encodePngOffThread,
    async add(file) {
      const [asset] = await io.library.add([file]);
      return asset.id;
    },
    apply: (fn) => ed.editAtPath(path, fn),
  };
}

const close = (app: App) => {
  if (app.ed.state.dialog === 'depthMaps') app.ed.openDialog(null);
};

/** Stop the run (finished maps stay in the project, the graph is not touched) and forget what it said. */
export function cancelDepthMaps(app: App): void {
  abort?.abort();
  abort = null;
  depthMapsStore.set({ job: null });
  close(app);
}

export async function startDepthMaps(app: App, nodeId: string): Promise<void> {
  abort?.abort();
  const run = (abort = new AbortController());
  const deps = depsFor(app);
  const set = (job: DepthMapsJob | null) => {
    if (abort === run) depthMapsStore.set({ job });
  };
  set({ state: 'running', node: nodeId, n: 0, of: 0, name: '' });
  app.ed.openDialog('depthMaps');
  try {
    const result = await runDepthMaps(deps, nodeId, run.signal, (n, of, name) => set({ state: 'running', node: nodeId, n, of, name }));
    if (abort !== run) return;
    if (result.kind === 'no-model' || result.kind === 'no-runtime') return set({ state: result.kind, node: nodeId });
    set(null);
    close(app);
    if (result.kind === 'done') {
      app.ed.toast(result.made ? `${result.made === 1 ? '1 depth map' : `${result.made} depth maps`} made and wired in.` : 'Depth maps updated.', 'ok');
      frameGraph(app);
    }
  } catch (err) {
    set({ state: 'error', node: nodeId, text: err instanceof Error ? err.message : String(err) });
  }
}
