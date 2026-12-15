import { defineNode } from '../../define';
import { pointsOnCpu } from '../../lib/points-gpu';
import { mergeClosePoints } from '../../lib/points-near-ops';
import type { PointsValue } from '../../types';

/** Turns points that sit very close together into one point. */
export default defineNode({
  id: 'merge-close-points',
  title: 'Fuse Points',
  category: 'points',
  description: 'Turns points that sit closer together than a distance into one point (at their average place, with the average color and values). Thins a crowded cloud and welds a surface.',
  keywords: ['merge', 'weld', 'join', 'combine', 'close', 'near', 'thin', 'reduce', 'dedupe', 'duplicates', 'simplify', 'points', 'cluster', 'Merge Close Points'],
  guide: {
    does: 'Points closer than the distance become one point. Fewer points, same shape.',
    steps: [
      'Wire any points into Points.',
      'Set Closer than: points nearer than this are merged. 0 works out a small distance for you.',
      'Each merged point sits at the average place and takes the average color and values of the ones it replaced.',
      'The How many left output (wire it into a number to read it) says how many points remain. On a surface, triangles that fold flat are removed.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['delete-points', 'smooth-points', 'count-nearby'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' }, count: { type: 'number', label: 'How many left' } },
  optionalOutputs: ['count'],
  defaultPins: ['distance'],
  params: {
    distance: { type: 'number', default: 0, min: 0, max: 1000, softMax: 1, step: 0.005, scrubSpan: 0.5, label: 'Closer than', hint: 'Points nearer than this are merged, in scene units. 0 = about half the usual gap between points.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    return `Merges points closer than ${p.distance > 0 ? p.distance : 'half the usual gap'} into one`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const r = mergeClosePoints(pv, ctx.params.distance);
    return { points: r.points, count: r.left };
  },
});
