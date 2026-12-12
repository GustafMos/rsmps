import { defineNode } from '../../define';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { copiesOnPoints, defaultCubeShape, shapesFromModel, type Aim, type CopyResult, type Shape, type Sit, type Which } from '../../lib/points-copies';
import { pointsOnCpu } from '../../lib/points-gpu';
import { onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { ModelValue, PointsValue } from '../../types';

/**
 * Copies on Points: a copy of a 3D model on every point, turned the way the point faces and sized by the point. The copies share the
 * model's meshes, so the 3D Scene draws them as one instanced draw per mesh (see lib/points-copies.ts). Nothing wired into 3D Model =
 * small cubes, so something shows the moment the node is added. Cached per Points value, wired models and settings, so a still cloud
 * does not rebuild every frame.
 */
interface Cached {
  models: readonly ModelValue[];
  key: string;
  result: CopyResult;
  shapes: number;
  model: ModelValue;
}
const cache = new WeakMap<PointsValue, Cached>();
const shapeCache = new WeakMap<ModelValue, Map<Sit, Shape[]>>();
const SIM = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

function shapesOf(m: ModelValue, sit: Sit): Shape[] {
  let bySit = shapeCache.get(m);
  if (!bySit) shapeCache.set(m, (bySit = new Map()));
  let s = bySit.get(sit);
  if (!s) bySit.set(sit, (s = shapesFromModel(m, sit)));
  return s;
}

export default defineNode({
  id: 'copies-on-points',
  title: 'Copies on Points',
  category: 'points',
  description: 'Puts a copy of a 3D model on every point: trees on a hill of points, spikes on a ball, a cube on each dot. Each copy is sized by its point and turned the way the point faces. Wire several models to mix them.',
  keywords: ['copies', 'instances', 'copy', 'points', 'scatter', 'place', 'clone', 'populate', 'cloner', 'duplicate', 'shapes on points', 'spikes', 'objects on points', '3d'],
  guide: {
    does: 'Puts a copy of a 3D model on every point of a cloud, so one cone becomes a field of spikes.',
    steps: [
      'Wire Points in (for example from To Points). You see a small cube on every point straight away.',
      'Wire a 3D Model into 3D Model to copy it instead of the cubes (for example a 3D Object). Use + add shape to wire more and mix them.',
      'Size makes all the copies bigger or smaller. Point the copies chooses if they face the way the point faces, stand upright, or turn at random.',
      'Wire the 3D Model output into a 3D Scene to see the copies. The picture output shows them right here.',
      'To copy onto only some points, tick Only selected and pick the points first with Select Points.',
      'Up to 100,000 copies are drawn; with more points than that, the first ones get a copy.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['to-points', 'select-points', 'scatter-surface', 'scene-3d'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    model: { type: 'model', label: '3D Model', multi: true, addLabel: '+ add shape' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['size', 'aim', 'onlySelected'],
  params: {
    size: { type: 'number', default: 1, min: 0.05, max: 20, softMax: 4, step: 0.05, label: 'Size', hint: '1 = each copy is as big as its point (or just under the gap between points). 2 = twice as big.' },
    aim: {
      type: 'enum',
      default: 'direction',
      label: 'Point the copies',
      options: [
        { value: 'direction', label: 'The way the point faces' },
        { value: 'upright', label: 'All upright' },
        { value: 'random', label: 'Any way at random' },
      ],
    },
    useColours: { type: 'bool', default: true, label: 'Use point colours', hint: 'On: each copy takes the colour of its point (when the points have colours).' },
    ...onlySelectedParams,
    which: {
      type: 'enum',
      default: 'random',
      label: 'Which shape',
      advanced: true,
      hint: 'Only when several shapes are wired. Points that carry a "variant" value use it instead.',
      options: [
        { value: 'random', label: 'Random' },
        { value: 'turn', label: 'In turn' },
      ],
    },
    sit: {
      type: 'enum',
      default: 'middle',
      label: 'Sits by its',
      advanced: true,
      options: [
        { value: 'middle', label: 'Middle' },
        { value: 'bottom', label: 'Bottom' },
      ],
    },
    sizeSpread: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Size spread', advanced: true, hint: '0 = all the same. 0.5 = each copy up to half bigger or smaller.' },
    turnSpread: { type: 'number', default: 0, min: 0, max: 180, step: 1, label: 'Turn spread', advanced: true, hint: 'Degrees each copy may spin about its own direction.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire Points in';
    const only = onlySelectedNote(p);
    if (!wired.has('model')) return `Puts a cube on each point. Wire a 3D model to copy it${only}`;
    return `Puts a copy of your 3D model on each point${only}`;
  },
  async render(ctx) {
    const pts = await pointsOnCpu(ctx.gpu, ctx.in.points);
    const p = ctx.params;
    const models: ModelValue[] = (ctx.in.model ?? []).filter((m: ModelValue | null) => m && m.kind === 'model');
    const sit = (p.sit as Sit) ?? 'middle';
    const key = JSON.stringify([p.size, p.aim, p.useColours, p.onlySelected ? p.selectName : null, p.which, sit, p.sizeSpread, p.turnSpread, p.seed]);
    let hit = cache.get(pts);
    if (!hit || hit.key !== key || hit.models.length !== models.length || !hit.models.every((m, i) => m === models[i])) {
      let shapes = models.flatMap((m) => shapesOf(m, sit));
      if (!shapes.length) shapes = [defaultCubeShape(sit)];
      const result = copiesOnPoints(pts, shapes, {
        size: p.size, aim: p.aim as Aim, which: p.which as Which, sit, useColours: p.useColours, sizeSpread: p.sizeSpread, turnSpread: p.turnSpread, seed: p.seed,
        onlyPicked: p.onlySelected ? String(p.selectName || 'selected') : null,
      });
      hit = { models, key, result, shapes: shapes.length, model: modelValue(result.parts) };
      cache.set(pts, hit);
    }
    const image = ctx.wants('image') ? await renderModelParts(ctx, SIM, ctx.canvas, null, hit.model.parts) : null;
    return { model: hit.model, image };
  },
});
