import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_HEAVY, TERRAIN_MOVE_PARAMS, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, TERRAIN_SEED_PARAM, terrainLayers, terrainPass, terrainSizeOn, withPreview } from '../../lib/terrain';
import { seedOffset } from '../../lib/terrain-seed';

/** Mountains: a range of sharp-ridged peaks with valleys between them. */
export default defineNode({
  id: 'terrain-mountains',
  title: 'Mountains',
  category: 'terrain',
  description: 'A mountain range: sharp ridges, peaks and valleys. Add it and you see the land from above; wire it into Terrain 3D to see it in 3D.',
  guide: {
    does: 'Makes a whole mountain range out of nothing. It is the usual first node of a landscape.',
    steps: [
      'Add it. The viewer shows the range from above, lit from the top left.',
      'Wire Terrain into a Terrain 3D node to see it as a 3D landscape with grass, rock and snow.',
      'Change Seed for a different range, Mountain size for bigger or smaller peaks, Ridges for rounder or sharper crests.',
      'Use Move X and Move Y to slide along the range and find a nice spot.',
    ],
    seeAlso: ['terrain-3d', 'terrain-hills', 'terrain-shape'],
  },
  keywords: ['terrain', 'mountain', 'mountains', 'range', 'peak', 'alps', 'ridge', 'landscape', 'height map', 'heightmap', 'land', 'world', 'generate', 'noise'],
  inputs: {},
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['mountainSize', 'ridges', 'seed'],
  params: {
    mountainSize: { type: 'number', default: 1, min: 0.2, max: 5, step: 0.01, scrubSpan: 2, label: 'Mountain size', hint: 'How big the mountains are. 1 = about three big peaks across the land.' },
    ridges: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Ridges', hint: '0 = rounded old mountains, 1 = knife-edge crests.' },
    roughness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', hint: 'How much small rocky detail there is on the slopes.' },
    bend: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Bend', hint: 'Makes the ridges wind and curl instead of running straight.' },
    ...TERRAIN_SEED_PARAM,
    ...TERRAIN_MOVE_PARAMS,
    ...TERRAIN_DETAIL_PARAM,
  },
  heavy: TERRAIN_HEAVY,
  summary: (p) => `Mountains · seed ${p.seed} · ${p.detail} px`,
  render(ctx) {
    const p = ctx.params;
    const size = terrainSizeOn(ctx.gpu, p.detail);
    const terrain = terrainPass(ctx, {
      label: 'terrain-mountains',
      size,
      region: { x: p.moveX as number, y: p.moveY as number, extent: 1 },
      uniforms: (sz) => ({
        scale: 2.2 / Math.max(0.05, p.mountainSize as number),
        sharp: 1 + 2 * (p.ridges as number),
        rough: p.roughness as number,
        bend: 0.9 * (p.bend as number),
        seed: seedOffset(p.seed),
        layers: terrainLayers(sz),
      }),
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let p0 = tworld(uv) * u.scale + u.seed;
  let p = twarp(p0, u.bend);
  let layers = i32(u.layers);
  // the broad mass of the range: where it is high and where the wide valleys are
  let big = clamp(tlayers(p * 0.45 + vec2f(3.1, 7.7), 3, 0.45) * 0.7 + 0.62, 0.0, 1.0);
  let mass = big * big * (3.0 - 2.0 * big);
  // ridges sit on top of the mass, strongest where the land is high
  let r = tridges(p, layers, u.sharp);
  let fine = (tridges(p * 3.0 + vec2f(11.0, 3.0), max(layers - 2, 2), u.sharp) - 0.5) * u.rough * 0.25;
  return mass * 0.45 + r * (0.15 + 0.6 * mass) + fine * (0.3 + mass) - 0.08;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
