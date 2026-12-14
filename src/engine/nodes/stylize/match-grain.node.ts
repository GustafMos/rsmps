import { defineNode } from '../../define';
import { loopFrame } from '../../lib/fx-util';

/**
 * Match Grain: measure the grain of the footage and put the same grain on a clean picture (a rendered 3D object), so it does not look pasted on.
 *
 * MEASURE (one 1x1 GPU pass, no readback): the footage is sampled on a 4x4 set of tiles, 144 spots each. At every spot the pass takes the
 * squared difference to a pixel one step away (D1) and to a pixel LAG steps away (DL). Grain of strength s and size z gives DL = 2 s^2 (the two
 * pixels are in different grains) and D1 = 2 s^2 (1 - 1/z) (neighbours often share a grain). So s = sqrt(DL / 2) and z = DL / D1, per tile and
 * per channel. Detail in the footage only ever ADDS to DL, so the quietest quarter of the tiles is averaged (the grain shows best on flat
 * ground) and a small factor undoes the bias of picking the quietest. The result sits in a 1x1 texture the grain pass reads: it never leaves the GPU.
 */
const LAG = 6;
const MEASURE = /* wgsl */ `
const LAG: f32 = ${LAG}.0;
fn grab(c: vec2f, d: vec2f) -> vec3f {
  let dim = vec2f(textureDimensions(foot));
  let a = unpremul(textureSampleLevel(foot, smpNearest, clamp(c / dim, vec2f(0.0), vec2f(1.0)), 0.0)).rgb;
  let b = unpremul(textureSampleLevel(foot, smpNearest, clamp((c + d) / dim, vec2f(0.0), vec2f(1.0)), 0.0)).rgb;
  let e = a - b;
  return e * e;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dim = vec2f(textureDimensions(foot));
  var dl: array<vec3f, 16>;
  var d1: array<f32, 16>;
  for (var t = 0; t < 16; t++) {
    let tx = f32(t % 4);
    let ty = f32(t / 4);
    var sl = vec3f(0.0);
    var s1 = vec3f(0.0);
    for (var i = 0; i < 12; i++) {
      for (var j = 0; j < 12; j++) {
        let c = floor((vec2f(tx, ty) + (vec2f(f32(i), f32(j)) + 0.5) / 12.0) / 4.0 * dim);
        sl += grab(c, vec2f(LAG, 0.0)) + grab(c, vec2f(0.0, LAG));
        s1 += grab(c, vec2f(1.0, 0.0)) + grab(c, vec2f(0.0, 1.0));
      }
    }
    dl[t] = sl / 288.0;
    d1[t] = (s1.r + s1.g + s1.b) / 864.0;
  }
  // the quietest four tiles
  var used = 0u;
  var sumL = vec3f(0.0);
  var sum1 = 0.0;
  for (var n = 0; n < 4; n++) {
    var best = -1;
    var bv = 1e9;
    for (var t = 0; t < 16; t++) {
      if ((used & (1u << u32(t))) != 0u) { continue; }
      let v = dl[t].r + dl[t].g + dl[t].b;
      if (v < bv) { bv = v; best = t; }
    }
    used = used | (1u << u32(best));
    sumL += dl[best];
    sum1 += d1[best];
  }
  let dL = sumL / 4.0;
  let dOne = sum1 / 4.0;
  let sigma = sqrt(max(dL, vec3f(0.0)) * 0.5) * 1.055;
  let size = clamp((dL.r + dL.g + dL.b) / 3.0 / max(dOne, 1e-7), 1.0, 12.0);
  return vec4f(sigma, size);
}`;

