import { defineNode } from '../../define';
import type { ImageValue } from '../../types';

export default defineNode({
  id: 'color',
  title: 'Color',
  category: 'generate',
  description: 'One color. Plug it into any color setting, or into a picture input to fill the frame with it.',
  keywords: ['constant', 'swatch', 'colour', 'rgb', 'solid', 'fill', 'flat', 'background', 'plain'],
  guide: {
    does: 'Holds one color. Use it as a color setting, or as a flat picture the size of the frame.',
    steps: [
      'Pick the color with the swatch.',
      'To use it as a background, drag from its Color dot onto any picture input (for example Blend or Merge). To match another picture\'s size, wire that picture into Size from and use the new Picture dot.',
      'To use it as a color setting, drag from its Color dot onto a color setting of another node, such as Fill color on Shape.',
      'Several nodes can share one Color: change it here and they all follow.',
    ],
    seeAlso: ['gradient', 'shape'],
  },
  inputs: { size: { type: 'image', label: 'Size from' } },
  // The sized picture only appears once a picture is wired into Size from (a plain Color dot still fills the project frame).
  outputs: {
    color: { type: 'color', label: 'Color' },
    image: { type: 'image', label: 'Picture', visibleIf: (p) => Array.isArray(p.__wired) && (p.__wired as string[]).includes('in:size') },
  },
  optionalOutputs: ['image'],
  params: {
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Color' },
  },
  summary: (p) => {
    const hex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
    return `#${hex(p.color[0])}${hex(p.color[1])}${hex(p.color[2])}${p.color[3] < 1 ? hex(p.color[3]) : ''}`;
  },
  render(ctx) {
    const out: { color: [number, number, number, number]; image?: ImageValue } = { color: ctx.params.color };
    if (ctx.in.size && ctx.wants('image')) {
      const c = ctx.params.color;
      out.image = ctx.gpu.pass({
        label: 'color-picture',
        size: ctx.in.size,
        uniforms: { c: [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 1] },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f { return premul(u.c); }`,
      });
    }
    return out;
  },
});
