import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_HEAVY, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, blurTerrain, terrainPass, terrainSizeOn, withPreview } from '../../lib/terrain';

/** Image to Terrain: brightness becomes height, so any picture, painting or height map image becomes land. */
export default defineNode({
  id: 'picture-to-terrain',
  title: 'Image to Terrain',
  category: 'terrain',
  description: 'Turns a picture into land: bright = high, dark = low. Paint a map, use a photo, or load a height map image.',
  guide: {
    does: 'Makes land from any picture. White parts become peaks, black parts become the lowest ground.',
    steps: [
      'Wire a picture (a painting, a photo, a gradient, a height map image) into Picture.',
      'Wire Terrain into Terrain 3D to see it as land.',
      'Raise Smooth if you see steps or noise; turn on Invert if high and low are the wrong way round.',
    ],
    needs: [{ input: 'picture', hint: 'The picture to turn into land: bright parts become high ground.' }],
    seeAlso: ['terrain-3d', 'terrain-mountains'],
  },
  keywords: ['terrain', 'picture', 'image', 'height map', 'heightmap', 'displacement', 'paint', 'map', 'import', 'brightness', 'land', 'dem', 'Picture to Terrain'],
  inputs: { picture: { type: 'image', required: true, label: 'Picture' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['smooth'],
  params: {
    fit: {
      type: 'enum',
      default: 'crop',
      label: 'Fit',
      hint: 'The land is square. Crop keeps the middle of a wide picture; Stretch squeezes all of it in.',
      options: [
        { value: 'crop', label: 'Crop to square' },
        { value: 'stretch', label: 'Stretch' },
      ],
    },
    invert: { type: 'bool', default: false, label: 'Invert', hint: 'Dark becomes high and bright becomes low.' },
    smooth: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Smooth', hint: 'Softens the land so the steps and grain of the picture do not show as stairs.' },
    ...TERRAIN_DETAIL_PARAM,
  },
  heavy: TERRAIN_HEAVY,
  summary: (p, wired) => (wired && !wired.has('picture') ? 'Wire a picture in: bright = high' : `From picture${p.invert ? ' · inverted' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const size = terrainSizeOn(ctx.gpu, p.detail);
    const pic = ctx.in.picture;
    const aspect = pic.width / Math.max(1, pic.height);
    // the square part of the picture that is used, as a uv rectangle
    const crop = p.fit === 'crop';
    const span: [number, number] = crop ? (aspect >= 1 ? [1 / aspect, 1] : [1, aspect]) : [1, 1];
    let terrain = terrainPass(ctx, {
      label: 'picture-to-terrain',
      size,
      textures: { pic },
      uniforms: { span, invert: p.invert === true },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  // the picture covers this node's own window; outside it the edge pixels continue (clamped sampler)
  let q = vec2f(0.5) + (fuv(uv) - vec2f(0.5)) * u.span;
  let c = unpremul(textureSampleLevel(pic, smp, q, 0.0));
  let v = luma(srgbToLinear(c.rgb));
  let h = pow(clamp(v, 0.0, 1.0), 1.0 / 2.2) * c.a;
  return select(h, 1.0 - h, u.invert > 0.5);
}`,
    });
    // smoothing in float precision, so 8-bit steps become ramps
    terrain = blurTerrain(ctx, terrain, ((p.smooth as number) * size) / 48);
    return withPreview(ctx, terrain);
  },
});
