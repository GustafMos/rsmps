import { defineNode } from '../../define';
import type { ImageValue, NodeGpu } from '../../types';
import { colorSources } from '../../lib/color-source';
import { gaussianBlurLow as gaussianBlur } from '../../lib/blur-low';

/** Block edge per pass: 32 first (1024 reads a thread), then 64 (a 960 x 540 picture is down to 1 x 1 in two passes, not three). */
const BLOCK_FIRST = 32;
const BLOCK_NEXT = 64;

/** Smallest alpha in the whole picture, as a 1x1 image (red channel). Chain of block-minimum passes, no CPU readback. */
function minAlpha(gpu: NodeGpu, src: ImageValue): ImageValue {
  let cur = src;
  let first = true;
  do {
    const BLOCK = first ? BLOCK_FIRST : BLOCK_NEXT;
    cur = gpu.pass({
      label: 'glow-min-alpha',
      size: { width: Math.max(1, Math.ceil(cur.width / BLOCK)), height: Math.max(1, Math.ceil(cur.height / BLOCK)), unit: 1 },
      textures: { src: cur },
      uniforms: { first: first ? 1 : 0, block: BLOCK },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2i(textureDimensions(src));
  let o = vec2i(floor(px)) * i32(u.block);
  var m = 1.0;
  for (var j = 0; j < i32(u.block); j++) {
    for (var i = 0; i < i32(u.block); i++) {
      let p = o + vec2i(i, j);
      if (p.x < dims.x && p.y < dims.y) {
        let t = textureLoad(src, p, 0);
        m = min(m, select(t.r, t.a, u.first > 0.5));
      }
    }
  }
  return vec4f(m, m, m, 1.0);
}`,
    });
    first = false;
  } while (cur.width > 1 || cur.height > 1);
  return cur;
}

const MODE_WGSL = /* wgsl */ `
// 0 = around the shape, 1 = along edges, 2 = whole picture
fn glowMode() -> i32 {
  if (u.mode >= 0.0) { return i32(u.mode); }
  let minA = textureLoad(info, vec2i(0, 0), 0).r;
  return select(1, 0, minA < 0.98);
}`;

export default defineNode({
  id: 'glow',
  title: 'Glow',
  category: 'filter',
  description: 'Adds a soft coloured light around shapes and lines, whatever their brightness (Bloom only glows the bright parts).',
  keywords: ['glow', 'outer glow', 'neon', 'halo', 'aura', 'outline glow', 'light'],
  guide: {
    does: 'Puts a soft glow around the shapes, text or lines in your picture.',
    steps: [
      'Wire a picture, text or cutout into Image. Cutouts and text get a halo around the outside; a plain photo gets glowing edges.',
      'Pick One color under Color for a neon look, then choose the color.',
      'Make Radius bigger for a wider halo and Intensity higher for a brighter one.',
      'For glow only on the bright spots of a photo, use Bloom instead.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture, text or cutout that should glow.' }],
    seeAlso: ['bloom', 'halation'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    from: {
      type: 'enum',
      default: 'auto',
      label: 'Glow from',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'shape', label: 'Around the shape' },
        { value: 'edges', label: 'Along edges' },
        { value: 'whole', label: 'Whole picture' },
      ],
      hint: 'Automatic: a halo around the shape if the picture has see-through parts, otherwise glowing edges.',
    },
    size: { type: 'number', default: 28, min: 0, max: 300, softMax: 120, step: 0.5, unit: 'px', label: 'Radius', aka: ['Size'] },
    strength: { type: 'number', default: 3, min: 0, max: 6, step: 0.01, label: 'Intensity', aka: ['Strength'] },
    colorFrom: {
      type: 'enum',
      default: 'picture',
      label: 'Color',
      options: [
        { value: 'picture', label: "Picture's own colors" },
        { value: 'pick', label: 'One color' },
      ],
    },
    color: { type: 'color', default: [0.35, 0.85, 1, 1], label: 'Glow color', perPixel: true, visibleIf: (p) => p.colorFrom === 'pick' },
  },
  summary: (p) => {
    const what = p.from === 'shape' ? 'around the shape' : p.from === 'edges' ? 'along edges' : p.from === 'whole' ? 'whole picture' : 'automatic';
    return `${what} · ${p.size} px`;
  },
  render(ctx) {
    const p = ctx.params;
    if (p.strength <= 0 || p.size < 0.5) return { image: ctx.in.image };
    const src = ctx.in.image;
    const from = p.from === 'shape' ? 0 : p.from === 'edges' ? 1 : p.from === 'whole' ? 2 : -1;
    const info = from < 0 ? minAlpha(ctx.gpu, src) : src; // `info` is only read when auto
    const common = { mode: from, pick: p.colorFrom === 'pick' ? 1 : 0 };
    const cs = colorSources(ctx, ['color']);
    const emit = ctx.gpu.pass({
      label: 'glow-emit',
      size: src,
      format: 'rgba16float',
      textures: { src, info, ...cs.textures },
      uniforms: { ...common, ...cs.uniforms, d: Math.max(1, src.unit) },
      wgsl: cs.wgsl + /* wgsl */ `${MODE_WGSL}
fn lumaAt(uv: vec2f, o: vec2f) -> vec2f {
  let s = textureSampleLevel(src, smp, uv + o / vec2f(textureDimensions(src)), 0.0);
  return vec2f(luma(s.rgb), s.a);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  let mode = glowMode();
  var k = vec4f(0.0); // emission: premultiplied
  if (mode == 1) {
    let d = u.d;
    let tl = lumaAt(uv, vec2f(-d, -d)); let t = lumaAt(uv, vec2f(0.0, -d)); let tr = lumaAt(uv, vec2f(d, -d));
    let l = lumaAt(uv, vec2f(-d, 0.0)); let r = lumaAt(uv, vec2f(d, 0.0));
    let bl = lumaAt(uv, vec2f(-d, d)); let b = lumaAt(uv, vec2f(0.0, d)); let br = lumaAt(uv, vec2f(d, d));
    let gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
    let gy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
    let e = min(length(vec2f(length(vec2f(gx.x, gy.x)), length(vec2f(gx.y, gy.y)))) * 3.0, 3.0);
    let c = select(unpremul(s).rgb, color_at(uv).rgb, u.pick > 0.5);
    k = vec4f(c * e, e);
    if (u.pick < 0.5 && s.a < 0.001) { k = vec4f(0.0, 0.0, 0.0, e); }
  } else if (u.pick > 0.5) {
    let w = select(s.a, luma(s.rgb), mode == 2);
    k = vec4f(color_at(uv).rgb * w, w);
  } else {
    k = s;
  }
  return k;
}`,
    });
    const tight = gaussianBlur(ctx.gpu, emit, p.size);
    const wide = gaussianBlur(ctx.gpu, emit, p.size * 2.5);
    const image = ctx.gpu.pass({
      label: 'glow-composite',
      size: src,
      textures: { src, tight, wide, info },
      uniforms: { ...common, strength: p.strength },
      wgsl: /* wgsl */ `${MODE_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  let mode = glowMode();
  let g0 = (textureSampleLevel(tight, smp, uv, 0.0) * 0.6 + textureSampleLevel(wide, smp, uv, 0.0) * 0.5) * u.strength;
  // soft saturation: the halo gets solid quickly near the shape and fades out smoothly (0 stays 0)
  let ga = 1.0 - exp(-g0.a * 1.6);
  let gs = vec4f(g0.rgb * (ga / max(g0.a, 1e-5)), ga);
  let g = vec4f(min(gs.rgb, vec3f(ga)), ga);
  if (mode == 0) {
    // glow behind the picture
    return s + g * (1.0 - s.a);
  }
  let a = max(s.a, ga);
  return vec4f(min(s.rgb + g.rgb, vec3f(a)), a);
}`,
    });
    return { image };
  },
});
