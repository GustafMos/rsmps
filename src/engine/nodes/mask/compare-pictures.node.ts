import { defineNode } from '../../define';

const TESTS = [
  { value: 'brighter', label: 'Brighter than B' },
  { value: 'darker', label: 'Darker than B' },
  { value: 'same', label: 'About the same as B' },
] as const;

/** Image Compare: a mask of where picture A is brighter than, darker than or about the same as picture B (or a number). */
export default defineNode({
  id: 'compare-pictures',
  title: 'Image Compare',
  category: 'mask',
  description: 'Makes a mask of where one picture is brighter than, darker than or about the same as another picture, or a number.',
  guide: {
    does: 'Makes a mask of where picture A is brighter than, darker than or about the same as picture B, or a number.',
    steps: [
      'Wire a picture into A. The bright half already shows as a mask.',
      'Wire a second picture into B, or leave B empty and set B value.',
      'Pick what to look for in Test, and add Softness if you like.',
      'Wire the Mask output into the Mask socket of an effect to limit where it works.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture into A.' }],
    seeAlso: ['picture-math', 'image-to-mask', 'mask-levels'],
  },
  keywords: ['compare', 'brighter', 'darker', 'difference', 'threshold', 'same', 'matte', 'compare pictures', 'where is it brighter', 'where is it darker'],
  inputs: {
    image: { type: 'image', required: true, label: 'A' },
    b: { type: 'image', label: 'B' },
  },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    test: { type: 'enum', default: 'brighter', options: TESTS, label: 'Test', aka: ['Where A is'] },
    value: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'B value', hint: 'Used when nothing is wired into B.' },
    tolerance: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Tolerance', aka: ['How close'], hint: 'How far apart two brightnesses may be and still count as the same.', visibleIf: (p) => p.test === 'same' },
    soft: { type: 'number', default: 0.02, min: 0, max: 0.5, step: 0.01, label: 'Softness', aka: ['Soft edge'] },
  },
  summary: (p, wired) => {
    const b = wired?.has('b') ? 'B' : String(Math.round(p.value * 100) / 100);
    return p.test === 'darker' ? `Where A is darker than ${b}` : p.test === 'same' ? `Where A is about the same as ${b}` : `Where A is brighter than ${b}`;
  },
  render(ctx) {
    const p = ctx.params;
    const { image, b } = ctx.in;
    const mask = ctx.gpu.passMask({
      label: 'compare-pictures',
      size: image,
      textures: { texA: image, texB: b ?? image },
      uniforms: { test: TESTS.findIndex((t) => t.value === p.test), value: p.value, hasB: !!b, tol: p.tolerance, soft: p.soft },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = luma(unpremul(textureSampleLevel(texA, smp, uv, 0.0)).rgb);
  var b = u.value;
  if (u.hasB > 0.5) { b = luma(unpremul(textureSampleLevel(texB, smp, uv, 0.0)).rgb); }
  let h = max(u.soft, 0.0005);
  let t = i32(u.test);
  var v: f32;
  if (t == 0) { v = smoothstep(b - h, b + h, a); }
  else if (t == 1) { v = 1.0 - smoothstep(b - h, b + h, a); }
  else { v = 1.0 - smoothstep(u.tol - h, u.tol + h, abs(a - b)); }
  return vec4f(v, v, v, 1.0);
}`,
    });
    return { mask };
  },
});
