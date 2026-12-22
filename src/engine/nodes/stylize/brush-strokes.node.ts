import { defineNode } from '../../define';
import { gaussianBlur } from '../filter/blur.node';
import { kuwaharaFilter } from './kuwahara.node';

export default defineNode({
  id: 'brush-strokes',
  title: 'Brush Strokes',
  category: 'stylize',
  description:
    'Repaints the picture as visible brush strokes, like a loose oil or gouache painting. Strokes follow the shapes and stop at edges. Finer brushes add detail where the picture has it.',
  keywords: ['paint', 'painterly', 'brush', 'strokes', 'oil', 'gouache', 'impasto', 'artistic', 'lick', 'painting'],
  guide: {
    does: 'Turns the picture into a painting made of separate brush strokes that follow the forms in it.',
    steps: [
      'Wire a picture or clip into Image. It looks painted straight away.',
      'Change Brush size: small = fine strokes, large = big bold strokes.',
      'Raise Passes to lay finer brushes over the first one, mostly where the picture has detail.',
      'Move Sharpness toward crisp for hard-edged strokes, or soft for blended ones. More controls changes stroke length and bristles.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to repaint.' }],
    seeAlso: ['kuwahara', 'watercolor', 'shape-dither'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    size: { type: 'number', default: 12, min: 3, max: 80, softMax: 40, step: 0.5, unit: 'px', artPixel: true, label: 'Brush size', hint: 'How big the strokes of the finest brush are. Small = fine strokes, large = big bold strokes.' },
    sharpness: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Sharpness', hint: 'Soft = strokes blend into each other. Crisp = every stroke has a clear edge.' },
    passes: { type: 'number', default: 2, min: 1, max: 4, step: 1, integer: true, label: 'Passes', hint: 'Each pass lays a finer brush over the last, mostly where the picture has detail.' },
    edges: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Edge sensitivity', hint: 'Higher = strokes stop at edges so shapes stay readable, and finer brushes gather on the edges.' },
    more: { type: 'bool', default: false, label: 'More controls' },
    length: { type: 'number', default: 2.2, min: 0.8, max: 3.5, step: 0.05, label: 'Stroke length', hint: 'How long each stroke is, compared with the brush size.', visibleIf: (p) => p.more === true },
    width: { type: 'number', default: 0.8, min: 0.3, max: 1.5, step: 0.05, label: 'Stroke width', hint: 'How wide each stroke is, compared with the brush size.', visibleIf: (p) => p.more === true },
    growth: { type: 'number', default: 2, min: 1, max: 3, step: 0.05, label: 'Brush growth', hint: 'How much bigger the first brush is than the next one. 1 = every pass the same size.', visibleIf: (p) => p.more === true },
    texture: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Texture', hint: 'Bristle streaks along each stroke.', visibleIf: (p) => p.more === true },
    seed: { type: 'number', default: 0, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change to lay the strokes down differently.', visibleIf: (p) => p.more === true },
  },
  summary: (p) => `${p.size} px brush · ${p.passes} pass${p.passes === 1 ? '' : 'es'}`,
  render(ctx) {
    const p = ctx.params;
    const passes = Math.max(1, Math.min(4, Math.round(p.passes)));
    const src = ctx.in.image;
    const fine = gaussianBlur(ctx.gpu, src, 1);
    // Per-pixel gradient products (needs smoothing before it gives a direction).
    const grad = ctx.gpu.pass({
      label: 'brush-grad',
      size: src,
      textures: { fine },
      wgsl: /* wgsl */ `
fn lm(uv: vec2f) -> f32 { let s = textureSampleLevel(fine, smp, uv, 0.0); return luma(unpremul(s).rgb) * s.a; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = 1.0 / u.size;
  let a = lm(uv + vec2f(-o.x, -o.y)); let b = lm(uv + vec2f(0.0, -o.y)); let c = lm(uv + vec2f(o.x, -o.y));
  let d = lm(uv + vec2f(-o.x, 0.0));                                       let f = lm(uv + vec2f(o.x, 0.0));
  let g = lm(uv + vec2f(-o.x, o.y));  let h = lm(uv + vec2f(0.0, o.y));  let i = lm(uv + vec2f(o.x, o.y));
  let gx = ((c + 2.0 * f + i) - (a + 2.0 * d + g)) * 0.25;
  let gy = ((g + 2.0 * h + i) - (a + 2.0 * b + c)) * 0.25;
  return vec4f(gx * gx, gy * gy, gx * gy, 1.0);
}`,
    });
    let canvas = kuwaharaFilter(ctx.gpu, src, Math.max(2, Math.min(40, p.size * Math.pow(p.growth, passes - 1) * 0.5)));
    for (let k = 0; k < passes; k++) {
      const cell = Math.min(200, Math.max(2.5, p.size * Math.pow(p.growth, passes - 1 - k)));
      const hl = cell * p.length * 0.5;
      const hw = Math.min(hl, cell * p.width * 0.5);
      const R = Math.max(1, Math.min(3, Math.ceil(hl / cell + 0.4)));
      const tensor = gaussianBlur(ctx.gpu, grad, cell * 0.7);
      const soft = gaussianBlur(ctx.gpu, src, cell * 0.3);
      const last = k === passes - 1;
      canvas = ctx.gpu.pass({
        label: `brush-pass-${k}`,
        size: src,
        textures: { src, base: canvas, soft, tensor },
        uniforms: {
          cell, hl, hw, R, sharp: p.sharpness, edge: p.edges, tex: p.texture,
          seed: p.seed * 1.37 + k * 17.3, first: k === 0 ? 1 : 0, 
        },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = textureSampleLevel(src, smpNearest, uv, 0.0);
  let prev = unpremul(textureSampleLevel(base, smp, uv, 0.0));
  let here = unpremul(textureSampleLevel(soft, smp, uv, 0.0)).rgb;
  let cell = floor(px / u.cell);
  let R = i32(u.R);
  let aa = mix(u.hw * 0.7, 0.75, u.sharp);
  let reach = u.hl + aa + 0.5;
  var bestKey = -1.0; var bestCol = vec3f(0.0); var bestCov = 0.0;
  for (var j = -R; j <= R; j++) {
    for (var i = -R; i <= R; i++) {
      let cc = cell + vec2f(f32(i), f32(j));
      let h = hash22(cc + u.seed + 3.1);
      let sp = (cc + 0.5 + (h - 0.5) * 0.8) * u.cell;
      // A stroke reaches at most hl + aa from its middle (its distance field is at least |d| - hl): farther cells cannot paint this pixel.
      let d = px - sp;
      if (dot(d, d) > reach * reach) { continue; }
      let uvs = clamp(sp, vec2f(0.0), u.size - 1.0) / u.size;
      let t = textureSampleLevel(tensor, smp, uvs, 0.0).rgb;
      let coh = sqrt((t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z) / (t.x + t.y + 1e-4);
      let h2 = hash21(cc + u.seed + 7.7);
      let h3 = hash21(cc + u.seed + 19.1);
      let eang = 0.5 * atan2(2.0 * t.z, t.x - t.y) + 1.5708;
      var edir = vec2f(cos(eang), sin(eang));
      let base = vec2f(cos(0.6), sin(0.6));
      if (dot(edir, base) < 0.0) { edir = -edir; }
      let cw = clamp(coh * 2.0, 0.0, 1.0);
      let ang0 = atan2(mix(base.y, edir.y, cw), mix(base.x, edir.x, cw));
      let ang = ang0 + (1.0 - clamp(coh, 0.0, 1.0)) * (h3 - 0.5) * 1.0;
      let dir = vec2f(cos(ang), sin(ang));
      let uu = dot(d, dir);
      let vv = dot(d, vec2f(-dir.y, dir.x));
      let e = max(u.hl - u.hw, 0.0);
      let sdf = length(vec2f(max(abs(uu) - e, 0.0), vv)) - u.hw;
      var cov = clamp(0.5 - sdf / (2.0 * aa), 0.0, 1.0);
      if (cov <= 0.0) { continue; }
      let seedCol = unpremul(textureSampleLevel(soft, smp, uvs, 0.0)).rgb;
      let dc = length(here - seedCol);
      cov *= 1.0 - smoothstep(0.1, 0.28, dc * (0.2 + 2.5 * u.edge));
      let streak = vnoise(vec2f(uu / (u.hl * 2.5 + 1.0) + h.x * 40.0, vv / max(1.0, u.hw * 0.18) + h.y * 40.0));
      let tail = smoothstep(0.55, 1.0, abs(uu) / max(u.hl, 1.0));
      cov *= 1.0 - tail * u.tex * (1.0 - streak) * (1.0 - u.sharp * 0.5);
      let col = seedCol * (1.0 + (streak - 0.5) * u.tex * 0.8);
      let key = h2 + 2.0 * step(0.5, cov);
      if (cov > 0.02 && key > bestKey) { bestKey = key; bestCol = col; bestCov = cov; }
    }
  }
  var w = 1.0;
  if (u.first < 0.5) {
    let tt = textureSampleLevel(tensor, smp, uv, 0.0).rgb;
    let detail = smoothstep(0.01, 0.07, sqrt(tt.x + tt.y));
    w = mix(0.5, detail, clamp(u.edge, 0.0, 1.0));
  }
  var rgb = prev.rgb;
  if (bestKey >= 0.0) { rgb = mix(prev.rgb, bestCol, bestCov * w); }
  rgb = clamp(rgb, vec3f(0.0), vec3f(1.0));
  return premul(vec4f(rgb, o.a));
}`,
      });
    }
    return { image: canvas };
  },
});
