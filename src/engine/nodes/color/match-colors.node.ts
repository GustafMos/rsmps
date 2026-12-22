import { defineNode } from '../../define';
import type { ImageValue, NodeGpu } from '../../types';

/** Side of the small grid each picture is reduced to before its averages are worked out. */
const GRID = 32;

/**
 * Reduce a picture to its average and spread in OKLab, weighted by how solid each pixel is (see-through pixels count for nothing).
 * Three small GPU passes in 16-bit float and no read-back: a grid of averages, a grid of averages of squares, then one 2x1 picture
 * whose left texel is the mean (L, a, b, solid share) and right texel the spread (L, a, b).
 */
function measure(gpu: NodeGpu, src: ImageValue): ImageValue {
  const common = /* wgsl */ `
fn lab_at(uv: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smp, uv, 0.0);
  if (s.a < 1e-4) { return vec4f(0.0); }
  let c = s.rgb / s.a;
  return vec4f(linearToOklab(srgbToLinear(clamp(c, vec3f(0.0), vec3f(1.0)))), s.a);
}`;
  const grid = (squares: boolean) =>
    gpu.pass({
      label: squares ? 'match-colors-squares' : 'match-colors-means',
      size: { width: GRID, height: GRID },
      textures: { src },
      format: 'rgba16float',
      wgsl:
        common +
        /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var sum = vec4f(0.0);
  let cell = 1.0 / u.size;
  for (var j = 0; j < 8; j++) {
    for (var i = 0; i < 8; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / 8.0 - 0.5;
      let l = lab_at(uv + o * cell);
      ${squares ? 'sum += vec4f(l.xyz * l.xyz * l.w, l.w);' : 'sum += vec4f(l.xyz * l.w, l.w);'}
    }
  }
  return sum / 64.0;
}`,
    });
  const means = grid(false);
  const squares = grid(true);
  const stats = gpu.pass({
    label: 'match-colors-stats',
    size: { width: 2, height: 1 },
    textures: { means, squares },
    format: 'rgba16float',
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var m = vec3f(0.0);
  var q = vec3f(0.0);
  var a = 0.0;
  for (var j = 0; j < ${GRID}; j++) {
    for (var i = 0; i < ${GRID}; i++) {
      let c = (vec2f(f32(i), f32(j)) + 0.5) / ${GRID}.0;
      let mm = textureSampleLevel(means, smpNearest, c, 0.0);
      let qq = textureSampleLevel(squares, smpNearest, c, 0.0);
      m += mm.xyz;
      q += qq.xyz;
      a += mm.w;
    }
  }
  if (a < 1e-3) { return vec4f(0.0); }
  let mean = m / a;
  if (px.x < 1.0) { return vec4f(mean, a / ${GRID * GRID}.0); }
  return vec4f(sqrt(max(q / a - mean * mean, vec3f(0.0))), 1.0);
}`,
  });
  gpu.recycle(means);
  gpu.recycle(squares);
  return stats;
}

/**
 * Color Match: moves the colors of a picture toward a reference picture. It measures the average color and the spread of both (in a
 * way that follows how the eye sees brightness and color) and shifts and stretches the picture so its numbers equal the reference's.
 * The classic "statistics transfer": no masks, no look-up tables.
 */
export default defineNode({
  id: 'match-colors',
  title: 'Color Match',
  category: 'color',
  description: 'Make a picture look like another: it takes on the overall brightness and colors of the reference picture.',
  guide: {
    does: 'Gives a picture the overall brightness and colors of another picture, so two shots look like they belong together.',
    steps: [
      'Wire the picture to fix into Image.',
      'Wire the picture to look like into Reference.',
      'Use Amount to blend: 0 is the original, 1 is a full match.',
      'Turn off Match brightness or Match color to take only one of the two.',
    ],
    needs: [
      { input: 'image', hint: 'Wire the picture to fix into Image.' },
      { input: 'reference', hint: 'Wire the picture to look like into Reference.' },
    ],
    seeAlso: ['color-wheels', 'white-balance', 'picture-math'],
  },
  keywords: ['match', 'shot match', 'reference', 'color transfer', 'look', 'grade', 'match colors', 'look like this', 'copy the colors', 'same look as'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    reference: { type: 'image', label: 'Reference' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    amount: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount', hint: '0 keeps the picture as it is, 1 matches the reference fully.' },
    brightness: { type: 'bool', default: true, label: 'Match brightness', hint: 'Make it as bright, and as contrasty, as the reference.' },
    color: { type: 'bool', default: true, label: 'Match color', hint: 'Give it the same overall tint and richness of color as the reference.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('reference')) return 'Wire the picture to look like into Reference';
    if (p.amount <= 0 || (!p.brightness && !p.color)) return 'Nothing is matched yet';
    const what = p.brightness && p.color ? 'brightness and color' : p.brightness ? 'brightness' : 'color';
    return `Matching ${what} to the reference${p.amount < 1 ? ` (${Math.round(p.amount * 100)}%)` : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const { image, reference } = ctx.in;
    if (!image) return { image: null };
    if (!reference || p.amount <= 0 || (!p.brightness && !p.color)) return { image };
    const from = measure(ctx.gpu, image);
    const to = measure(ctx.gpu, reference);
    const out = ctx.gpu.pass({
      label: 'match-colors',
      size: image,
      textures: { src: image, fromStats: from, toStats: to },
      uniforms: { amount: p.amount, useL: p.brightness, useC: p.color },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  if (s.a < 1e-5) { return s; }
  let rgb = clamp(s.rgb / s.a, vec3f(0.0), vec3f(1.0));
  let lab = linearToOklab(srgbToLinear(rgb));
  let fm = textureSampleLevel(fromStats, smpNearest, vec2f(0.25, 0.5), 0.0);
  let fs = textureSampleLevel(fromStats, smpNearest, vec2f(0.75, 0.5), 0.0);
  let tm = textureSampleLevel(toStats, smpNearest, vec2f(0.25, 0.5), 0.0);
  let ts = textureSampleLevel(toStats, smpNearest, vec2f(0.75, 0.5), 0.0);
  // a picture or a reference with nothing solid in it cannot be measured: leave it alone
  if (fm.w < 1e-4 || tm.w < 1e-4) { return s; }
  // a flat picture has no spread to stretch: only shift it
  var gain = select(vec3f(1.0), clamp(ts.xyz / max(fs.xyz, vec3f(1e-4)), vec3f(0.0), vec3f(4.0)), fs.xyz > vec3f(1e-3));
  let goal = (lab - fm.xyz) * gain + tm.xyz;
  var o = lab;
  if (u.useL > 0.5) { o.x = mix(lab.x, goal.x, u.amount); }
  if (u.useC > 0.5) { o.y = mix(lab.y, goal.y, u.amount); o.z = mix(lab.z, goal.z, u.amount); }
  let lin = oklabToLinear(vec3f(clamp(o.x, 0.0, 1.0), o.yz));
  return premul(vec4f(clamp(linearToSrgb(clamp(lin, vec3f(0.0), vec3f(1.0))), vec3f(0.0), vec3f(1.0)), s.a));
}`,
    });
    ctx.gpu.recycle(from);
    ctx.gpu.recycle(to);
    return { image: out };
  },
});
