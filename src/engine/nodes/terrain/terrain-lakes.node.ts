import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, terrainSeamlessWarning } from '../../lib/terrain';
import { LAKE_MASKS, lakesTerrain, natureMask, naturePreview } from '../../lib/terrain-nature';
import { SEAMLESS_PARAM, SEAMLESS_STEP, natureSim } from '../../lib/terrain-nature-node';

const showSurface = (p: Record<string, unknown>) => p.__advanced === true;

/**
 * Lakes: every hollow fills with water up to the lowest point of its rim.
 */
export default defineNode({
  id: 'terrain-lakes',
  title: 'Lakes',
  category: 'terrain',
  description: 'Finds every hollow in the land and fills it with water up to the lowest point of its rim, like rain filling the valleys. Gives you a picture of where the lakes are.',
  guide: {
    does: 'Fills every basin of the land with a flat lake, up to where it would spill over. The land itself is not changed.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the lakes in blue.',
      'Smallest lake: raise it to ignore little puddles and keep only the real lakes (judged by how deep the lake gets). Fill amount: 1 fills each lake to the brim, lower leaves it part empty.',
      'To see the lakes in 3D, wire Lakes (a mask, white where the water is) into a colour node such as Terrain Colors’ River mask. Terrain 3D’s Water takes one flat sea level only, so it cannot show lakes at different heights. Under Advanced, Lake surface is the land with the lakes filled flat: wire it into Terrain 3D to see flat lake tops.',
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to fill, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-coastline', 'land-colors', 'terrain-rivers', 'terrain-3d'],
  },
  keywords: ['terrain', 'lake', 'lakes', 'pond', 'fill', 'basin', 'hollow', 'water', 'flood', 'reservoir', 'tarn', 'valley'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    ...TERRAIN_OUTPUTS,
    lakes: { type: 'mask', label: 'Lakes' },
    surface: { type: 'terrain', label: 'Lake surface', visibleIf: showSurface },
  },
  optionalOutputs: ['preview', 'lakes', 'surface'],
  previewOutput: 'preview',
  defaultPins: ['smallest', 'fill'],
  params: {
    smallest: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Smallest lake', hint: 'Hollows whose deepest point is shallower than this stay dry. 0 = every dent fills, 1 = only the deepest lakes.' },
    fill: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Fill amount', hint: '1 = every lake is full to the lowest point of its rim. Lower leaves the lakes part empty.' },
    rounds: { type: 'number', default: 12, min: 4, max: 40, step: 1, integer: true, label: 'Quality', advanced: true, hint: 'How many passes the filling makes over the land. Raise it if a lake looks cut off or tilted; 12 is enough for most land.' },
    ...SEAMLESS_PARAM,
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in.
    liveWarning: (p) => terrainSeamlessWarning(p),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to fill its hollows' : `Lakes · smallest ${p.smallest} · filled ${Math.round((p.fill as number) * 100)}%${p.seamless ? ' · seamless edges' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const wantPreview = ctx.wants('preview');
    const res = natureSim(gpu, src, {
      seamless: p.seamless === true,
      masks: true,
      run: (s, w, masks) =>
        lakesTerrain(gpu, s, w.region.extent, { fill: p.fill as number, smallest: 0.002 + 0.05 * (p.smallest as number), rounds: p.rounds as number }, masks),
    });
    // the land is untouched: the input passes through; the sim's own terrain is the lake surface
    const out: Record<string, unknown> = { terrain: src };
    if (ctx.wants('surface')) out.surface = res.terrain;
    if (wantPreview) out.preview = naturePreview(gpu as never, res.terrain, res.masks, [{ mask: 0, color: [0.14, 0.42, 0.7], water: true }]);
    if (res.masks) {
      if (ctx.wants('lakes')) out.lakes = natureMask(gpu as never, res.masks, LAKE_MASKS[0], src.size, 'terrain-lakes');
      gpu.recycle({ texture: res.masks.texture });
    }
    if (!ctx.wants('surface')) gpu.recycle({ texture: res.terrain.texture });
    return out as never;
  },
});
