import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { pointsOnCpu } from '../../lib/points-gpu';
import { countNearby, previewOfCrowd } from '../../lib/points-near-ops';
import type { PointsValue } from '../../types';

/** Writes how crowded it is around each point. */
export default defineNode({
  id: 'count-nearby',
  title: 'Count Nearby',
  category: 'points',
  description: 'Counts how many other points are close to each point and stores it as a value (nearby), plus a 0 to 1 "crowded". Crowded places show warm, lonely ones cool. Use it to size, color, pick or delete points by how packed they are.',
  keywords: ['count', 'nearby', 'density', 'crowded', 'neighbours', 'neighbors', 'cluster', 'packed', 'sparse', 'points', 'heat', 'close'],
  guide: {
    does: 'Gives every point a number: how many other points are close by. The picture shows crowded places warm and lonely ones cool.',
    steps: [
      'Wire any points into Points. The picture shows the crowded places right away.',
      'Reach sets what counts as close (0 works it out for you). A bigger reach counts more points.',
      'The count is saved as the value nearby, and a 0 to 1 version as crowded. Use those names in Set Attribute, Select Points (By a value) or Point Expression.',
      'The points themselves are not changed, so wire Points on to the next node.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['select-points', 'set-point-value', 'point-formula', 'smooth-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['distance'],
  params: {
    distance: { type: 'number', default: 0, min: 0, max: 1000, softMax: 3, step: 0.01, scrubSpan: 2, label: 'Reach', hint: 'How close counts as nearby, in scene units. 0 = worked out from how the points are spread.' },
    crowded: { type: 'bool', default: true, label: 'Crowded 0 to 1', hint: 'Also store a 0 to 1 value: 1 for the most crowded point, 0 for a lonely one.' },
    name: { type: 'string', default: 'nearby', label: 'Value name', advanced: true, hint: 'The name the count is stored under. Normally leave it as it is.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const n = String(p.name).trim() || 'nearby';
    return `Counts points within ${p.distance > 0 ? p.distance : 'a worked-out reach'} · saved as "${n}"${p.crowded ? ' and "crowded" (0 to 1)' : ''} · warm = crowded`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const r = countNearby(pv, { distance: p.distance, crowded: !!p.crowded, name: String(p.name).trim() || 'nearby' });
    let image = null;
    if (ctx.wants('image')) {
      const c = r.points.attrs.crowded?.data ?? (() => { const d = r.points.attrs[String(p.name).trim() || 'nearby'].data; return Float32Array.from(d, (v) => (r.most > 0 ? v / r.most : 0)); })();
      image = await drawPoints(ctx.gpu, previewOfCrowd(r.points, c), { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit });
    }
    return { points: r.points, image };
  },
});
