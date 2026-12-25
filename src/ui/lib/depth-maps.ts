/**
 * The run behind "Make depth maps": the AI depth model once per picture that has no map yet, each saved to the project as a grey PNG
 * (white = near, what Depth Flight and Depth from Image use), then ONE graph edit that puts them in the depth switcher and wires it
 * (engine/lib/depth-maps-setup.ts). Everything outside is passed in, so tests need no model and no browser.
 */
import type { Registry } from '../../engine/define';
import type { DepthAiService, DepthEngine } from '../../engine/lib/depth-ai-bridge';
import { normaliseDepth, resizeChannels, robustRange } from '../../engine/lib/depth-ai-math';
import { depthMapsSetup, depthMapsState } from '../../engine/lib/depth-maps-setup';
import type { AssetInfo, GraphDoc } from '../../engine/types';

/** Long side of a saved map. */
export const DEPTH_MAP_SIDE = 1024;
/** Long side given to the model (AI Depth's usual Model size). */
const MODEL_SIDE = 518;

export interface Pixels { rgba: Uint8ClampedArray; width: number; height: number }

export interface DepthMapDeps {
  registry: Registry;
  /** The graph level the switcher is on, as it is NOW; null when it is gone. */
  level(): GraphDoc | null;
  info(assetId: string): AssetInfo | null;
  service(): DepthAiService | null;
  /** A picture (a video: its first frame), long side at most DEPTH_MAP_SIDE. */
  picture(assetId: string): Promise<Pixels>;
  png(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array>;
  add(file: File): Promise<string>;
  /** One undo step on that level. */
  apply(fn: (g: GraphDoc) => GraphDoc): void;
  /** Maps made earlier in this session (source picture -> map), so a cancelled run is not done twice. */
  made: Map<string, string>;
}

export type DepthMapsResult = { kind: 'done'; made: number } | { kind: 'cancelled' | 'gone' | 'no-model' | 'no-runtime' };

export const depthMapName = (name: string): string => `${name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'picture'} depth.png`;

/** One picture's map: the model's output (larger = nearer) stretched to black..white and brought to the picture's size. */
async function mapOf(engine: DepthEngine, pic: Pixels, signal: AbortSignal): Promise<Pixels> {
  const out = await engine.infer(pic.rgba, pic.width, pic.height, MODEL_SIDE, signal);
  const scale = Math.min(1, DEPTH_MAP_SIDE / Math.max(pic.width, pic.height));
  const width = Math.max(1, Math.round(pic.width * scale));
  const height = Math.max(1, Math.round(pic.height * scale));
  const near = resizeChannels(normaliseDepth(out.data, robustRange(out.data)), out.width, out.height, width, height, 1);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = Math.round(near[i] * 255);
    rgba[i * 4 + 3] = 255;
  }
  return { rgba, width, height };
}

/** Throws a plain sentence naming the picture that failed. Cancel leaves the graph as it was. */
export async function runDepthMaps(deps: DepthMapDeps, switcherId: string, signal: AbortSignal, progress: (n: number, of: number, name: string) => void): Promise<DepthMapsResult> {
  const { registry, made } = deps;
  const exists = (id: string) => !!deps.info(id);
  const ready = (id: string) => made.has(id) && exists(made.get(id)!);
  let engine: DepthEngine | null = null;
  let count = 0;
  // the graph is read again each time: pictures added meanwhile get their map too
  for (;;) {
    if (signal.aborted) return { kind: 'cancelled' };
    const g = deps.level();
    const state = g && depthMapsState(g, registry, switcherId, exists);
    if (!state) return { kind: 'gone' };
    const todo = state.missing.filter((s) => !ready(s));
    if (!todo.length) break;
    const source = todo[0];
    const name = deps.info(source)?.name ?? 'a missing file';
    try {
      if (!engine) {
        const service = deps.service();
        if (!service) return { kind: 'no-runtime' };
        if (!(await service.modelReady())) return { kind: 'no-model' };
        progress(count + 1, count + todo.length, name);
        engine = await service.open(signal);
      }
      progress(count + 1, count + todo.length, name);
      if (!deps.info(source)) throw new Error('The file is missing.');
      const pic = await deps.picture(source);
      if (signal.aborted) return { kind: 'cancelled' };
      const map = await mapOf(engine, pic, signal);
      if (signal.aborted) return { kind: 'cancelled' };
      const png = await deps.png(map.rgba, map.width, map.height);
      if (signal.aborted) return { kind: 'cancelled' };
      made.set(source, await deps.add(new File([png as BlobPart], depthMapName(name), { type: 'image/png' })));
      count++;
    } catch (err) {
      if (signal.aborted) return { kind: 'cancelled' };
      throw new Error(`Could not make a depth map for "${name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (signal.aborted) return { kind: 'cancelled' };
  deps.apply((g) => {
    const state = depthMapsState(g, registry, switcherId, exists);
    if (!state) return g;
    const maps = new Map(state.have);
    for (const s of state.missing) if (ready(s)) maps.set(s, made.get(s)!);
    return depthMapsSetup(g, registry, switcherId, maps);
  });
  return { kind: 'done', made: count };
}
