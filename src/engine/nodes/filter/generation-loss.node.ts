import { defineNode } from '../../define';
import type { ImageValue, NodeGpu } from '../../types';

/**
 * Generation Loss: the picture copied through a worn medium again and again. Each generation is one small step:
 *   every medium: the colours drift a little (seeded), edges smear a little;
 *   tape:      colour bleeds sideways along each line, lines wobble sideways, now and then a bright dropout streak;
 *   compressed: a real 8x8 block transform (as separable passes), coarse rounding of the coefficients, on a block grid that shifts every
 *              generation so the damage keeps building up (blocks and ringing);
 *   photocopy: contrast crushed, colour fading to grey, toner speckle.
 * Nothing is random per frame: damage comes from the Seed. "Shimmer" lets the damage change every frame (the pattern repeats with the loop).
 */
const STEP_COMMON = /* wgsl */ `
// per generation drift of the colour: gain, hue turn (radians), lift; all tiny and seeded
fn drift(c: vec3f) -> vec3f {
  let g = 1.0 + (hash21(vec2f(u.sd, 1.3)) - 0.5) * 0.05 * u.wear;
  let a = (hash21(vec2f(u.sd, 2.9)) - 0.5) * 0.06 * u.wear;
  let lift = (hash21(vec2f(u.sd, 4.1)) - 0.5) * 0.012 * u.wear;
  let ca = cos(a);
  let sa = sin(a);
  // turn around the grey axis (Rodrigues, axis (1,1,1)/sqrt3)
  let k = vec3f(0.57735);
  let r = c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
  return r * g + lift;
}
// the picture through a small 3 x 3 smear (linear taps), radius in pixels
fn smeared(uv: vec2f, rad: f32) -> vec4f {
  let tx = vec2f(rad) / u.size;
  var acc = textureSampleLevel(src, smp, uv, 0.0) * 4.0;
  acc += textureSampleLevel(src, smp, uv + vec2f(tx.x, 0.0), 0.0) * 2.0;
  acc += textureSampleLevel(src, smp, uv - vec2f(tx.x, 0.0), 0.0) * 2.0;
  acc += textureSampleLevel(src, smp, uv + vec2f(0.0, tx.y), 0.0) * 2.0;
  acc += textureSampleLevel(src, smp, uv - vec2f(0.0, tx.y), 0.0) * 2.0;
  return acc / 12.0;
}
`;

function stepPass(gpu: NodeGpu, src: ImageValue, label: string, uniforms: Record<string, number | boolean | readonly number[]>, body: string): ImageValue {
  return gpu.pass({ label, size: src, textures: { src }, uniforms, wgsl: STEP_COMMON + body });
}

const TAPE = /* wgsl */ `
fn yiq(c: vec3f) -> vec3f {
  return vec3f(dot(c, vec3f(0.299, 0.587, 0.114)), dot(c, vec3f(0.596, -0.274, -0.322)), dot(c, vec3f(0.211, -0.523, 0.312)));
}
fn rgbOf(q: vec3f) -> vec3f {
  return vec3f(q.x + 0.956 * q.y + 0.621 * q.z, q.x - 0.272 * q.y - 0.647 * q.z, q.x - 1.106 * q.y + 1.703 * q.z);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let row = floor(px.y / u.unit);
  // sideways wobble: a slow sway down the picture plus a small jitter per line
  let wob = (sin(px.y / u.unit * 0.045 + u.sd * 2.1) * 0.7 + (hash21(vec2f(row, u.sd)) - 0.5) * 1.4) * u.wear * u.unit;
  let tx = 1.0 / u.size.x;
  let base = uv + vec2f(wob * tx, 0.0);
  let mid = smeared(base, 0.5 * u.unit);
  let a = mid.a;
  // luma stays fairly sharp, colour bleeds sideways
  let l = yiq(unpremul(mid).rgb).x;
  var ci = vec2f(0.0);
  var wsum = 0.0;
  for (var k = -4; k <= 4; k++) {
    let w = exp(-f32(k * k) / 8.0);
    let s = textureSampleLevel(src, smp, base + vec2f(f32(k) * 1.1 * u.unit * u.wear * tx, 0.0), 0.0);
    let q = yiq(unpremul(s).rgb);
    ci += q.yz * w;
    wsum += w;
  }
  ci = ci / wsum * 0.985;
  var rgb = rgbOf(vec3f(l, ci));
  // tape hiss and now and then a bright dropout streak
  rgb += (hash21(px / u.unit + vec2f(u.sd, 3.3)) - 0.5) * 0.02 * u.wear;
  let drop = hash21(vec2f(row, u.sd + 9.0));
  if (drop > 0.996) {
    let along = hash21(vec2f(floor(px.x / u.unit / 40.0), row + u.sd));
    if (along > 0.55) { rgb = mix(rgb, vec3f(1.0), 0.6); }
  }
  return premul(vec4f(clamp(drift(rgb), vec3f(0.0), vec3f(1.0)), a));
}`;

