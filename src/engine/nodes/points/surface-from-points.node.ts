import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderModelParts } from '../../lib/model-render';
import { pointsBounds, pointSpacing } from '../../lib/points';
import { pointsOnCpu } from '../../lib/points-gpu';
import { makeSurface, MAX_SURFACE_POINTS, type SheetView, type SurfaceHow, type SurfaceResult } from '../../lib/points-surface';
import { framedCamera, VIEW_PARAMS } from '../../lib/path-model-draw';
import type { PointsValue, Vec3 } from '../../types';

const cache = new WeakMap<PointsValue, { key: string; result: SurfaceResult }>();
const VIEW_TEXT: Record<string, string> = { front: 'from the front', above: 'from above', side: 'from the side' };

/**
 * Surface from Points: a skin over the points, as a 3D Model, shown as a picture at once. Flat sheet joins neighbouring points into
 * triangles (a picture's points become a sheet); Wrap around shrink-wraps the whole cloud. Cached per Points value and settings.
 */
export default defineNode({
  id: 'surface-from-points',
  title: 'Surface from Points',
  category: 'points',
  description: 'Stretches a skin over a cloud of points and gives it as a 3D Model: a flat sheet that joins neighbouring points into triangles (the points of a picture become a sheet), or a shrink wrap round the whole cloud. The points\' colors and directions go into the model.',
  keywords: ['surface', 'mesh', 'triangulate', 'delaunay', 'hull', 'convex', 'wrap', 'sheet', 'skin', 'points', 'model', 'reconstruct', 'net', 'shrinkwrap', 'cloth', 'terrain'],
  guide: {
    does: 'Joins points into a surface. A flat cloud (like the points of a picture) becomes a sheet; any cloud can be shrink wrapped.',
    steps: [
      'Wire Points in (for example from To Points). A skin shows as a picture straight away.',
      'Pick How: Flat sheet joins each point to its neighbours as seen from the front, from above or from the side (it picks the flattest view by itself). Wrap around covers the whole cloud like shrink wrap.',
      'The colors and directions of the points are kept on the surface. Wire the 3D Model output into a 3D Scene, or into Stick to Surface.',
      'Up to 100,000 points are used; a bigger cloud is thinned out evenly. The Points output is the same points with the faces attached, so a Points wire into a 3D Model socket gives this surface.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['to-points', 'stick-to-surface', 'scene-3d', 'blobs-from-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, model: { type: 'model', label: '3D Model' }, points: { type: 'points', label: 'Points' } },
  optionalOutputs: ['model', 'points'],
  previewOutput: 'image',
  defaultPins: ['how'],
  params: {
    how: {
      type: 'enum',
      default: 'sheet',
      label: 'How',
      options: [
        { value: 'sheet', label: 'Flat sheet' },
        { value: 'wrap', label: 'Wrap around' },
      ],
      hint: 'Flat sheet: neighbouring points are joined into triangles, as seen from one side (good for a picture or a landscape of points). Wrap around: one skin round the whole cloud, like shrink wrap (it fills in every dent).',
    },
    view: {
      type: 'enum',
      default: 'auto',
      label: 'Seen from',
      advanced: true,
      visibleIf: (p) => p.how === 'sheet',
      hint: 'Which side the flat sheet is made from. Automatic picks the side the cloud is flattest along.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'front', label: 'The front' },
        { value: 'above', label: 'Above' },
        { value: 'side', label: 'The side' },
      ],
    },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const cap = `up to ${MAX_SURFACE_POINTS.toLocaleString('en-US')} points`;
    return p.how === 'wrap' ? `Shrink wrap round all the points · ${cap}` : `Flat sheet joining neighbouring points${p.view !== 'auto' ? `, seen ${VIEW_TEXT[p.view] ?? p.view}` : ', seen from the flattest side'} · ${cap}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const key = `${ctx.params.how}/${ctx.params.view}`;
    let hit = cache.get(pv);
    if (!hit || hit.key !== key) {
      hit = { key, result: makeSurface(pv, { how: ctx.params.how as SurfaceHow, view: ctx.params.view as SheetView }) };
      cache.set(pv, hit);
    }
    const { model, points } = hit.result;
    const size = ctx.in.size ?? ctx.canvas;
    const box = pointsBounds(pv);
    const corners: Vec3[] = pv.count ? [box.min, box.max] : [];
    const camera = ctx.in.camera ?? framedCamera(p, corners, pointSpacing(pv) * 0.5, size.width, size.height);
    const image = await renderModelParts(ctx, p, size, camera, model.parts);
    return { image, model: ctx.wants('model') ? model : null, points: ctx.wants('points') ? points : null };
  },
});
