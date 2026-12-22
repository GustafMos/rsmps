import { defineNode } from '../../define';

const OPS = [
  { value: 'cut', label: 'Subtract' },
  { value: 'join', label: 'Union' },
  { value: 'overlap', label: 'Intersect' },
  { value: 'exclude', label: 'Exclude' },
] as const;

/**
 * Combine Shapes: boolean operations on any two images, judged by where each image is see-through. Images are premultiplied in this
 * engine, so every operation is a plain weighted sum of A and B (no un-multiplying needed).
 */
export default defineNode({
  id: 'combine-shapes',
  title: 'Combine Shapes',
  category: 'composite',
  description: 'Cuts one shape out of another, joins them, or keeps only where they overlap. Works on any two images by their transparency: two Shape nodes, text, a cutout. The second image is resampled to the size of the first.',
  keywords: ['boolean', 'cut', 'subtract', 'union', 'intersect', 'combine', 'hole', 'csg', 'shape', 'punch', 'knock out', 'overlap', 'xor'],
  guide: {
    does: 'Cuts a second shape out of the first, joins them, or keeps only where they overlap. Works on any images by where they are see-through.',
    steps: [
      'Wire the shape you want to keep into Shape.',
      'Wire the second shape, text or cutout into Cut with / join.',
      'Pick Subtract, Union, Intersect or Exclude.',
    ],
    needs: [{ input: 'a', hint: 'The shape (or any image with see-through parts) to start from.' }],
    seeAlso: ['shape', 'mask-combine', 'sdf-combine'],
  },
  inputs: {
    a: { type: 'image', required: true, label: 'Shape' },
    b: { type: 'image', label: 'Cut with / join' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    op: { aka: ['What to do', 'Cut out', 'Join', 'Keep overlap', 'Keep non-overlap'], type: 'enum', default: 'cut', options: OPS, label: 'Operation', hint: 'Judged by where each image is solid or see-through (transparency).' },
  },
  titleSuffix: (p) => OPS.find((o) => o.value === p.op)?.label ?? null,
  summary: (p, wired) => {
    if (wired && !wired.has('a')) return 'wire a shape into Shape';
    if (wired && !wired.has('b')) return 'wire a second shape into Cut with';
    return { cut: 'second cut out of first', join: 'both joined', overlap: 'only the overlap', exclude: 'all but the overlap' }[p.op as string] ?? '';
  },
  render(ctx) {
    const { a, b } = ctx.in;
    if (!b) return { image: a };
    const image = ctx.gpu.pass({
      label: 'combine-shapes',
      size: a,
      textures: { a, b },
      uniforms: { op: OPS.findIndex((o) => o.value === ctx.params.op) },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let x = textureSampleLevel(a, smpNearest, uv, 0.0);
  let y = textureSampleLevel(b, smp, uv, 0.0);
  switch i32(u.op) {
    case 1 { return y + x * (1.0 - y.a); }
    case 2 { return x * y.a; }
    case 3 { return x * (1.0 - y.a) + y * (1.0 - x.a); }
    default { return x * (1.0 - y.a); }
  }
}`,
    });
    return { image };
  },
});
