/** Runtime converters for the Points ways listed in lib/points-rules.ts, keyed by way id. Used by convert-run.ts. */
import type { ConvertRunner } from '../conversions';
import type { AnimalValue, BodyValue, FaceValue, ImageValue, PaletteValue, RegionsValue, MaskValue, ModelValue, NodeGpu, PathValue, PointsValue, TerrainValue } from '../types';
import { pointsOnCpu } from './points-gpu';
import { heightsFromPoints, pixelsFromPoints, pointsToMask, pointsToPicture, terrainFromHeights, type Canvas, type Pixels } from './points-rebuild';
import { pointsFromAnimal, pointsFromBody, pointsFromFace, pointsFromPalette, pointsFromRegions, pointsToAnimal, pointsToBody, pointsToFace, pointsToPalette, pointsToRegions } from './points-data';
import { pointsFromModel, pointsFromPath, pointsFromMask, pointsFromPicture, pointsFromTerrain, pointsToModel, pointsToPath } from './points';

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
const maskPoints = cached((v: MaskValue, env) => pointsFromMask(env.gpu, v));
/** The pixels a picture-or-mask point cloud rebuilds are worked out once per value; only the upload to the card is done per frame. */
const rebuilt = cached(async (v: PointsValue, env): Promise<Pixels | null> => pixelsFromPoints(await pointsOnCpu(env.gpu as never, v)));
const FALLBACK: Canvas = { width: 1024, height: 1024, unit: 1 };
const gpuOf = (env: Parameters<ConvertRunner>[1]) => env.gpu.facade() as NodeGpu;
const toModel = cached(async (v: PointsValue, env) => pointsToModel(await pointsOnCpu(env.gpu as never, v)));
const toPath = cached(async (v: PointsValue, env) => pointsToPath(await pointsOnCpu(env.gpu as never, v)));

/** Points to a picture (not cached: it holds a texture, made fresh in the caller's scope). */
async function toPicture(v: PointsValue, env: Parameters<ConvertRunner>[1]) {
  const pts = await pointsOnCpu(env.gpu as never, v);
  return pointsToPicture(gpuOf(env), pts, env.canvas ?? FALLBACK, await rebuilt(pts, env));
}
async function toMask(v: PointsValue, env: Parameters<ConvertRunner>[1]) {
  const pts = await pointsOnCpu(env.gpu as never, v);
  return pointsToMask(gpuOf(env), pts, env.canvas ?? FALLBACK, await rebuilt(pts, env));
}
async function toLand(v: PointsValue, env: Parameters<ConvertRunner>[1]) {
  const pts = await pointsOnCpu(env.gpu as never, v);
  return terrainFromHeights(gpuOf(env), await heights(pts, env));
}
const heights = cached(async (v: PointsValue) => heightsFromPoints(v));

/** Data wires: made once per value (the points keep their identity between frames); the way back reads the moved points. */
const palettePts = cached((v: PaletteValue) => pointsFromPalette(v));
const regionsPts = cached((v: RegionsValue) => pointsFromRegions(v));
const bodyPts = cached((v: BodyValue) => pointsFromBody(v));
const facePts = cached((v: FaceValue) => pointsFromFace(v));
const animalPts = cached((v: AnimalValue) => pointsFromAnimal(v));
const toPalette = cached(async (v: PointsValue, env) => pointsToPalette(await pointsOnCpu(env.gpu as never, v)));
const toRegions = cached(async (v: PointsValue, env) => pointsToRegions(await pointsOnCpu(env.gpu as never, v)));
const toBody = cached(async (v: PointsValue, env) => pointsToBody(await pointsOnCpu(env.gpu as never, v)));
const toFace = cached(async (v: PointsValue, env) => pointsToFace(await pointsOnCpu(env.gpu as never, v)));
const toAnimal = cached(async (v: PointsValue, env) => pointsToAnimal(await pointsOnCpu(env.gpu as never, v)));

export const POINTS_RUNNERS: Record<string, ConvertRunner> = {
  'palette-to-points': (v, env) => palettePts(v as PaletteValue, env),
  'regions-to-points': (v, env) => regionsPts(v as RegionsValue, env),
  'body-to-points': (v, env) => bodyPts(v as BodyValue, env),
  'face-to-points': (v, env) => facePts(v as FaceValue, env),
  'animal-to-points': (v, env) => animalPts(v as AnimalValue, env),
  'points-to-palette': (v, env) => toPalette(v as PointsValue, env),
  'points-to-regions': (v, env) => toRegions(v as PointsValue, env),
  'points-to-body': (v, env) => toBody(v as PointsValue, env),
  'points-to-face': (v, env) => toFace(v as PointsValue, env),
  'points-to-animal': (v, env) => toAnimal(v as PointsValue, env),
  'model-to-points': (v, env) => model(v as ModelValue, env),
  'path-to-points': (v, env) => path(v as PathValue, env),
  'terrain-to-points': (v, env) => terrain(v as TerrainValue, env),
  'image-to-points': (v, env) => picture(v as ImageValue, env),
  'mask-to-points': (v, env) => maskPoints(v as MaskValue, env),
  'points-to-picture': (v, env) => toPicture(v as PointsValue, env),
  'points-to-mask': (v, env) => toMask(v as PointsValue, env),
  'points-to-landscape': (v, env) => toLand(v as PointsValue, env),
  'points-to-model': (v, env) => toModel(v as PointsValue, env),
  'points-to-path': (v, env) => toPath(v as PointsValue, env),
};
