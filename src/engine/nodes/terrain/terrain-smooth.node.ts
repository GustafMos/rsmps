import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, blurTerrain, withPreview } from '../../lib/terrain';

/** Terrain Smooth: softens the land, taking away small bumps. */
export default defineNode({
  id: 'terrain-smooth',
  title: 'Terrain Smooth',
  category: 'terrain',
  description: 'Softens the land: takes away small bumps and sharp edges, like snow or time smoothing it over.',
  guide: {
    does: 'Makes the land softer and rounder.',
    steps: ['Wire a terrain into Terrain and this node’s Terrain onward.', 'Raise Amount for softer, rounder land.'],
    needs: [{ input: 'terrain', hint: 'The land to soften.' }],
    seeAlso: ['terrain-crumble', 'terrain-erosion', 'terrain-3d'],
  },
  keywords: ['terrain', 'smooth', 'soften', 'blur', 'round', 'relax', 'denoise', 'Smooth Terrain'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['amount'],
  params: {
    amount: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Amount', hint: '0 = unchanged, 1 = very soft.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to soften it' : `Smooth ${p.amount}`),
  render(ctx) {
    const src = ctx.in.terrain;
    // the same softness at every Detail: a share of the tile, not a number of texels
    const terrain = blurTerrain(ctx, src, ((ctx.params.amount as number) * src.size) / 40);
    return withPreview(ctx, terrain);
  },
});
