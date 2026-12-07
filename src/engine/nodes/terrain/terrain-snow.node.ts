import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, terrainSeamlessWarning } from '../../lib/terrain';
import { SNOW_MASKS, naturePreview, natureMask, snowTerrain, stepsFor } from '../../lib/terrain-nature';
import { SEAMLESS_PARAM, SEAMLESS_STEP, natureSim } from '../../lib/terrain-nature-node';



/**
 * Snow: snow falls above a line, more on flat ground and on the side away from the sun, slides off slopes too steep to hold it and gathers in hollows.
 */
export default defineNode({
  id: 'terrain-snow',
  title: 'Snow',
  category: 'terrain',
  description: 'Covers the high ground with snow. Snow lies deep on flat ground and in hollows, thin on the sunny side, and slides off slopes that are too steep, so rock faces stay bare.',
  guide: {
    does: 'Lays a blanket of snow over the land above a snow line. It stays on gentle ground and collects in hollows, and slips off steep rock.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the land with its snow.',
      'Move Snow line down for a winter land, up for snow only on the highest peaks. Snow depth sets how much falls. Sun direction sets which side stays shady and gets more snow.',
      'Wire Terrain into Terrain 3D to see it in 3D. Wire Snow (a mask, white where snow lies) into a colour or paint node to make the snow white. Under Advanced: how steep a slope may be before the snow slides off, and how much more lands on flat ground and on the shaded side.',
      'Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to cover, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-glacier', 'land-colors', 'terrain-3d'],
  },
  keywords: ['terrain', 'snow', 'winter', 'snowfall', 'snow line', 'avalanche', 'drift', 'cold', 'ice', 'white', 'mountain', 'peaks', 'alpine'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    ...TERRAIN_OUTPUTS,
    snow: { type: 'mask', label: 'Snow' },
  },
  optionalOutputs: ['preview', 'snow'],
  previewOutput: 'preview',
  defaultPins: ['line', 'depth', 'sun'],
  params: {
    line: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Snow line', hint: 'How high the snow starts. 0 = snow almost everywhere, 1 = only on the very highest peaks.' },
    depth: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Snow depth', hint: 'How much snow falls. 0 = none, 1 = a thick blanket that softens the shapes.' },
    sun: { type: 'number', default: 315, min: 0, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Sun direction', hint: 'Which way the sun is, seen from above: 0 = the far edge, 90 = the right edge, 180 = the near edge. More snow stays on the side away from the sun.' },
    hold: { type: 'number', default: 40, min: 10, max: 80, step: 1, unit: 'deg', label: 'Steepest slope', advanced: true, hint: 'Snow slides off ground steeper than this. Powder snow holds about 40°; lower makes more bare rock.' },
    flat: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Flat ground', advanced: true, hint: '0 = the same snow everywhere, 1 = flat ground gets much more than slopes.' },
    shade: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Shaded side', advanced: true, hint: '0 = the sun makes no difference, 1 = the side away from the sun gets much more snow.' },
    ...SEAMLESS_PARAM,
  },
  heavy: {
    // No detail setting to raise: its size comes from the terrain wired in.
    liveWarning: (p) => terrainSeamlessWarning(p),
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to cover it with snow' : `Snow above ${Math.round((p.line as number) * 100)}% height · depth ${p.depth}${p.seamless ? ' · seamless edges' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const gpu = ctx.gpu;
    const a = (((p.sun as number) * Math.PI) / 180);
    const wantPreview = ctx.wants('preview');
    const wantMask = ctx.wants('snow');
    const res = natureSim(gpu, src, {
      seamless: p.seamless === true,
      masks: wantPreview || wantMask,
      run: (s, w, masks) =>
        snowTerrain(gpu, s, w.region.extent, {
          line: 0.2 + 0.7 * (p.line as number),
          band: 0.05,
          depth: 0.005 + 0.07 * (p.depth as number),
          sun: [Math.sin(a), -Math.cos(a)],
          flatBias: p.flat as number,
          shade: p.shade as number,
          hold: Math.tan(((p.hold as number) * Math.PI) / 180),
          steps: stepsFor(70, s.size, w.region.extent),
        }, masks),
    });
    const out: Record<string, unknown> = { terrain: res.terrain };
    if (wantPreview) out.preview = naturePreview(gpu as never, res.terrain, res.masks, [{ mask: 0, color: [0.96, 0.98, 1.0] }]);
    if (res.masks) {
      if (wantMask) out.snow = natureMask(gpu as never, res.masks, SNOW_MASKS[0], src.size, 'terrain-snow');
      gpu.recycle({ texture: res.masks.texture });
    }
    return out as never;
  },
});
