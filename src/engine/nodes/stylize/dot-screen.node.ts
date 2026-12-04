import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { gaussianBlur } from '../filter/blur.node';

export default defineNode({
  id: 'dot-screen',
  title: 'Dot Screen',
  category: 'stylize',
  description:
    'Shows the picture as a glowing grid of round dots on a dark screen, like an old display. Bright parts get bigger, brighter dots. Pick two or three colors and how much glow.',
  keywords: ['dots', 'led', 'matrix', 'display', 'pixel grid', 'halftone', 'glow', 'hud', 'sci-fi', 'cyan', 'monitor'],
  guide: {
    does: 'Turns the picture into rows of glowing dots, like a lit-up display panel.',
    steps: [
      'Wire a picture or clip into Image. It looks right straight away: dark blue screen, cyan dots.',
      'Change Dot spacing to make the grid coarser or finer.',
      'Change the three colors to recolor it (Screen is the dark background).',
      'Put Screen Frame after it for the corner brackets and labels.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to turn into dots.' }],
    seeAlso: ['screen-frame', 'halftone', 'bloom'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    spacing: { type: 'number', default: 8, min: 3, max: 60, softMax: 30, step: 0.5, unit: 'px', artPixel: true, label: 'Dot spacing', hint: 'Distance between dots: one dot per square cell of this size, counted from the top left corner. Small = fine grid, large = chunky. Wire Pixelate\'s Pixel size in, or pick it under Same pixel size as..., to line effects up.' },
    tones: {
      type: 'enum',
      default: 'three',
      label: 'Tones',
      options: [
        { value: 'two', label: 'Two tones' },
        { value: 'three', label: 'Three tones' },
        { value: 'smooth', label: 'Smooth' },
      ],
    },
    contrast: { type: 'number', default: 1.4, min: 0.3, max: 4, step: 0.01, label: 'Contrast', hint: 'Higher = more dots go dark or fully bright.' },
    glow: { type: 'number', default: 0.7, min: 0, max: 3, step: 0.01, label: 'Glow' },
    background: { type: 'color', default: [0.01, 0.035, 0.09, 1], label: 'Screen', perPixel: true },
    mid: { type: 'color', default: [0.1, 0.38, 0.95, 1], label: 'Mid dots', perPixel: true, visibleIf: (p) => p.tones !== 'two' },
    bright: { type: 'color', default: [0.5, 0.98, 1, 1], label: 'Bright dots', perPixel: true },
  },
  summary: (p) => `${p.spacing} px dots · ${p.tones === 'two' ? '2' : p.tones === 'three' ? '3' : 'smooth'} tones`,
  render(ctx) {
    const p = ctx.params;
    const spacing = Math.max(2, p.spacing);
    const cs = colorSources(ctx, ['mid', 'bright']);
    const csBg = colorSources(ctx, ['background']);
    const dots = ctx.gpu.pass({
      label: 'dot-screen-dots',
      size: ctx.in.image,
      textures: { src: ctx.in.image, ...cs.textures },
      uniforms: { ...cs.uniforms, cell: spacing, contrast: p.contrast, tones: p.tones === 'two' ? 0 : p.tones === 'three' ? 1 : 2 },
      wgsl: cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let idx = floor(px / u.cell);
  let c = (idx + 0.5) * u.cell;
  let h = u.cell * 0.25;
  var acc = textureSampleLevel(src, smp, c / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (c + vec2f(h, h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (c + vec2f(-h, h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (c + vec2f(h, -h)) / u.size, 0.0);
  acc += textureSampleLevel(src, smp, (c + vec2f(-h, -h)) / u.size, 0.0);
  let s = unpremul(acc / 5.0);
  let amt = clamp((luma(s.rgb) - 0.5) * u.contrast + 0.5, 0.0, 1.0) * s.a;
  let r = u.cell * (0.1 + 0.4 * amt);
  let d = length(px - c);
  let cov = clamp(r - d + 0.5, 0.0, 1.0) * smoothstep(0.05, 0.16, amt);
  var col = bright_at(uv).rgb;
  if (u.tones > 0.5) {
    var t = smoothstep(0.5, 0.62, amt);
    if (u.tones > 1.5) { t = smoothstep(0.1, 0.9, amt); }
    col = mix(mid_at(uv).rgb, bright_at(uv).rgb, t);
  }
  return vec4f(col * cov, cov);
}`,
    });
    const tight = gaussianBlur(ctx.gpu, dots, spacing * 0.9);
    const wide = gaussianBlur(ctx.gpu, dots, spacing * 3.5);
    const image = ctx.gpu.pass({
      label: 'dot-screen-final',
      size: ctx.in.image,
      textures: { src: ctx.in.image, dots, tight, wide, ...csBg.textures },
      uniforms: { ...csBg.uniforms, glow: p.glow },
      wgsl: csBg.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(src, smpNearest, uv, 0.0).a;
  let d = textureSampleLevel(dots, smpNearest, uv, 0.0);
  let g = (textureSampleLevel(tight, smp, uv, 0.0) * 0.55 + textureSampleLevel(wide, smp, uv, 0.0) * 0.9) * u.glow;
  let rgb = background_at(uv).rgb + d.rgb + g.rgb;
  return premul(vec4f(min(rgb, vec3f(1.0)), a));
}`,
    });
    return { image };
  },
});
