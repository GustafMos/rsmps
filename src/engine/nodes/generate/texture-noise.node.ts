import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { TEX_EVOLUTION_PARAM, TEX_SEED_PARAM, TEX_SIZE_PARAM, TEX_WGSL, texSize } from '../../lib/gen-texture';
import { rateClock, rateTurns } from '../../lib/rate-clock';

const KINDS = ['soft', 'ridged', 'billow', 'cells', 'cracks', 'grain'] as const;

export default defineNode({
  id: 'texture-noise',
  title: 'Texture Noise',
  category: 'generate',
  description: 'A noise picture that repeats without a seam, for materials: soft clouds, ridges, cells, cracks or fine grain. Square, at its own resolution.',
  guide: {
    does: 'A noise picture that repeats without a seam: soft, ridged, billow, cells, cracks or grain. For rust, leather, concrete, dirt and brush marks.',
    steps: [
      'It already works on its own. Pick a Kind and set Scale.',
      'Stretch X or Stretch Y turns the spots into streaks: brush marks, wood fibres.',
      'Wire the Image into a Material (Roughness, Height map or Color map), or into Mix Material as the Mix.',
    ],
    seeAlso: ['texture-tiles', 'texture-wave', 'gradient-map'],
  },
  keywords: ['seamless', 'tileable', 'tiling', 'fbm', 'clouds', 'voronoi', 'worley', 'musgrave', 'cracks', 'grain', 'rust', 'dirt', 'leather', 'concrete', 'material', 'pbr', 'texture'],
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    kind: {
      type: 'enum',
      default: 'soft',
      label: 'Kind',
      options: [
        { value: 'soft', label: 'Soft' },
        { value: 'ridged', label: 'Ridged' },
        { value: 'billow', label: 'Billow' },
        { value: 'cells', label: 'Cells' },
        { value: 'cracks', label: 'Cracks' },
        { value: 'grain', label: 'Grain' },
      ],
    },
    scale: { type: 'number', default: 6, min: 1, max: 256, softMax: 64, step: 1, integer: true, label: 'Scale', hint: 'How many cells across the picture.', visibleIf: (p) => p.kind !== 'grain' },
    stretchX: { type: 'number', default: 1, min: 1, max: 64, step: 1, integer: true, label: 'Stretch X', aka: ['streaks', 'brush'], hint: 'Draws the pattern out sideways.' },
    stretchY: { type: 'number', default: 1, min: 1, max: 64, step: 1, integer: true, label: 'Stretch Y', hint: 'Draws the pattern out downwards.' },
    detail: { type: 'number', default: 5, min: 1, max: 10, step: 1, integer: true, label: 'Detail', visibleIf: (p) => p.kind !== 'grain' },
    roughness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', hint: 'How strong the fine detail is.', visibleIf: (p) => p.kind !== 'grain' },
    distortion: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Distortion', hint: 'The noise bends itself.', visibleIf: (p) => p.kind !== 'grain' },
    contrast: { type: 'number', default: 1, min: 0, max: 8, softMax: 4, step: 0.01, label: 'Contrast' },
    brightness: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Brightness' },
    seed: TEX_SEED_PARAM,
    evolution: { ...TEX_EVOLUTION_PARAM, visibleIf: (p) => p.kind !== 'grain' },
    colorA: { type: 'color', default: [0, 0, 0, 1], label: 'Color A', perPixel: true },
    colorB: { type: 'color', default: [1, 1, 1, 1], label: 'Color B', perPixel: true },
    size: TEX_SIZE_PARAM,
  },
  summary: (p) => `${p.kind} · ${p.size} px`,
  render(ctx) {
    const p = ctx.params;
    const size = texSize(p.size);
    const turns = p.kind !== 'grain' && p.evolution > 0 ? rateTurns(rateClock(ctx.time, p, 'evolution')) : 0;
    const cs = colorSources(ctx, ['colorA', 'colorB']);
    const image = ctx.gpu.pass({
      label: 'texture-noise',
      size,
      textures: cs.textures,
      uniforms: {
        ...cs.uniforms,
        kind: KINDS.indexOf(p.kind), per: [p.scale * p.stretchY, p.scale * p.stretchX], stretch: [p.stretchX, p.stretchY],
        detail: p.detail, gain: p.roughness, distort: p.distortion, contrast: p.contrast, bright: p.brightness, seed: p.seed, turns: turns - Math.floor(turns),
      },
      wgsl: cs.wgsl + TEX_WGSL + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let kind = i32(u.kind + 0.5);
  let s = i32(u.seed) * 7919 + 11;
  let oct = i32(u.detail + 0.5);
  let gain = u.gain * 0.9 + 0.05;
  // stretched in X = fewer cells across than down
  let per = vec2i(u.per + 0.5);
  var v = 0.0;
  if (kind == 5) {
    let n = max(vec2i(floor(u.size / u.stretch)), vec2i(1));
    let c = vec2i(floor(uv * vec2f(n)));
    v = th(tw(c.x, n.x), tw(c.y, n.y), s);
  } else {
    let q = twarp(uv, per, u.distort * 1.2 / f32(max(per.x, per.y)), 3, s, u.turns);
    if (kind == 0) {
      v = 0.5 + 0.62 * tfbm(q, per, oct, gain, s, u.turns);
    } else if (kind == 1 || kind == 2) {
      var pr = per;
      var amp = 1.0;
      var norm = 0.0;
      for (var o = 0; o < oct; o++) {
        if (o > 0 && f32(max(pr.x, pr.y)) * 2.0 > u.size.x) { break; }
        var n = abs(tgn(q * vec2f(pr), pr, s + o * 101, u.turns));
        if (kind == 1) { n = 1.0 - clamp(n * 1.3, 0.0, 1.0); n = n * n * n; } else { n = clamp(n * 1.6, 0.0, 1.0); }
        v += amp * n;
        norm += amp;
        amp *= gain;
        pr *= 2;
      }
      v /= norm;
    } else {
      // cells and cracks: the detail bends their borders into ragged ones
      let w = twarp(q, per * 3, select(0.0, u.gain * 0.5, oct > 1) / f32(max(per.x, per.y)), max(oct - 1, 1), s + 50, u.turns);
      let c = tcells(w * vec2f(per), per, s, u.turns);
      v = select(c.f1 * 0.9, c.f2 - c.f1, kind == 4);
    }
  }
  v = clamp((v - 0.5) * u.contrast + 0.5 + u.bright, 0.0, 1.0);
  return premul(mix(colorA_at(uv), colorB_at(uv), v));
}`,
    });
    return { image };
  },
});
