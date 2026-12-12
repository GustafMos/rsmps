import { defineNode } from '../../define';
import { pointsOnCpu } from '../../lib/points-gpu';
import { smoothPoints } from '../../lib/points-near-ops';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';

const NAMES: Record<string, string> = { place: 'places', Cd: 'colors', size: 'sizes' };

/** Evens out the points by averaging with their neighbours. */
export default defineNode({
  id: 'smooth-points',
  title: 'Smooth Points',
  category: 'points',
  description: 'Evens out the points: each one moves toward the average of its neighbours. Smooth the places (relax a rough cloud), the colors, the sizes, or a value of your own.',
  keywords: ['smooth', 'relax', 'blur', 'average', 'soften', 'even', 'neighbours', 'neighbors', 'points', 'denoise', 'color', 'colour', 'size', 'laplacian'],
  guide: {
    does: 'Each point is pulled toward the average of the points around it. Rough, jittery points become even.',
    steps: [
      'Wire any points into Points. Smooth picks Places first: bumps in the cloud are ironed out.',
      'Strength is how far each step goes, and Times is how many steps. More of either smooths more. Places ease toward the surface without bunching up (Advanced: Keep points spread out).',
      'Switch Smooth to Colors or Sizes to blur those between neighbours, or Your own value and type its name.',
      'Tick Only selected to smooth only points picked with Select Points. Advanced: Reach sets how far a neighbour can be (0 works it out).',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['jitter-points', 'select-points', 'copy-from-nearby', 'merge-close-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  defaultPins: ['strength', 'times'],
  params: {
    what: {
      type: 'enum',
      default: 'place',
      label: 'Smooth',
      options: [
        { value: 'place', label: 'Places' },
        { value: 'Cd', label: 'Colors' },
        { value: 'size', label: 'Sizes' },
        { value: 'custom', label: 'Your own value' },
      ],
    },
    custom: { type: 'string', default: 'mine', label: 'Name', hint: 'The name of the value to smooth.', visibleIf: (p) => p.what === 'custom' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: '0 = nothing changes. 1 = each step moves a point all the way to the average of its neighbours.' },
    times: { type: 'number', default: 3, min: 0, max: 100, softMax: 20, step: 1, integer: true, label: 'Times', hint: 'How many steps. More = smoother.' },
    distance: { type: 'number', default: 0, min: 0, max: 1000, softMax: 3, step: 0.01, scrubSpan: 2, label: 'Reach', advanced: true, hint: 'How far a neighbour can be, in scene units. 0 = worked out from how the points are spread.' },
    neighbours: { type: 'number', default: 8, min: 1, max: 16, step: 1, integer: true, label: 'Neighbours', advanced: true, hint: 'How many nearby points are averaged.' },
    keepSpread: { type: 'bool', default: true, label: 'Keep points spread out', advanced: true, hint: 'On: places only ease toward or away from the surface, so points do not bunch up. Off: they slide freely toward their neighbours\' middle and gather in clumps.', visibleIf: (p) => p.what === 'place' },
    ...onlySelectedParams,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const what = NAMES[p.what] ?? `"${String(p.custom).trim() || 'mine'}"`;
    if (p.strength <= 0 || p.times <= 0) return 'Nothing to do yet: raise Strength and Times';
    return `Smooths ${what} · ${p.times} ${p.times === 1 ? 'step' : 'steps'} at strength ${Math.round(p.strength * 100) / 100}${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const out = smoothPoints(pv, { what: p.what === 'custom' ? String(p.custom).trim() : p.what, strength: p.strength, times: p.times, distance: p.distance, neighbours: p.neighbours, keepSpread: p.keepSpread });
    return { points: p.onlySelected ? limitToPicked(pv, out, p.selectName.trim()) : out };
  },
});
