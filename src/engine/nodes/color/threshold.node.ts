import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';

export default defineNode({
  id: 'threshold',
  title: 'Threshold',
  category: 'color',
  description: 'Turns the image into two tones depending on brightness, and also outputs the result as a mask. Give a tone a see-through color (lower its alpha) to keep only the other tone.',
  guide: {
    does: 'Turns the image into two tones depending on brightness, and also outputs the result as a mask. Give a tone a see-through color (lower its alpha) to keep only the other tone.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Threshold, Softness and Low color in the panel until it looks right. Softness: 0 = hard edge between the two tones.',
      'Its outputs are Image and Mask: wire the ones you need into the nodes that use them.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['film-stock', 'recolor'],
  },
  keywords: ['black and white', 'binary', 'cutoff', 'key', 'luma mask'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Mask' } },
  maskable: true,
  params: {
    level: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.005, label: 'Threshold', aka: ['Level'] },
    softness: { type: 'number', default: 0, min: 0, max: 0.5, step: 0.005, label: 'Softness', hint: '0 = hard edge between the two tones.' },
    dark: { type: 'color', default: [0, 0, 0, 1], label: 'Low color', aka: ['Dark color'], perPixel: true },
    light: { type: 'color', default: [1, 1, 1, 1], label: 'High color', aka: ['Light color'], perPixel: true },
  },
  summary: (p) => `Threshold ${p.level.toFixed(2)}`,
  render(ctx) {
    const p = ctx.params;
    const cs = colorSources(ctx, ['dark', 'light']);
    const body = cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  let l = luma(s.rgb);
  var v = step(u.level, l);
  if (u.soft > 0.0001) { v = smoothstep(u.level - u.soft, u.level + u.soft, l); }
  MODE
}`;
    const opts = { size: ctx.in.image, textures: { src: ctx.in.image, ...cs.textures }, uniforms: { ...cs.uniforms, level: p.level, soft: p.softness } };
    const image = ctx.gpu.pass({ ...opts, label: 'threshold', wgsl: body.replace('MODE', 'let dk = dark_at(uv); let lt = light_at(uv); return premul(vec4f(mix(dk.rgb, lt.rgb, v), s.a * mix(dk.a, lt.a, v)));') });
    const mask = ctx.gpu.passMask({ ...opts, label: 'threshold-mask', wgsl: body.replace('MODE', 'let m = v * s.a; return vec4f(m, m, m, 1.0);') });
    return { image, mask };
  },
});
