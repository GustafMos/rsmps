import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, terrainSeamlessWarning } from '../../lib/terrain';
import { GLACIER_MASKS, glacierTerrain, natureMask, naturePreview, stepsFor } from '../../lib/terrain-nature';
import { SEAMLESS_PARAM, SEAMLESS_STEP, natureSim } from '../../lib/terrain-nature-node';

/**
 * Glacier: ice builds up above a line, flows downhill and grinds the land into U-shaped valleys with smooth floors.
 */
export default defineNode({
  id: 'terrain-glacier',
  title: 'Glacier',
  category: 'terrain',
  description: 'Rivers of ice flow down from the high ground and grind the land into wide, U-shaped valleys with smooth floors and steep walls. Gives mountains the look of an ice age.',
  guide: {
    does: 'Lets ice build up on the high ground, flow downhill and carve the valleys it flows through. You get the carved land, and a picture of where the ice lay.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the land with the ice in blue.',
      'Move Ice line down for more ice, up for ice only near the peaks. Grinding sets how deep the ice digs: more gives wider, flatter valley floors.',
      'Wire Terrain into Terrain 3D to see the carved land. The ice is gone from it: wire Ice (a mask, white where the ice lay) into a colour node to paint it white-blue, or tick Keep the ice under Advanced to leave the ice on the land.',
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to carve, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-snow', 'terrain-erosion', 'terrain-3d'],
  },
  keywords: ['terrain', 'glacier', 'ice', 'ice age', 'glacial', 'valley', 'u-shaped', 'fjord', 'carve', 'frozen', 'mountain', 'alpine', 'moraine'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    ...TERRAIN_OUTPUTS,
    ice: { type: 'mask', label: 'Ice' },
  },
  optionalOutputs: ['preview', 'ice'],
  previewOutput: 'preview',
  defaultPins: ['line', 'grind'],
  params: {
    line: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Ice line', hint: 'How high the ice starts to build up. 0 = ice on most of the land, 1 = only on the very highest peaks. Ice that flows below the line melts away.' },
    grind: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Grinding', hint: 'How hard the ice wears the land. 0 = it hardly digs, 1 = wide, deep valleys with flat floors.' },
    growth: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Ice growth', advanced: true, hint: 'How fast new ice builds up. More makes thicker, longer glaciers.' },
    keepIce: { type: 'bool', default: false, advanced: true, label: 'Keep the ice', hint: 'Off: the land is returned without the ice, so you see the valleys it carved. On: the ice stays on the land as a white-blue bulge.' },
    ...SEAMLESS_PARAM,
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in.
    liveWarning: (p) => terrainSeamlessWarning(p),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to carve glaciers into it' : `Ice above ${Math.round((p.line as number) * 100)}% height · grinding ${p.grind}${p.seamless ? ' · seamless edges' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const wantPreview = ctx.wants('preview');
    const wantMask = ctx.wants('ice');
    const res = natureSim(gpu, src, {
      seamless: p.seamless === true,
      masks: wantPreview || wantMask,
      run: (s, w, masks) =>
        glacierTerrain(gpu, s, w.region.extent, {
          line: 0.15 + 0.7 * (p.line as number),
          snowfall: 0.0003 + 0.002 * (p.growth as number),
          grind: p.grind as number,
          keepIce: p.keepIce === true,
          steps: stepsFor(160, s.size, w.region.extent),
        }, masks),
    });
    const out: Record<string, unknown> = { terrain: res.terrain };
    if (wantPreview) out.preview = naturePreview(gpu as never, res.terrain, res.masks, [{ mask: 0, color: [0.66, 0.88, 0.98] }]);
    if (res.masks) {
      if (wantMask) out.ice = natureMask(gpu as never, res.masks, GLACIER_MASKS[0], src.size, 'terrain-glacier');
      gpu.recycle({ texture: res.masks.texture });
    }
    return out as never;
  },
});
