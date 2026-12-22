import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { TEX_EVOLUTION_PARAM, TEX_SEED_PARAM, TEX_SIZE_PARAM, TEX_WGSL, texSize } from '../../lib/gen-texture';
import { rateClock, rateTurns } from '../../lib/rate-clock';

const KINDS = ['bands', 'rings', 'wood', 'marble'] as const;

export default defineNode({
  id: 'texture-wave',
  title: 'Texture Wave',
  category: 'generate',
  description: 'Stripes that repeat without a seam, for materials: bands, rings, wood figure with pores, or marble veins. The stripes run left to right.',
  guide: {
    does: 'Seamless stripes for materials: Bands, Rings, Wood figure or Marble veins. Color A is the body, Color B the lines.',
    steps: [
      'Pick a Kind: Wood figure for boards, Marble veins for stone.',
      'Set Count (rings or veins across) and Distortion, then the two colors.',
      'Wire the Image into a Material Color map. The lines run along the Material\'s Texture runs along.',
    ],
    seeAlso: ['texture-noise', 'texture-tiles', 'gradient-map'],
  },
  keywords: ['seamless', 'tileable', 'tiling', 'stripes', 'wood', 'oak', 'grain', 'timber', 'marble', 'stone', 'veins', 'rings', 'material', 'pbr', 'texture'],
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    kind: {
      type: 'enum',
      default: 'wood',
      label: 'Kind',
      options: [
        { value: 'bands', label: 'Bands' },
        { value: 'rings', label: 'Rings' },
        { value: 'wood', label: 'Wood figure' },
        { value: 'marble', label: 'Marble veins' },
      ],
    },
    count: { type: 'number', default: 9, min: 1, max: 128, softMax: 48, step: 1, integer: true, label: 'Count', hint: 'Rings, bands or veins across the picture.' },
    distortion: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Distortion' },
    detail: { type: 'number', default: 4, min: 1, max: 8, step: 1, integer: true, label: 'Detail' },
    sharpness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Sharpness', hint: 'Soft waves to hard lines.' },
    pores: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Pores', hint: 'The small dark dashes of open wood such as oak.', visibleIf: (p) => p.kind === 'wood' },
    seed: TEX_SEED_PARAM,
    evolution: TEX_EVOLUTION_PARAM,
    colorA: { type: 'color', default: [0.76, 0.58, 0.36, 1], label: 'Color A', perPixel: true },
    colorB: { type: 'color', default: [0.36, 0.22, 0.11, 1], label: 'Color B', perPixel: true },
    size: TEX_SIZE_PARAM,
  },
  summary: (p) => `${p.kind} · ${p.count} · ${p.size} px`,
  render(ctx) {
    const p = ctx.params;
    const size = texSize(p.size);
    const turns = p.evolution > 0 ? rateTurns(rateClock(ctx.time, p, 'evolution')) : 0;
    const cs = colorSources(ctx, ['colorA', 'colorB']);
    const image = ctx.gpu.pass({
      label: 'texture-wave',
      size,
      textures: cs.textures,
      uniforms: {
        ...cs.uniforms,
        kind: KINDS.indexOf(p.kind), count: p.count, distort: p.distortion, detail: p.detail, sharp: p.sharpness, pores: p.pores, seed: p.seed, turns: turns - Math.floor(turns),
      },
      wgsl: cs.wgsl + TEX_WGSL + /* wgsl */ `
/** A smooth wave 0..1 of period 1, squared off by the sharpness. */
fn twave(t: f32, aa: f32) -> f32 {
  let w = 0.5 - 0.5 * cos(t * TAU);
  let k = max(0.5 * (1.0 - u.sharp), aa);
  return smoothstep(0.5 - k, 0.5 + k, w);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let kind = i32(u.kind + 0.5);
  let s = i32(u.seed) * 7919 + 23;
  let oct = i32(u.detail + 0.5);
  let n = i32(u.count + 0.5);
  let aa = 3.0 * u.count / u.size.x;
  var v = 0.0;
  if (kind == 0) {
    v = twave(uv.y * u.count + u.distort * 1.4 * tfbm(uv, vec2i(3, 3), oct, 0.5, s, u.turns), aa);
  } else if (kind == 1) {
    let q = twarp(uv, vec2i(3, 3), u.distort * 0.12, oct, s, u.turns);
    v = twave(length(fract(q) - 0.5) * u.count, aa);
  } else if (kind == 2) {
    // a sawn board: the growth rings are cut at a slant, which gives long nested arches, straighter toward the edges
    let arch = tfbm(uv, vec2i(2, 3), 2, 0.4, s, u.turns);
    let sway = tfbm(uv, vec2i(3, 6), 2, 0.5, s + 5, u.turns);
    let wig = tfbm(uv, vec2i(14, 56), max(oct - 2, 1), 0.55, s + 9, u.turns);
    // uneven years: the spacing wanders down the board
    let years = tgn(vec2f(0.5, uv.y * f32(max(n / 2, 2))), vec2i(1, max(n / 2, 2)), s + 13, u.turns);
    let mid = uv.y - 0.5 + u.distort * (arch * 0.14 + sway * 0.04);
    let along = max(1, (n * 2 + 2) / 5);
    let t = f32(n) * 0.5 * (1.0 - cos(TAU * mid)) * 0.9 + uv.y * f32(n / 8) + uv.x * f32(along) + u.distort * sway * 1.2 + wig * 0.2 + years * 0.55;
    let f = t - floor(t);
    let weight = 0.6 + 0.4 * tvn(uv * vec2f(3.0, 24.0), vec2i(3, 24), s + 1);
    let edge = max(aa, mix(0.2, 0.04, u.sharp));
    let late = smoothstep(mix(0.2, 0.62, u.sharp), 0.96, f) * (1.0 - smoothstep(1.0 - edge * 0.5, 1.0, f)) + (1.0 - smoothstep(0.0, edge * 0.5, f)) * 0.5;
    // fibres: fine streaks along the board
    let fib = tvn(uv * vec2f(48.0, 384.0), vec2i(48, 384), s + 2) - 0.5;
    let fib2 = tvn(uv * vec2f(12.0, 128.0), vec2i(12, 128), s + 3) - 0.5;
    // pores: short dark dashes, crowded at the start of each year
    let pp = vec2f(uv.x * 56.0, (uv.y + wig * 0.22 / u.count) * 420.0);
    let dash = tvn(pp, vec2i(56, 420), s + 4);
    let early = 1.0 - smoothstep(0.05, 0.45, f);
    let pore = smoothstep(0.68, 0.84, dash) * (0.3 + 0.7 * early) * u.pores;
    let cloud = tfbm(uv, vec2i(2, 5), 3, 0.5, s + 6, u.turns);
    v = 0.18 + late * 0.62 * weight + fib * 0.28 + fib2 * 0.24 + cloud * 0.22 + pore * 0.75;
  } else {
    let warp = vec2f(tfbm(uv, vec2i(3, 3), oct + 2, 0.55, s, u.turns), tfbm(uv, vec2i(3, 3), oct + 2, 0.55, s + 1, u.turns));
    let q = uv + warp * u.distort * 0.35;
    let width = mix(0.35, 0.05, u.sharp);
    let big = abs(sin(PI * ((q.x + q.y) * u.count + 0.7 * tfbm(q, vec2i(4, 4), 3, 0.5, s + 2, u.turns))));
    let small = abs(tfbm(q + warp * 0.1, vec2i(n * 2, n * 2), 4, 0.55, s + 3, u.turns));
    let big2 = abs(sin(PI * (q.x * u.count - q.y * u.count + 1.3 * tfbm(q, vec2i(3, 3), 3, 0.5, s + 4, u.turns))));
    let fade = 0.5 + tfbm(uv, vec2i(3, 3), 3, 0.5, s + 5, u.turns);
    let cloud = 0.5 + tfbm(q, vec2i(5, 5), 5, 0.6, s + 6, u.turns);
    v = (1.0 - smoothstep(0.0, width, big2)) * clamp(fade, 0.0, 1.0)
      + (1.0 - smoothstep(0.0, width * 0.5, big)) * clamp(1.0 - fade, 0.0, 1.0) * 0.6
      + (1.0 - smoothstep(0.0, width * 0.35, small)) * 0.25 + cloud * cloud * 0.22;
  }
  return premul(mix(colorA_at(uv), colorB_at(uv), clamp(v, 0.0, 1.0)));
}`,
    });
    return { image };
  },
});