const PHOTOCOPY = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = smeared(uv, 0.7 * u.unit);
  let c = unpremul(s);
  var rgb = drift(c.rgb);
  let l = luma(rgb);
  // crush the contrast of the light-dark values with an S curve, and fade the colour toward grey
  let k = 1.0 + 0.28 * u.wear;
  var lc = clamp((l - 0.5) * k + 0.5, 0.0, 1.0);
  lc = lc * lc * (3.0 - 2.0 * lc) * 0.7 + lc * 0.3;
  rgb = clamp(vec3f(lc) + (rgb - vec3f(l)) * 0.86, vec3f(0.0), vec3f(1.0));
  // toner speckle: dark specks and the odd white hole
  let cell = floor(px / (1.4 * u.unit));
  let h = hash21(cell + vec2f(u.sd, u.sd * 0.37));
  if (h > 1.0 - 0.006 * u.wear) { rgb = rgb * 0.15; }
  else if (h < 0.003 * u.wear) { rgb = vec3f(1.0); }
  return premul(vec4f(rgb, c.a));
}`;

// --- compressed video: 8x8 block transform in four separable passes per generation -------------------------------------------------
const BLOCK_COMMON = /* wgsl */ `
fn ycc(c: vec3f) -> vec3f {
  let y = dot(c, vec3f(0.299, 0.587, 0.114));
  return vec3f(y, (c.b - y) * 0.565, (c.r - y) * 0.713);
}
fn rgbFromYcc(q: vec3f) -> vec3f {
  return vec3f(q.x + 1.403 * q.z, q.x - 0.344 * q.y - 0.714 * q.z, q.x + 1.773 * q.y);
}
fn basis(k: i32, n: i32) -> f32 {
  let c = select(0.5, 0.35355339, k == 0);
  return c * cos((2.0 * f32(n) + 1.0) * f32(k) * PI / 16.0);
}
// The blocks work on a copy padded by 8 cells on every side (edges repeated), so blocks at the border are whole.
// bs = cells added to this pass's output cell to get block coordinates, sh = cells added to a block coordinate to read src.
// Blocks are 8 x 8 ART pixels (cells of unit texels), so a proxy or a 2x copy of the same picture gets the same blocks.
fn cellOf(px: vec2f) -> vec2i { return vec2i(floor(px / u.unit)) + vec2i(i32(u.bs)); }
fn rel(px: vec2f) -> vec2i {
  let o = vec2i(i32(u.ox), i32(u.oy));
  return ((cellOf(px) - o) % 8 + vec2i(8)) % 8;
}
fn cellUv(c: vec2i) -> vec2f {
  let dims = vec2f(textureDimensions(src));
  let maxc = vec2i(floor(dims / u.unit)) - vec2i(1);
  return (vec2f(clamp(c + vec2i(i32(u.sh)), vec2i(0), maxc)) + 0.5) * u.unit / dims;
}
fn texAt(c: vec2i) -> vec4f { return textureSampleLevel(src, smpNearest, cellUv(c), 0.0); }
fn texLin(c: vec2i) -> vec4f { return textureSampleLevel(src, smp, cellUv(c), 0.0); }
`;
const BLOCK_FWD_H = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = cellOf(px);
  let i = rel(px).x;
  var acc = vec3f(0.0);
  for (var k = 0; k < 8; k++) {
    // smear: a light 3 tap blur along the row before the transform
    let q = vec2i(p.x - i + k, p.y);
    let t = 0.25 * texLin(q - vec2i(1, 0)) + 0.5 * texLin(q) + 0.25 * texLin(q + vec2i(1, 0));
    let c = unpremul(t);
    acc += basis(i, k) * ycc(drift(c.rgb));
  }
  return vec4f(acc, texLin(p).a);
}`;
const BLOCK_FWD_V = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = cellOf(px);
  let r = rel(px);
  var acc = vec3f(0.0);
  for (var k = 0; k < 8; k++) { acc += basis(r.y, k) * texAt(vec2i(p.x, p.y - r.y + k)).rgb; }
  // coarse rounding: steps grow with frequency, colour steps are coarser
  let step = u.q * (1.0 + 0.5 * f32(r.x + r.y));
  let qv = vec3f(step, step * 2.2, step * 2.2);
  let rounded = floor(acc / qv + 0.5) * qv;
  return vec4f(rounded, texAt(p).a);
}`;
const BLOCK_INV_V = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = cellOf(px);
  let r = rel(px);
  var acc = vec3f(0.0);
  for (var k = 0; k < 8; k++) { acc += basis(k, r.y) * texAt(vec2i(p.x, p.y - r.y + k)).rgb; }
  return vec4f(acc, texAt(p).a);
}`;
const BLOCK_INV_H = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = cellOf(px);
  let r = rel(px);
  var acc = vec3f(0.0);
  for (var k = 0; k < 8; k++) { acc += basis(k, r.x) * texAt(vec2i(p.x - r.x + k, p.y)).rgb; }
  let a = texAt(p).a;
  return premul(vec4f(clamp(rgbFromYcc(acc), vec3f(0.0), vec3f(1.0)), a));
}`;

export default defineNode({
  id: 'generation-loss',
  title: 'Generation Loss',
  category: 'filter',
  description:
    'Copies the picture through a worn medium again and again (a tape, a compressed video or a photocopier). Every copy drifts the colors a little, smears the edges and adds the medium\'s own damage, so the picture gets worse the more copies you ask for.',
  guide: {
    does: 'Copies the picture through a worn tape, compressed video or photocopier again and again, so it gets worse and worse.',
    steps: [
      'Wire a picture into Image.',
      'Pick a Medium: Tape, Compressed video or Photocopy.',
      'Raise Generations to make more copies. More copies = more damage.',
      'Change Seed for a different pattern of damage. Turn Shimmer on to let the damage flicker.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture here.' }],
    seeAlso: ['compression-artifacts', 'analog-video', 'chroma-smear', 'carrier-loss'],
  },
  keywords: ['vhs', 'tape', 'copy', 'copies', 'photocopy', 'xerox', 'degrade', 'compression', 'jpeg', 'artifacts', 'worn', 'dub', 'lofi', 'decay', 'analog'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    medium: {
      type: 'enum',
      default: 'tape',
      label: 'Medium',
      options: [
        { value: 'tape', label: 'Tape' },
        { value: 'compressed', label: 'Compressed video' },
        { value: 'photocopy', label: 'Photocopy' },
      ],
    },
    generations: { type: 'number', default: 8, min: 1, max: 30, softMax: 30, step: 1, integer: true, label: 'Generations', hint: 'How many times it is copied.' },
    wear: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Damage', hint: 'How much damage each copy adds.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
    shimmer: { type: 'bool', default: false, label: 'Shimmer', hint: 'The damage changes every frame instead of staying put. It repeats with the loop.' },
  },
  summary: (p) => `${p.medium === 'tape' ? 'Tape' : p.medium === 'compressed' ? 'Compressed video' : 'Photocopy'} · ${p.generations} generations${p.shimmer ? ' · shimmer' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const gpu = ctx.gpu;
    let rec: ImageValue = ctx.in.image;
    const unit = rec.unit;
    // which frame of the loop the damage belongs to (0 when still)
    let pose = 0;
    if (p.shimmer) {
      const frames = Math.max(1, Math.round(ctx.time.loopSeconds * ctx.time.fps));
      pose = Math.floor(ctx.time.phase * frames + 1e-4) % frames;
    }
    const gens = Math.max(1, Math.round(p.generations));
    for (let g = 0; g < gens; g++) {
      const prev = rec;
      const sd = p.seed * 7.13 + g * 3.77 + pose * 0.618 + 0.5;
      const common = { sd, wear: p.wear, unit };
      if (p.medium === 'tape') {
        rec = stepPass(gpu, prev, 'gen-tape', common, TAPE);
      } else if (p.medium === 'photocopy') {
        rec = stepPass(gpu, prev, 'gen-photocopy', common, PHOTOCOPY);
      } else {
        // the block grid moves every generation, so the damage keeps adding up
        const hash = (x: number): number => { const v = Math.sin(x) * 43758.5453; return v - Math.floor(v); };
        const bu = { ...common, ox: Math.floor(hash(sd * 12.9898) * 8), oy: Math.floor(hash(sd * 78.233) * 8), q: 0.012 + 0.03 * p.wear };
        const padW = Math.round(prev.width + 16 * unit);
        const padH = Math.round(prev.height + 16 * unit);
        const padded = { width: padW, height: padH, unit };
        const mk = (label: string, src: ImageValue, body: string, sh: number) =>
          gpu.pass({ label, size: padded, textures: { src }, uniforms: { ...bu, sh, bs: 0 }, format: 'rgba16float', wgsl: STEP_COMMON + BLOCK_COMMON + body });
        const a = mk('gen-block-fh', prev, BLOCK_FWD_H, -8);
        const b = mk('gen-block-fv', a, BLOCK_FWD_V, 0);
        gpu.recycle(a);
        const c = mk('gen-block-iv', b, BLOCK_INV_V, 0);
        gpu.recycle(b);
        const d = gpu.pass({ label: 'gen-block-ih', size: prev, textures: { src: c }, uniforms: { ...bu, sh: 0, bs: 8 }, wgsl: STEP_COMMON + BLOCK_COMMON + BLOCK_INV_H });
        gpu.recycle(c);
        rec = d;
      }
      if (prev !== ctx.in.image) gpu.recycle(prev);
    }
    return { image: rec };
  },
});
