import { defineNode } from '../../define';
import { gaussianBlurLow as gaussianBlur } from '../../lib/blur-low';
import { lightDevice, livePage } from '../../lib/device-class';
import { colorSources } from '../../lib/color-source';

export default defineNode({
  id: 'bloom',
  title: 'Bloom',
  category: 'filter',
  description: 'Makes bright areas glow by blurring them and adding the light back on top.',
  guide: {
    does: 'Makes bright areas glow by blurring them and adding the light back on top.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Threshold, Softness and Radius in the panel until it looks right. Threshold: Only areas brighter than this glow.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['halation', 'datamosh', 'datamosh-real'],
  },
  keywords: ['glow', 'halo', 'light bleed', 'glare', 'dreamy'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    threshold: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.01, label: 'Threshold', hint: 'Only areas brighter than this glow.' },
    softness: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Softness' },
    radius: { type: 'number', default: 24, min: 0, max: 300, step: 0.5, unit: 'px', label: 'Radius' },
    intensity: { type: 'number', default: 0.8, min: 0, max: 4, step: 0.01, label: 'Intensity' },
    tint: { type: 'color', default: [1, 1, 1, 1], label: 'Tint', aka: ['Glow color'], perPixel: true },
  },
  summary: (p) => `${p.radius} px · ${p.intensity}`,
  render(ctx) {
    const p = ctx.params;
    if (p.intensity <= 0 || p.radius < 0.5) return { image: ctx.in.image };
    // a live page works the glow (all soft) out at half size
    // (a phone's live page at a quarter, with one blur chain)
    const live = livePage(ctx.gpu.device);
    const small = live && lightDevice();
    const k = small ? 4 : live ? 2 : 1;
    const bright = ctx.gpu.pass({
      label: 'bloom-bright',
      size: k === 1 ? ctx.in.image : { width: Math.max(1, Math.floor(ctx.in.image.width / k)), height: Math.max(1, Math.floor(ctx.in.image.height / k)), unit: ctx.in.image.unit / k },
      textures: { src: ctx.in.image },
      uniforms: { threshold: p.threshold, knee: Math.max(0.001, p.softness * 0.5) },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${
    k === 4
      ? `// four taps cover the whole block of sixteen
  let o = 1.0 / vec2f(textureDimensions(src));
  let s = (textureSampleLevel(src, smp, uv - o, 0.0) + textureSampleLevel(src, smp, uv + o, 0.0) + textureSampleLevel(src, smp, uv + vec2f(o.x, -o.y), 0.0) + textureSampleLevel(src, smp, uv + vec2f(-o.x, o.y), 0.0)) * 0.25;`
      : `let s = textureSampleLevel(src, ${k === 1 ? 'smpNearest' : 'smp'}, uv, 0.0);`
  }
  let w = smoothstep(u.threshold - u.knee, u.threshold + u.knee, luma(unpremul(s).rgb));
  return s * w;
}`,
    });
    // one chain: a radius between the two, with their weight together
    const tight = gaussianBlur(ctx.gpu, bright, (p.radius * (small ? 1.8 : 1)) / k);
    const wide = small ? tight : gaussianBlur(ctx.gpu, bright, (p.radius * 2.5) / k);
    const cs = colorSources(ctx, ['tint']);
    const image = ctx.gpu.pass({
      label: 'bloom-add',
      size: ctx.in.image,
      textures: { src: ctx.in.image, tight, wide, ...cs.textures },
      uniforms: { ...cs.uniforms, intensity: p.intensity },
      wgsl: cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  let g = (textureSampleLevel(tight, smp, uv, 0.0) * 0.6 + textureSampleLevel(wide, smp, uv, 0.0) * 0.5) * u.intensity;
  let a = max(s.a, min(g.a, 1.0));
  let rgb = min(s.rgb + g.rgb * tint_at(uv).rgb, vec3f(a));
  return vec4f(rgb, a);
}`,
    });
    return { image };
  },
});
