import { defineNode } from '../../define';
import { gaussianBlurLow } from '../../lib/blur-low';

export default defineNode({
  id: 'light-wrap',
  title: 'Light Wrap',
  category: 'composite',
  description: 'Lays a picture with see-through parts (like a 3D render) over a background and lets the background light spill onto its edges, so it looks like it is in the same place.',
  keywords: ['light wrap', 'composite', 'edge light', 'spill', 'blend in', 'integrate', '3d into footage', 'despill', 'matte edge'],
  guide: {
    does: 'Puts a see-through picture (a 3D render, a cutout) over a background and bleeds the background\'s light onto its edges, so it sits in the shot instead of looking stuck on.',
    steps: [
      'Wire the picture you want to place into Foreground (for example a 3D Scene).',
      'Wire your footage or backdrop into Background.',
      'Raise Width for a wider glow of background light at the edges, and Strength for a brighter one.',
      'Use the Image output: it is the finished picture, background included.',
    ],
    needs: [
      { input: 'foreground', hint: 'Wire the picture to place (it needs see-through parts), such as a 3D Scene.' },
      { input: 'background', hint: 'Wire the footage or backdrop it goes over.' },
    ],
    seeAlso: ['merge', 'scene-3d', 'track-camera'],
  },
  inputs: {
    foreground: { type: 'image', required: true, label: 'Foreground' },
    background: { type: 'image', required: true, label: 'Background' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    width: { type: 'number', default: 24, min: 1, max: 200, softMax: 100, step: 0.5, unit: 'px', label: 'Width', hint: 'How far in from the edge the background light reaches.' },
    strength: { type: 'number', default: 0.7, min: 0, max: 2, step: 0.01, label: 'Strength', hint: 'How bright the wrapped light is. 0 = plain placement.' },
  },
  summary: (p, wired) => (wired?.has('foreground') && wired?.has('background') ? `background light on the edges · ${p.width} px · ${Math.round(p.strength * 100)}%` : !wired?.has('foreground') ? 'Wire the picture to place into Foreground' : 'Wire your footage into Background'),
  render(ctx) {
    const { foreground: fg, background: bg } = ctx.in;
    const p = ctx.params;
    const blurredBg = gaussianBlurLow(ctx.gpu, bg, p.width);
    const blurredFg = gaussianBlurLow(ctx.gpu, fg, p.width);
    const image = ctx.gpu.pass({
      label: 'light-wrap',
      size: fg,
      textures: { fg, bg, blurBg: blurredBg, blurFg: blurredFg },
      uniforms: { strength: p.strength },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let f = textureSampleLevel(fg, smp, uv, 0.0);
  let b = textureSampleLevel(bg, smp, uv, 0.0);
  let lb = textureSampleLevel(blurBg, smp, uv, 0.0);
  let la = textureSampleLevel(blurFg, smp, uv, 0.0).a;
  // the background light only reaches where the foreground is, and fades to nothing deeper inside (where its blurred cover is full)
  let reach = clamp(1.0 - la, 0.0, 1.0) * f.a;
  let wrap = lb.rgb * (u.strength * reach);
  let rgb = f.rgb + wrap + b.rgb * (1.0 - f.a);
  return vec4f(rgb, f.a + b.a * (1.0 - f.a));
}`,
    });
    return { image };
  },
});
