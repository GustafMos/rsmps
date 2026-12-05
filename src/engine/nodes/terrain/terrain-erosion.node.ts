import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, withPreview } from '../../lib/terrain';
import { erodeTerrain } from '../../lib/terrain-sim';

/** Erosion: rain runs down the land for a while and carves gullies and river valleys, leaving soft fans of soil below. */
export default defineNode({
  id: 'terrain-erosion',
  title: 'Erosion',
  category: 'terrain',
  description: 'Rain runs down the land and carves gullies and river valleys, then drops the soil it carried in soft fans at the bottom. Makes any terrain look old and real.',
  guide: {
    does: 'Lets rain wear the land down over time: sharp gullies on the slopes, wider valleys, and flat soil where the water slows.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain, and Erosion’s Terrain into Terrain 3D.',
      'Raise Time to let the rain work longer; Strength makes each stream dig deeper.',
      'Rain sets how wet the land is: little rain gives fine gullies, a lot gives big river valleys.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to wear down, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-3d', 'terrain-crumble'],
  },
  keywords: ['terrain', 'erosion', 'erode', 'rain', 'river', 'rivers', 'gully', 'gullies', 'valley', 'water', 'weathering', 'hydraulic', 'flow', 'sediment', 'realistic'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['time', 'strength'],
  params: {
    time: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Time', hint: 'How long the rain works on the land. Longer is slower to calculate, especially at high Detail.' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: 'How deep each stream digs. 0 = the land hardly changes.' },
    rain: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Rain', hint: 'Little rain: fine gullies on the slopes. Lots of rain: big river valleys.' },
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in. Long erosion is slow to recalculate when edited.
    liveWarning: (p) => ((p.time as number) > 0.8 ? 'Long erosion is slow to recalculate. Leave it alone while live, or lower Time.' : null),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to wear it down' : `Erosion · time ${p.time} · strength ${p.strength}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const t = p.time as number;
    const strength = p.strength as number;
    const rain = p.rain as number;
    const terrain = erodeTerrain(ctx.gpu, src, {
      steps: Math.round(t * 240 * Math.max(0.5, src.size / 512)),
      rain: 0.004 + 0.03 * rain,
      capacity: 0.5 + 3 * strength,
      erode: 0.02 + 0.08 * strength,
      deposit: 0.05,
      evaporate: 0.05,
    });
    return withPreview(ctx, terrain);
  },
});