const GRAIN = /* wgsl */ `
fn gnoise(c: vec2f, z: f32, k: f32) -> f32 {
  return (hash31(vec3f(c, z + k * 13.7)) + hash31(vec3f(c + 7.7, z + k * 13.7 + 3.1)) + hash31(vec3f(c + 19.3, z + k * 13.7 + 6.2)) + hash31(vec3f(c + 31.9, z + k * 13.7 + 9.3)) - 2.0) * 1.7320508;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  var sigma = vec3f(u.fixedSigma);
  var size = u.fixedSize;
  if (u.measured > 0.5) {
    let m = textureSampleLevel(stats, smpNearest, vec2f(0.5), 0.0);
    sigma = m.rgb;
    size = m.a * u.sizeScale;
  }
  let cell = floor(px / max(size, 0.25));
  let n = vec3f(gnoise(cell, u.seed, 0.0), gnoise(cell, u.seed, 1.0), gnoise(cell, u.seed, 2.0));
  let g = n * sigma * u.amount;
  let on = vec3f(clamp(s.rgb + g, vec3f(0.0), vec3f(1.0)) * s.a);
  if (u.only > 0.5) { return vec4f(on, s.a); }
  // the whole picture: where nothing is drawn, the grain sits on its own (light grains opaque to the degree they are bright, dark ones black)
  let l = (g.r + g.g + g.b) / 3.0;
  let a2 = clamp(abs(l) * 2.0, 0.0, 1.0) * (1.0 - s.a);
  return vec4f(on + vec3f(select(0.0, a2, l > 0.0)), s.a + a2);
}`;

export default defineNode({
  id: 'match-grain',
  title: 'Match Grain',
  category: 'stylize',
  description: 'Puts the grain of your footage onto a clean picture, such as a rendered 3D object, so it does not look pasted on.',
  guide: {
    does: 'Measures the grain of your footage and adds the same grain to a clean picture, so a 3D object sits in the shot instead of on top of it.',
    steps: [
      'Wire the picture that needs grain (for example the 3D Scene) into Picture.',
      'Wire the footage into Footage to match. Without it you get plain film grain.',
      'Amount 1 is the same strength as the footage. Raise or lower it, or change Size.',
      'Put it after your 3D is composited over the footage to grain both alike, or before to grain only the 3D.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture that needs grain here.' }],
    seeAlso: ['grain', 'lens-distortion', 'track-camera'],
  },
  keywords: ['grain', 'noise', 'match', 'footage', 'composite', 'film', 'sensor', 'integrate', 'vfx'],
  inputs: {
    image: { type: 'image', required: true, label: 'Picture' },
    reference: { type: 'image', label: 'Footage to match' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    amount: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Amount', hint: '1 = as strong as the grain in the footage. Without footage wired, 1 is a light film grain.' },
    size: { type: 'number', default: 1, min: 0.25, max: 4, step: 0.05, label: 'Size', hint: '1 = the same grain size as the footage (about 1.5 pixels without footage).' },
    only3d: { type: 'bool', default: true, label: 'Only on the 3D', hint: 'On: grain only where the picture is drawn. Off: grain over the empty parts too.' },
    animated: { type: 'bool', default: true, label: 'Animated', hint: 'The grain changes every frame, like real footage. It repeats exactly at the end of the loop.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
  },
  summary: (p) => `${Math.round(p.amount * 100)}% of the footage's grain${p.animated ? ' · animated' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    if (!src) return { image: src };
    if (p.amount <= 0) return { image: src };
    const ref = ctx.in.reference;
    const frame = p.animated ? loopFrame(ctx.time, 1) : 0;
    const stats = ref ? ctx.gpu.pass({ label: 'match-grain measure', size: { width: 1, height: 1 }, textures: { foot: ref }, wgsl: MEASURE, format: 'rgba16float' }) : null;
    const image = ctx.gpu.pass({
      label: 'match-grain',
      size: src,
      textures: { src, stats: stats ?? src },
      uniforms: {
        amount: p.amount,
        // the footage's own pixels, scaled to this picture when the two are shown at different sizes
        sizeScale: p.size * (ref ? src.width / Math.max(1, ref.width) : 1),
        fixedSigma: 0.05,
        fixedSize: 1.5 * p.size,
        measured: ref ? 1 : 0,
        only: p.only3d,
        seed: p.seed * 7.31 + frame * 1.618,
      },
      wgsl: GRAIN,
    });
    if (stats) ctx.gpu.recycle(stats);
    return { image };
  },
});
