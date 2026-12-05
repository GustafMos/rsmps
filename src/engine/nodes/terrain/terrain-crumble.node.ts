import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, withPreview } from '../../lib/terrain';
import { crumbleTerrain } from '../../lib/terrain-sim';

/** Crumble: slopes steeper than a limit slide down into piles of loose rock until they hold. */
export default defineNode({
  id: 'terrain-crumble',
  title: 'Crumble',
  category: 'terrain',
  description: 'Rock that is too steep crumbles and slides down into loose slopes of scree. Softens cliffs and spikes into natural, stable slopes.',
  guide: {
    does: 'Lets every slope that is steeper than you allow crumble and slide down, piling up loose rock at its foot.',
    steps: [
      'Wire a terrain into Terrain, and Crumble’s Terrain into Terrain 3D (or into Erosion).',
      'Steepest slope is the steepest the ground may stay: lower it for gentle scree slopes.',
      'Amount is how far the crumbling goes: low leaves some cliffs standing.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to crumble, e.g. from Mountains.' }],
    seeAlso: ['terrain-erosion', 'terrain-mountains', 'terrain-3d'],
  },
  keywords: ['terrain', 'crumble', 'scree', 'talus', 'slide', 'landslide', 'rockfall', 'thermal', 'erosion', 'weathering', 'cliff', 'slope', 'soften'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['slope', 'amount'],
  params: {
    slope: { type: 'number', default: 35, min: 5, max: 80, step: 1, unit: 'deg', label: 'Steepest slope', hint: 'Ground steeper than this crumbles. Loose rock rests at about 35°.' },
    amount: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Amount', hint: 'How far the crumbling goes. 1 = every slope ends up no steeper than the limit.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to crumble it' : `Crumble above ${p.slope}° · amount ${p.amount}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const amount = p.amount as number;
    const terrain = crumbleTerrain(ctx.gpu, src, {
      steps: Math.round(amount * 80 * Math.max(0.5, src.size / 512)),
      slope: Math.tan(((p.slope as number) * Math.PI) / 180),
      slide: 0.5,
    });
    return withPreview(ctx, terrain);
  },
});
