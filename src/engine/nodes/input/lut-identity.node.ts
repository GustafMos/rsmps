import { defineNode } from '../../define';

/**
 * The identity table of a 3D LUT as an exact-pixel strip (N slices side by side: x = red + blue * N, y = green). Never placed by the
 * user: "Export LUT" (lib/grade-lut.ts) wires it into a copy of the graph in front of a grade and reads the result back.
 */
export default defineNode({
  id: 'lut-identity',
  title: 'LUT Identity',
  category: 'input',
  hidden: true,
  description: 'Used by Export LUT: every color once, as a strip of small squares.',
  guide: {
    does: 'Used by Export LUT: every color once, as a strip of small squares.',
    steps: [
      'It already works on its own.',
      'Change Size in the panel to set the steps per color.',
      'Use the Image output: wire it into color nodes, then into Output to see the result.',
    ],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    size: { type: 'number', default: 33, min: 2, max: 65, step: 1, integer: true, label: 'Size' },
  },
  render(ctx) {
    const n = Math.round(ctx.params.size);
    const image = ctx.gpu.pass({
      label: 'lut-identity',
      size: { width: n * n, height: n },
      uniforms: { n },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let x = floor(px.x);
  let b = floor(x / u.n);
  return vec4f(vec3f(x - b * u.n, floor(px.y), b) / (u.n - 1.0), 1.0);
}`,
    });
    return { image };
  },
});
