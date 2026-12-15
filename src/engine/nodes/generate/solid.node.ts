import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';

export default defineNode({
  id: 'solid',
  title: 'Solid Color',
  category: 'generate',
  description: 'Folded into the Color node: Color now fills the frame when you plug it into a picture input. This one stays so older projects look the same. It can still take its size from a picture.',
  hidden: true,
  guide: {
    does: 'Folded into the Color node: Color now fills the frame when you plug it into a picture input. This one stays so older projects look the same. It can still take its size from a picture.',
    steps: [
      'It already works on its own. To feed it, wire a picture into Size from.',
      'Change Color in the panel until it looks right.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
  },
  keywords: ['color', 'colour', 'fill', 'flat', 'background', 'Solid'],
  inputs: { size: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    color: { type: 'color', perPixel: true, default: [0.18, 0.2, 0.28, 1], label: 'Color' },
  },
  summary: (p) => `RGBA ${p.color.map((v) => Math.round(v * 255)).join(', ')}`,
  render(ctx) {
    const cs = colorSources(ctx, ['color']);
    const image = ctx.gpu.pass({
      label: 'solid',
      size: ctx.in.size ?? ctx.canvas,
      textures: cs.textures,
      uniforms: cs.uniforms,
      wgsl: cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f { return premul(color_at(uv)); }`,
    });
    return { image };
  },
});
