import { defineNode } from '../../define';
import { TERRAIN_SPLIT_WGSL, terrainTex } from '../../lib/terrain';

/** Height Map Picture: the terrain as a black-and-white picture, to save or to use in other programs. */
export default defineNode({
  id: 'terrain-height-map',
  title: 'Height Map Picture',
  category: 'terrain',
  description: 'The terrain as a black-and-white picture (black = lowest, white = highest), to export or to use in other 3D programs and game engines.',
  guide: {
    does: 'Turns the land into a grey picture of its heights that you can export like any other picture.',
    steps: [
      'Wire a terrain into Terrain. The viewer shows the height picture.',
      'Wire Picture into an Output to save it. Lowest and Highest set which heights become black and white.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to turn into a picture.' }],
    seeAlso: ['picture-to-terrain', 'terrain-3d'],
  },
  keywords: ['terrain', 'height map', 'heightmap', 'export', 'picture', 'image', 'grayscale', 'displacement', 'blender', 'unreal', 'unity', 'game'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: { image: { type: 'image', label: 'Picture' } },
  defaultPins: [],
  params: {
    low: { type: 'number', default: 0, min: -1, max: 2, step: 0.01, label: 'Lowest', hint: 'This height and below is black.' },
    high: { type: 'number', default: 1, min: -1, max: 2, step: 0.01, label: 'Highest', hint: 'This height and above is white.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to get its picture' : 'Black = low, white = high'),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const image = ctx.gpu.pass({
      label: 'terrain-height-map',
      size: { width: src.size, height: src.size, unit: 1 },
      // half-float picture, so a 16-bit export keeps the precision of the split height
      format: 'rgba16float',
      textures: { src: terrainTex(src) },
      uniforms: { lo: p.low as number, hi: p.high as number },
      wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let h = th(textureSampleLevel(src, smpNearest, uv, 0.0));
  let v = clamp((h - u.lo) / max(u.hi - u.lo, 0.0001), 0.0, 1.0);
  return vec4f(vec3f(v), 1.0);
}`,
    });
    return { image };
  },
});
