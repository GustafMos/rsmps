import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';

export default defineNode({
  id: 'color-range',
  title: 'Color Range',
  category: 'mask',
  description: 'Selects pixels similar to one picked color using separate hue, saturation and value tolerances (a magic wand). For hard green-screen removal use Chroma Key; for explicit hue/saturation/lightness ranges use HSL Qualifier.',
  guide: {
    does: 'Selects pixels similar to one picked color using separate hue, saturation and value tolerances (a magic wand).',
    steps: [
      'Wire a picture into Image.',
      'Change Color, Hue tolerance and Sat tolerance in the panel until it does what you want. Color: Wire a picture to compare each pixel with the picture at the same spot.',
      'Use the Mask output: wire it into the Mask socket of an effect to limit where it works.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['hsl-qualifier', 'paint-mask'],
  },
  keywords: ['select', 'hue', 'saturation', 'pick', 'sample', 'similar', 'magic wand', 'color range', 'color range', 'Similar Color'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    color: { type: 'color', default: [0.9, 0.2, 0.2, 1], label: 'Color', perPixel: true, hint: 'Wire a picture to compare each pixel with the picture at the same spot.' },
    hue: { type: 'number', default: 20, min: 0, max: 180, step: 0.5, unit: 'deg', label: 'Hue tolerance' },
    saturation: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Sat tolerance' },
    value: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value tolerance' },
    softness: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Softness', hint: 'Fraction of each tolerance used as a soft falloff.' },
    invert: { type: 'bool', default: false, label: 'Invert' },
  },
  summary: (p) => `±${p.hue}°`,
  render(ctx) {
    const p = ctx.params;
    const cs = colorSources(ctx, ['color']);
    const mask = ctx.gpu.passMask({
      label: 'color-range',
      size: ctx.in.image,
      textures: { src: ctx.in.image, ...cs.textures },
      uniforms: { ...cs.uniforms, th: p.hue / 360, ts: p.saturation, tv: p.value, soft: Math.min(Math.max(p.softness, 0), 1), inv: p.invert },
      wgsl: cs.wgsl + /* wgsl */ `
fn fall(d: f32, tol: f32) -> f32 {
  let t = max(tol, 1e-4);
  return 1.0 - smoothstep(t * (1.0 - u.soft), t * (1.0 + u.soft) + 1e-4, d);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  let h = rgbToHsv(c.rgb);
  let k = rgbToHsv(color_at(uv).rgb);
  var dh = abs(h.x - k.x);
  dh = min(dh, 1.0 - dh);
  // Hue is meaningless for greys: fade the hue test out as saturation drops.
  let hueFactor = smoothstep(0.03, 0.15, min(h.y, k.y));
  let mh = mix(1.0, fall(dh, u.th), hueFactor);
  var m = mh * fall(abs(h.y - k.y), u.ts) * fall(abs(h.z - k.z), u.tv);
  if (u.inv > 0.5) { m = 1.0 - m; }
  return vec4f(vec3f(m * c.a), 1.0);
}`,
    });
    return { mask };
  },
});
