import { defineNode } from '../../define';
import { renderModelParts } from '../../lib/model-render';
import { pointsToModelNote, pointsToPath } from '../../lib/points';
import type { ModelValue, PathValue, PointsValue } from '../../types';
import { pointsOnCpu } from '../../lib/points-gpu';

/**
 * From Points: points back into a 3D model or a path. Points that came from a model rebuild that model with the moved points; any
 * other points become a small shape each (up to 20,000). The Path output joins the points in order. Cached per Points value.
 */
const cache = new WeakMap<PointsValue, { key: string; model: ModelValue; note: string; path: PathValue | null }>();
const SIM = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

export default defineNode({
  id: 'from-points',
  title: 'From Points',
  category: 'points',
  description: 'Turns points back into a 3D model (the original model with its points moved, or a small shape for each point) or into a path that joins the points in order.',
  keywords: ['points', 'model', 'mesh', 'rebuild', 'convert', 'path', 'join', 'shapes', 'dots to 3d'],
  guide: {
    does: 'Turns points back into something you can use in the 3D nodes or follow along: a 3D Model or a Path.',
    steps: [
      'Wire Points in (for example from To Points, then through Jitter or Noise Move).',
      'Wire 3D Model into a 3D Scene. Points that came from a model rebuild that model; other points become a small shape each.',
      'Shape size sets how big each small shape is (0 = from the points\' own size).',
      'Wire Path into Follow Path or Path Camera to travel through the points in order.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['to-points', 'draw-points', 'scene-3d'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { model: { type: 'model', label: '3D Model' }, path: { type: 'path', label: 'Path' }, image: { type: 'image', label: 'Image' } },
  optionalOutputs: ['path', 'image'],
  previewOutput: 'image',
  defaultPins: ['shapeSize'],
  params: {
    shapeSize: { type: 'number', default: 0, min: 0, max: 10, softMax: 1, step: 0.005, scrubSpan: 0.5, label: 'Shape size', hint: 'Only for points that did not come from a model: the size of the small shape on each point. 0 = the point\'s own size.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire Points in';
    return 'the model rebuilt from its points, or a small shape on every other point (the first 20,000 at most)';
  },
  async render(ctx) {
    const pts = await pointsOnCpu(ctx.gpu, ctx.in.points);
    const key = `${ctx.params.shapeSize}`;
    let hit = cache.get(pts);
    if (!hit || hit.key !== key) {
      const r = pointsToModelNote(pts, { size: ctx.params.shapeSize });
      hit = { key, model: r.model, note: r.note, path: null };
      cache.set(pts, hit);
    }
    if (ctx.wants('path') && !hit.path) hit.path = pointsToPath(pts);
    const image = ctx.wants('image') ? await renderModelParts(ctx, SIM, ctx.canvas, null, hit.model.parts) : null;
    return { model: hit.model, path: hit.path, image };
  },
});
