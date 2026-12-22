import { defineNode } from '../../define';
import { paletteTexture } from '../../lib/fx-util';
import { BLEND_THROUGH_MODES, BLEND_THROUGH_PARAM, PICTURE_FIT_PARAM, STOP_PICTURE_MAX, STOP_SOCKETS, stopPictureInputs, stopPlan, stopSummaryNote } from '../../lib/stop-pictures';

export default defineNode({
  id: 'gradient-map',
  title: 'Gradient Map',
  category: 'color',
  description: 'Recolors the image by mapping its brightness through a palette: darkest pixels take the first color, brightest the last.',
  guide: {
    does: 'Recolors the image by mapping its brightness through a palette: darkest pixels take the first color, brightest the last.',
    steps: [
      'Wire a picture into Image.',
      `To fill a brightness range with a picture instead of a color, drag a wire onto the dot at the left of that color's row. Up to ${STOP_PICTURE_MAX} colors can be pictures.`,
      'Change Gradient, Posterize and Reverse in the panel until it looks right. Gradient: Dark to light.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['recolor'],
  },
  keywords: ['duotone', 'tritone', 'palette', 'recolor', 'false color', 'heatmap'],
  inputs: { image: { type: 'image', required: true, label: 'Image' }, ...stopPictureInputs('palette') },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    palette: {
      type: 'palette',
      default: [
        [0.05, 0.02, 0.18],
        [0.62, 0.12, 0.38],
        [0.98, 0.62, 0.22],
        [1, 0.96, 0.82],
      ],
      label: 'Gradient',
      hint: `Dark to light. Wire a picture into the dot on a color's row to show it in that brightness range instead of the color (up to ${STOP_PICTURE_MAX}).`,
      stopSockets: STOP_SOCKETS,
    },
    stepped: { type: 'bool', default: false, label: 'Posterize', aka: ['Hard steps'] },
    reverse: { type: 'bool', default: false, label: 'Reverse' },
    blend: { ...BLEND_THROUGH_PARAM, visibleIf: (p) => p.stepped === false },
    pictureFit: { ...PICTURE_FIT_PARAM },
  },
  summary: (p, wired) => {
    const note = stopSummaryNote(p.palette, wired);
    return `${p.palette.length} colors${p.stepped ? ' · steps' : ''}${note ? ` · ${note}` : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    if (p.palette.length === 0) return { image: ctx.in.image };
    const plan = stopPlan(p.palette, ctx.in, ctx.gpu, ctx.in.image, p.pictureFit);
    const image = ctx.gpu.pass({
      label: 'gradient-map',
      size: ctx.in.image,
      textures: { src: ctx.in.image, pal: paletteTexture(ctx.gpu, p.palette), ...plan.textures },
      uniforms: { n: p.palette.length, palN: p.palette.length, stepped: p.stepped, reverse: p.reverse, blendMode: Math.max(0, BLEND_THROUGH_MODES.indexOf(p.blend as (typeof BLEND_THROUGH_MODES)[number])), usea: plan.wired.length > 0 },
      wgsl: /* wgsl */ `${plan.wgsl}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  var l = saturate1(luma(s.rgb));
  if (u.reverse > 0.5) { l = 1.0 - l; }
  let n = i32(u.n + 0.5);
  var c: vec4f;
  if (u.stepped > 0.5) {
    c = stopAt(min(i32(floor(l * u.n)), n - 1), uv);
  } else {
    let t = l * f32(n - 1);
    let i0 = min(i32(floor(t)), max(n - 2, 0));
    let i1 = min(i0 + 1, n - 1);
    c = stopBlend(stopAt(i0, uv), stopAt(i1, uv), t - f32(i0), px);
  }
  // a color stop's own opacity was never used here; only picture stops bring their see-through parts
  let a = select(1.0, c.a, u.usea > 0.5);
  return premul(vec4f(clamp(c.rgb, vec3f(0.0), vec3f(1.0)), s.a * a));
}`,
    });
    plan.release();
    return { image };
  },
});
