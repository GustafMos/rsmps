import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';

const MODES = { fill: 0, ink: 1, swap: 2, duotone: 3 } as const;

export default defineNode({
  id: 'recolor',
  title: 'Recolor',
  category: 'color',
  description:
    'Replaces colors outright. Fill turns everything into one color and keeps the shape (a black logo becomes white). Ink is for artwork without transparency: it treats the paper color as background and recolors the ink. Swap replaces one picked color by another. Duotone maps dark to one color and light to another.',
  guide: {
    does: 'Replaces colors outright. Fill turns everything into one color and keeps the shape (a black logo becomes white).',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Mode, Color and Ink becomes in the panel until it looks right. Color: Every pixel takes this color; the picture’s own transparency is kept. Wire a picture to paint it pixel by pixel.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['gradient-map', 'tint', 'white-balance'],
  },
  keywords: ['recolor', 'recolour', 'colorize', 'fill', 'logo', 'white', 'black', 'replace color', 'replace color', 'silhouette', 'tint', 'swap', 'invert logo', 'one color', 'duotone', 'paper', 'knockout', 'key'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    mode: {
      type: 'enum',
      default: 'fill',
      label: 'Mode',
      options: [
        { value: 'fill', label: 'Fill' },
        { value: 'ink', label: 'Ink on paper' },
        { value: 'swap', label: 'Swap color' },
        { value: 'duotone', label: 'Duotone' },
      ],
    },
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Color', perPixel: true, hint: 'Every pixel takes this color; the picture’s own transparency is kept. Wire a picture to paint it pixel by pixel.', visibleIf: (p) => p.mode === 'fill' },
    ink: { type: 'color', default: [1, 1, 1, 1], label: 'Ink becomes', hint: 'The color the drawn parts (everything that is not paper) are painted with.', perPixel: true, visibleIf: (p) => p.mode === 'ink' },
    paper: { type: 'color', default: [1, 1, 1, 1], label: 'Paper color', hint: 'The background color of the artwork (usually white).', perPixel: true, visibleIf: (p) => p.mode === 'ink' },
    transparentPaper: { type: 'bool', default: true, label: 'Clear paper', hint: 'The paper becomes transparent.', visibleIf: (p) => p.mode === 'ink' },
    paperFill: { advanced: true, type: 'color', default: [0, 0, 0, 1], label: 'Paper becomes', perPixel: true, visibleIf: (p) => p.mode === 'ink' && p.transparentPaper === false },
    paperTolerance: { advanced: true, type: 'number', default: 0.05, min: 0, max: 1, step: 0.01, label: 'Paper tolerance', hint: 'How far from the paper color still counts as pure paper (0..1).', visibleIf: (p) => p.mode === 'ink' },
    paperSoftness: { advanced: true, type: 'number', default: 0.9, min: 0.01, max: 1, step: 0.01, label: 'Edge softness', hint: 'Width of the ramp from paper to ink. High keeps anti-aliased edges smooth; low makes a hard cut-out.', visibleIf: (p) => p.mode === 'ink' },
    from: { type: 'color', default: [0, 0, 0, 1], label: 'Replace this color', perPixel: true, hint: 'Wire a picture to look for a different color at every pixel. Less opacity makes the search weaker.', visibleIf: (p) => p.mode === 'swap' },
    to: { type: 'color', default: [1, 1, 1, 1], label: 'With this color', perPixel: true, visibleIf: (p) => p.mode === 'swap' },
    tolerance: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Tolerance', hint: 'How different from the picked color a pixel may be and still be replaced fully.', visibleIf: (p) => p.mode === 'swap' },
    softness: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: 'Softness', hint: 'Extra range over which the replacement fades out.', visibleIf: (p) => p.mode === 'swap' },
    dark: { type: 'color', default: [0.05, 0.05, 0.2, 1], label: 'Shadow color', aka: ['Dark becomes'], perPixel: true, visibleIf: (p) => p.mode === 'duotone' },
    light: { type: 'color', default: [1, 0.9, 0.7, 1], label: 'Highlight color', aka: ['Light becomes'], perPixel: true, visibleIf: (p) => p.mode === 'duotone' },
  },
  summary: (p) => (p.mode === 'fill' ? 'fill one color' : p.mode === 'ink' ? `ink on paper${p.transparentPaper ? ' · transparent' : ''}` : p.mode === 'swap' ? 'swap a color' : 'duotone'),
  render(ctx) {
    const p = ctx.params;
    const cs = colorSources(ctx, ['color', 'ink', 'paper', 'paperFill', 'from', 'to', 'dark', 'light']);
    const image = ctx.gpu.pass({
      label: 'recolor',
      size: ctx.in.image,
      textures: { src: ctx.in.image, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        mode: MODES[p.mode as keyof typeof MODES] ?? 0,
        cutout: p.transparentPaper,
        pTol: p.paperTolerance,
        pSoft: p.paperSoftness,
        tol: p.tolerance,
        soft: p.softness,
      },
      wgsl: cs.wgsl + /* wgsl */ `
// distance between two sRGB colours, 0 (same) .. 1 (black vs white)
fn colDist(a: vec3f, b: vec3f) -> f32 { return distance(a, b) * 0.57735027; }

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  let m = i32(u.mode + 0.5);
  if (m == 0) {
    return premul(vec4f(color_at(uv).rgb, s.a * color_at(uv).a));
  }
  if (m == 1) {
    // how far this pixel is from the paper = how much ink there is
    let k = saturate1((colDist(s.rgb, paper_at(uv).rgb) - u.pTol) / max(u.pSoft, 0.0001));
    if (u.cutout > 0.5) { return premul(vec4f(ink_at(uv).rgb, s.a * k * ink_at(uv).a)); }
    return premul(vec4f(mix(paperFill_at(uv).rgb, ink_at(uv).rgb, k), s.a));
  }
  if (m == 2) {
    let fc = from_at(uv);
    let tc = to_at(uv);
    let w = (1.0 - smoothstep(u.tol, u.tol + max(u.soft, 0.0001), colDist(s.rgb, fc.rgb))) * fc.a * tc.a;
    return premul(vec4f(mix(s.rgb, tc.rgb, w), s.a));
  }
  let l = saturate1(luma(s.rgb));
  let dk = dark_at(uv);
  let lt = light_at(uv);
  return premul(vec4f(mix(s.rgb, mix(dk.rgb, lt.rgb, l), mix(dk.a, lt.a, l)), s.a));
}`,
    });
    return { image };
  },
});
