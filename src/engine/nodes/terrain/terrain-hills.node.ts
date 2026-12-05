import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_HEAVY, TERRAIN_MOVE_PARAMS, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, TERRAIN_SEED_PARAM, terrainLayers, terrainPass, terrainSizeOn, withPreview } from '../../lib/terrain';
import { seedOffset } from '../../lib/terrain-seed';

/** Hills: soft rolling land. */
export default defineNode({
  id: 'terrain-hills',
  title: 'Hills',
  category: 'terrain',
  description: 'Soft rolling hills and meadows. Add it and you see the land from above; wire it into Terrain 3D to see it in 3D.',
  guide: {
    does: 'Makes gentle rolling countryside: round hills, soft dips, no sharp rock.',
    steps: [
      'Add it. The viewer shows the hills from above.',
      'Wire Terrain into a Terrain 3D node to see them in 3D.',
      'Change Seed for other hills, Hill size for wider or tighter hills, Roughness for bumpier ground.',
      'Tip: Hills are a good base under Mountains or a Terrain Shape.',
    ],
    seeAlso: ['terrain-3d', 'terrain-mountains', 'terrain-dunes'],
  },
  keywords: ['terrain', 'hills', 'hill', 'rolling', 'meadow', 'countryside', 'landscape', 'height map', 'heightmap', 'land', 'soft', 'generate', 'noise'],
  inputs: {},
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['hillSize', 'seed'],
  params: {
    hillSize: { type: 'number', default: 1, min: 0.2, max: 5, step: 0.01, scrubSpan: 2, label: 'Hill size', hint: 'How wide the hills are. 1 = about four hills across the land.' },
    roughness: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Roughness', hint: '0 = smooth as a blanket, 1 = lumpy ground.' },
    ...TERRAIN_SEED_PARAM,
    ...TERRAIN_MOVE_PARAMS,
    ...TERRAIN_DETAIL_PARAM,
  },
  heavy: TERRAIN_HEAVY,
  summary: (p) => `Hills · seed ${p.seed} · ${p.detail} px`,
  render(ctx) {
    const p = ctx.params;
    const size = terrainSizeOn(ctx.gpu, p.detail);
    const terrain = terrainPass(ctx, {
      label: 'terrain-hills',
      size,
      region: { x: p.moveX as number, y: p.moveY as number, extent: 1 },
      uniforms: (sz) => ({
        scale: 3 / Math.max(0.05, p.hillSize as number),
        gain: 0.25 + 0.3 * (p.roughness as number),
        seed: seedOffset(p.seed),
        layers: terrainLayers(sz),
      }),
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let p = twarp(tworld(uv) * u.scale + u.seed, 0.25);
  let n = tlayers(p, i32(u.layers), u.gain);
  // a soft S-curve keeps the tops round and the dips gentle
  let k = clamp(n * 0.9 + 0.5, 0.0, 1.0);
  return k * k * (3.0 - 2.0 * k) * 0.45 + 0.05;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
