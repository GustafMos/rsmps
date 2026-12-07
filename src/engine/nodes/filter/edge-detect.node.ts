import { defineNode } from '../../define';
import { SOBEL_WGSL } from '../../lib/fx-util';
import { colorSources } from '../../lib/color-source';

export default defineNode({
  id: 'edge-detect',
  title: 'Edge Detect',
  category: 'filter',
  description: 'Finds outlines where brightness or transparency changes sharply (Sobel). Also outputs the edges as a mask.',
  guide: {
    does: 'Finds outlines where brightness or transparency changes sharply (Sobel). Also outputs the edges as a mask.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Result, Strength and Threshold in the panel until it looks right. Threshold: Edges weaker than this are ignored.',
      'Its outputs are Image and Edges: wire the ones you need into the nodes that use them.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['line-art', 'line-modulation', 'depth-scan'],
  },
  keywords: ['sobel', 'outline', 'lines', 'contour', 'sketch', 'edges'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Edges' } },
  maskable: true,
  params: {
    look: {
      type: 'enum',
      default: 'on-black',
      label: 'Result',
      options: [
        { value: 'on-black', label: 'Lines on black' },
        { value: 'on-image', label: 'Lines over the image' },
        { value: 'lines-only', label: 'Lines only' },
      ],
    },
    strength: { type: 'number', default: 2, min: 0, max: 10, step: 0.05, label: 'Strength' },
    threshold: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.005, label: 'Threshold', hint: 'Edges weaker than this are ignored.' },
    thickness: { type: 'number', default: 1, min: 0.5, max: 12, step: 0.1, unit: 'px', label: 'Thickness' },
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Line color', perPixel: true },
  },
  summary: (p) => `Sobel · ${p.thickness} px`,
  render(ctx) {
    const p = ctx.params;
    const wgsl = (body: string) => /* wgsl */ `${SOBEL_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  let g = sobel2(src, uv, vec2f(u.thickness) / u.size);
  let e = smoothstep(u.threshold, u.threshold + 0.15, max(g.x, g.y) * u.strength);
  ${body}
}`;
    const opts = {
      size: ctx.in.image,
      textures: { src: ctx.in.image },
      uniforms: { strength: p.strength, threshold: p.threshold, thickness: p.thickness, look: ['on-black', 'on-image', 'lines-only'].indexOf(p.look) },
    };
    const cs = colorSources(ctx, ['color']);
    const image = ctx.gpu.pass({
      ...opts,
      textures: { ...opts.textures, ...cs.textures },
      uniforms: { ...opts.uniforms, ...cs.uniforms },
      label: 'edge-detect',
      wgsl: cs.wgsl + wgsl(`
  let lc = color_at(uv);
  let c = lc.rgb;
  if (u.look < 0.5) { return vec4f(c * e, 1.0); }
  if (u.look < 1.5) { return premul(vec4f(mix(unpremul(s).rgb, c, e * lc.a), s.a)); }
  return premul(vec4f(c, e * lc.a));`),
    });
    const mask = ctx.gpu.passMask({ ...opts, label: 'edge-mask', wgsl: wgsl('return vec4f(e, e, e, 1.0);') });
    return { image, mask };
  },
});
