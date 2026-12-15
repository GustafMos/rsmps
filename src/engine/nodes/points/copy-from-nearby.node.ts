import { defineNode } from '../../define';
import { pointsOnCpu } from '../../lib/points-gpu';
import { copyFromNearby } from '../../lib/points-near-ops';
import type { PointsValue } from '../../types';

/** The names an Attribute Transfer copies: the ticked ones, then the comma list. */
export function namesToCopy(p: Record<string, unknown>): string[] {
  const names: string[] = [];
  if (p.useColor) names.push('Cd');
  if (p.useSize) names.push('size');
  if (p.useDirection) names.push('N');
  for (const w of String(p.values ?? '').split(',')) {
    const t = w.trim();
    if (t) names.push(t);
  }
  return names;
}

const what = (p: Record<string, unknown>): string => {
  const w = [p.useColor ? 'color' : '', p.useSize ? 'size' : '', p.useDirection ? 'direction' : '', ...String(p.values ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `"${s}"`)].filter(Boolean);
  return w.length ? w.join(', ') : '';
};

/** Gives each point the color (or other values) of the nearest point of a second set. */
export default defineNode({
  id: 'copy-from-nearby',
  title: 'Attribute Transfer',
  category: 'points',
  description: 'Gives each point the color (or size, direction, or a value of your own) of the nearest point of a second set of points, fading out with distance. Paint a cloud with another cloud, or a flat set of points from a picture onto a 3D shape.',
  keywords: ['copy', 'transfer', 'nearby', 'nearest', 'color', 'colour', 'paint', 'project', 'attribute', 'points', 'from', 'pick up', 'sample', 'bleed', 'Copy From Nearby'],
  guide: {
    does: 'Each point looks for the nearest point in the second set (From) and takes its color. Points with nobody close keep what they had.',
    steps: [
      'Wire the points that receive into Points, and the points that give into From (for example points made from a picture).',
      'Tick what to copy: Color, Size, Direction. Type other value names, separated by commas, under Other values.',
      'Reach is how far to look (0 works it out for you). Soft edge fades the copy out toward the edge of the reach.',
      'Advanced: Strength lowers the whole effect, and Average nearest takes the mean of a few givers for a smoother result.',
    ],
    needs: [
      { input: 'points', hint: 'Wire the points that receive into Points.' },
      { input: 'from', hint: 'Wire the points that give into From.' },
    ],
    seeAlso: ['smooth-points', 'set-point-value', 'count-nearby', 'select-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    from: { type: 'points', label: 'From', required: true },
  },
  outputs: { points: { type: 'points', label: 'Points' } },
  defaultPins: ['distance', 'soft'],
  params: {
    useColor: { type: 'bool', default: true, label: 'Color', hint: 'Copy the color.' },
    useSize: { type: 'bool', default: false, label: 'Size', hint: 'Copy the size of the dot.' },
    useDirection: { type: 'bool', default: false, label: 'Direction', hint: 'Copy which way the point faces.' },
    values: { type: 'string', default: '', label: 'Other values', hint: 'Names of other values to copy, separated by commas, for example speed, heat. Only names the From points carry are copied.' },
    distance: { type: 'number', default: 0, min: 0, max: 1000, softMax: 3, step: 0.01, scrubSpan: 2, label: 'Reach', hint: 'How far to look for a giving point, in scene units. 0 = worked out from how the From points are spread.' },
    soft: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Soft edge', hint: '0 = full copy up to the reach, then none. 1 = fades smoothly from the giving point out to the reach.' },
    strength: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Strength', advanced: true, hint: '1 = the full value. Lower mixes it with what the point had.' },
    nearest: { type: 'number', default: 1, min: 1, max: 8, step: 1, integer: true, label: 'Average nearest', advanced: true, hint: 'How many of the nearest giving points are averaged. 1 = just the nearest.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    if (!wired.has('from')) return 'Wire the points that give into From';
    const w = what(p);
    if (!w) return 'Nothing ticked yet: tick Color, Size or Direction';
    return `Copies ${w} from the nearest From point · ${p.distance > 0 ? `within ${p.distance}` : 'reach worked out for you'}`;
  },
  async render(ctx) {
    const a = ctx.in.points as PointsValue | null;
    const b = ctx.in.from as PointsValue | null;
    if (!a) return {};
    if (!b) return { points: a };
    const p = ctx.params;
    const [pv, from] = [await pointsOnCpu(ctx.gpu, a), await pointsOnCpu(ctx.gpu, b)];
    return { points: copyFromNearby(pv, from, { names: namesToCopy(p), distance: p.distance, soft: p.soft, strength: p.strength, nearest: p.nearest }).points };
  },
});
