import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, regionOf, terrainSeamlessWarning, withPreview } from '../../lib/terrain';
import { crumbleTerrain, maxSimSide } from '../../lib/terrain-sim';
import { simulateOver } from '../../lib/terrain-windows';
import type { TerrainValue } from '../../types';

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
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the crumbling carries across the edge. Very big lands (Ultra, Huge) always do this.',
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
    seamless: { type: 'bool', default: false, advanced: true, label: 'Seamless edges', hint: 'Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the crumbling then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically.' },
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in.
    liveWarning: (p) => terrainSeamlessWarning(p),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to crumble it' : `Crumble above ${p.slope}° · amount ${p.amount}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const amount = p.amount as number;
    const slope = Math.tan(((p.slope as number) * Math.PI) / 180);
    const seamless = p.seamless === true;
    const maxSide = maxSimSide(gpu);
    const run = (s: TerrainValue) => ({ terrain: crumbleTerrain(gpu, s, { steps: Math.round(amount * 80 * Math.max(0.5, s.size / 512)), slope, slide: 0.5 }) });
    const res = simulateOver(gpu, src, { region: regionOf(src), size: src.size }, { seamless, maxSide }, run);
    const terrain: TerrainValue = {
      ...res.terrain,
      remake: (region, size) => {
        const r = simulateOver(gpu, src, { region, size }, { seamless, maxSide }, run);
        return { ...r.terrain, region, remake: terrain.remake };
      },
    };
    return withPreview(ctx, terrain);
  },
});
