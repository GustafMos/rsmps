import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, terrainPass, terrainSize, terrainTex, withPreview } from '../../lib/terrain';

/** Picture to Terrain: brightness becomes height, so any picture, painting or height map image becomes land. */
export default defineNode({
  id: 'picture-to-terrain',
  title: 'Picture to Terrain',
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
  keywords: ['terrain', 'picture', 'image', 'height map', 'heightmap', 'displacement', 'paint', 'map', 'import', 'brightness', 'land', 'dem'],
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
  summary: (p, wired) => (wired && !wired.has('picture') ? 'Wire a picture in: bright = high' : `From picture${p.invert ? ' · inverted' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const size = terrainSize(p.detail);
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
  let q = vec2f(0.5) + (uv - vec2f(0.5)) * u.span;
  let c = unpremul(textureSampleLevel(pic, smp, q, 0.0));
  let v = luma(srgbToLinear(c.rgb));
  let h = pow(clamp(v, 0.0, 1.0), 1.0 / 2.2) * c.a;
  return select(h, 1.0 - h, u.invert > 0.5);
}`,
    });
    // smoothing in float precision, two directions, so 8-bit steps become ramps
    const radius = (p.smooth as number) * size / 48;
    if (radius > 0.3) {
      for (const dir of [[1, 0], [0, 1]] as const) {
        const prev = terrain;
        terrain = terrainPass(ctx, {
          label: 'picture-to-terrain-smooth',
          size,
          textures: { src: terrainTex(prev) },
          uniforms: { step: [dir[0] / size, dir[1] / size], radius },
          wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let n = 12;
  var sum = 0.0; var wsum = 0.0;
  for (var i = -n; i <= n; i++) {
    let x = f32(i) / f32(n) * u.radius * 2.0;
    let w = exp(-0.5 * (x / max(u.radius, 0.001)) * (x / max(u.radius, 0.001)));
    sum += textureSampleLevel(src, smp, uv + u.step * x, 0.0).r * w;
    wsum += w;
  }
  return sum / wsum;
}`,
        });
        if (prev !== terrain) ctx.gpu.recycle(prev);
      }
    }
    return withPreview(ctx, terrain);
  },
});
