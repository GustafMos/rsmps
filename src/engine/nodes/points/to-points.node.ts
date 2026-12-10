import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { pictureStep, pointsFromModel, pointsFromPath, pointsFromPicture, pointsFromTerrain, scatterOnModel, sphereOfPoints } from '../../lib/points';
import type { PointsValue } from '../../types';

/**
 * To Points: turns a 3D model, a path, a landscape or a picture into points (named values per point). Each source has its own socket,
 * so this node can offer the settings the plain wiring rule cannot (pixels between points, spread over the surface): a wire of a
 * model, path, landscape or picture straight into any Points socket works too (the wire chip), with the default settings.
 * With nothing wired it makes a ball of coloured points so there is something to see at once. Results are cached per input value.
 */
const cache = new WeakMap<object, Map<string, PointsValue | Promise<PointsValue>>>();
function memo<T extends PointsValue | Promise<PointsValue>>(src: object, key: string, make: () => T): T {
  let byKey = cache.get(src);
  if (!byKey) cache.set(src, (byKey = new Map()));
  let hit = byKey.get(key) as T | undefined;
  if (!hit) {
    if (byKey.size > 6) byKey.clear();
    byKey.set(key, (hit = make()));
  }
  return hit;
}

export default defineNode({
  id: 'to-points',
  title: 'To Points',
  category: 'points',
  description: 'Turns a 3D model, a path, a landscape or a picture into points: a cloud of dots that each carry a colour, a direction and a size. Wire the points into Draw Points to see them, or into the Points nodes to move, colour and delete them. With nothing wired it makes a ball of points to play with.',
  keywords: ['points', 'particles', 'dots', 'cloud', 'vertices', 'scatter', 'convert', 'point cloud', 'pixels to points', 'model to points'],
  guide: {
    does: 'Makes points from something you already have: a 3D model, a path, a landscape or a picture.',
    steps: [
      'Wire a 3D Model, a Path, a Landscape or a Picture into the matching socket. With nothing wired you get a ball of points.',
      'For a 3D Model pick Where: its corners, or spread over its surface (then say how many points).',
      'For a Picture, Pixels between points sets how many points you get: a bigger number means fewer, bigger points. Auto keeps it light.',
      'Wire the Points output into Draw Points to see the dots, or into From Points to turn them back into a model or a path.',
    ],
    seeAlso: ['draw-points', 'from-points'],
  },
  inputs: {
    model: { type: 'model', label: '3D Model' },
    path: { type: 'path', label: 'Path' },
    terrain: { type: 'terrain', label: 'Landscape' },
    picture: { type: 'image', label: 'Picture' },
  },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['where', 'count', 'step'],
  params: {
    where: {
      type: 'enum',
      default: 'corners',
      label: 'Where on model',
      hint: 'For a 3D Model: a point at every corner of the model, or points spread evenly over its surface.',
      options: [
        { value: 'corners', label: 'Corners' },
        { value: 'surface', label: 'Spread over the surface' },
      ],
    },
    count: { type: 'number', default: 5000, min: 1, max: 1_000_000, softMax: 100_000, step: 1, integer: true, scrubSpan: 20_000, label: 'How many points', hint: 'Used when the points are spread over a surface.', visibleIf: (p) => p.where === 'surface' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true, hint: 'A different seed spreads the points differently.', visibleIf: (p) => p.where === 'surface' },
    step: { type: 'number', default: 0, min: 0, max: 64, step: 1, integer: true, label: 'Pixel spacing', hint: 'For a Picture: one point for every this many pixels. 0 = automatic (at most about 250,000 points).' },
    landDetail: { type: 'number', default: 160, min: 8, max: 400, step: 1, integer: true, label: 'Landscape detail', advanced: true, hint: 'For a Landscape: points along each side (160 means 160 x 160 points).' },
  },
  summary: (p, wired) => {
    if (wired?.has('model')) return p.where === 'surface' ? `${Number(p.count).toLocaleString('en-US')} points spread over the model` : 'a point at every corner of the model';
    if (wired?.has('path')) return 'a point for every step along the path';
    if (wired?.has('terrain')) return `a grid of points over the landscape (${p.landDetail} x ${p.landDetail})`;
    if (wired?.has('picture')) return Number(p.step) >= 1 ? `a point every ${p.step} pixels of the picture` : 'a point for every few pixels of the picture';
    return 'a ball of points to try (wire a model, path, landscape or picture to use your own)';
  },
  async render(ctx) {
    const p = ctx.params;
    let points: PointsValue;
    if (ctx.in.model) {
      const m = ctx.in.model;
      points = p.where === 'surface' ? memo(m, `s${p.count}/${p.seed}`, () => scatterOnModel(m, p.count, p.seed)) : memo(m, 'c', () => pointsFromModel(m));
    } else if (ctx.in.path) {
      const v = ctx.in.path;
      points = memo(v, 'p', () => pointsFromPath(v));
    } else if (ctx.in.terrain) {
      const v = ctx.in.terrain;
      points = await memo(v, `t${p.landDetail}`, () => pointsFromTerrain(ctx.gpu as never, v, p.landDetail));
    } else if (ctx.in.picture) {
      const v = ctx.in.picture;
      const step = p.step >= 1 ? p.step : pictureStep(v.width, v.height);
      points = await memo(v, `i${step}`, () => pointsFromPicture(ctx.gpu, v, step));
    } else {
      points = memo(cache as object, 'ball', () => sphereOfPoints(2000, 1));
    }
    const image = ctx.wants('image')
      ? await drawPoints(ctx.gpu, points, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit })
      : null;
    return { points, image };
  },
});
