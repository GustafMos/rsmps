/** Runtime converters for the Points ways listed in lib/points-rules.ts, keyed by way id. Used by convert-run.ts. */
import type { ConvertRunner } from '../conversions';
import type { ImageValue, ModelValue, PathValue, PointsValue, TerrainValue } from '../types';
import { pointsOnCpu } from './points-gpu';
import { pointsFromModel, pointsFromPath, pointsFromPicture, pointsFromTerrain, pointsToModel, pointsToPath } from './points';

/** Same input value, same result (so the points keep their identity between frames and Draw Points keeps its GPU copy). */
function cached<I extends object, O>(fn: (v: I, env: Parameters<ConvertRunner>[1]) => O): (v: I, env: Parameters<ConvertRunner>[1]) => O {
  const memo = new WeakMap<I, O>();
  return (v, env) => {
    let hit = memo.get(v);
    if (hit === undefined) {
      memo.set(v, (hit = fn(v, env)));
      // a failed GPU read must not be remembered for this value
      if (hit instanceof Promise) hit.catch(() => memo.delete(v));
    }
    return hit;
  };
}

const model = cached((v: ModelValue) => pointsFromModel(v));
const path = cached((v: PathValue) => pointsFromPath(v));
const picture = cached((v: ImageValue, env) => pointsFromPicture(env.gpu, v));
const terrain = cached((v: TerrainValue, env) => pointsFromTerrain(env.gpu, v));
const toModel = cached(async (v: PointsValue, env) => pointsToModel(await pointsOnCpu(env.gpu as never, v)));
const toPath = cached(async (v: PointsValue, env) => pointsToPath(await pointsOnCpu(env.gpu as never, v)));

export const POINTS_RUNNERS: Record<string, ConvertRunner> = {
  'model-to-points': (v, env) => model(v as ModelValue, env),
  'path-to-points': (v, env) => path(v as PathValue, env),
  'terrain-to-points': (v, env) => terrain(v as TerrainValue, env),
  'image-to-points': (v, env) => picture(v as ImageValue, env),
  'points-to-model': (v, env) => toModel(v as PointsValue, env),
  'points-to-path': (v, env) => toPath(v as PointsValue, env),
};
