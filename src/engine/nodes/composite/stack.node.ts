import { defineNode } from '../../define';
import { BLEND_MODES, BLEND_WGSL } from '../../lib/blend-modes';
import { readLayers, type LayerSettings } from '../../lib/stack-layers';
import { placedSpots } from '../../lib/spots-place';
import type { ImageValue, MaskValue, Spot } from '../../types';

export default defineNode({
  id: 'stack',
  family: 'combine',
  title: 'Stack Layers',
  category: 'composite',
  description: 'Layer many images on top of each other. The top row of the list is drawn on top, the bottom row sets the size. Each layer has a blend mode, opacity and an eye.',
  guide: {
    does: 'Layer many images on top of each other. The top row of the list is drawn on top, the bottom row sets the size. Each layer has a blend mode, opacity and an eye.',
    steps: [
      'Wire pictures into Layers. The first one is the bottom and sets the size; each new one goes on top.',
      'In the panel, give each layer a Blend mode and Opacity, or tap its eye to hide it. Its Mask button hides parts of it; Group with layer below packs layers into one row.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
      'Playing choppy? Open Do more and press Cache this shot: it stores every frame so the shot plays smoothly.',
    ],
    seeAlso: ['merge', 'depth-slice', 'parallax'],
  },
  keywords: ['layers', 'overlay', 'over', 'composite', 'combine', 'sandwich'],
  inputs: {
    images: { type: 'image', multi: true, label: 'Layers', order: 'top-first', firstNote: 'sets size', sizedByFirst: true, sizedBy: 'sizeFrom', keepGaps: true },
    // (one mask, for the top layer only)
    topMask: { type: 'mask', label: 'Top mask', visibleIf: () => false },
    // one per layer that has one: `params.layers[i].mask` says which wire is layer i's (lib/stack-layers.ts)
    masks: { type: 'mask', multi: true, keepGaps: true, label: 'Layer masks', visibleIf: () => false },
    // wired (a group): this picture's size is the frame, and the bottom layer is placed in it like the others
    sizeFrom: { type: 'image', label: 'Size from', visibleIf: () => false },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    fit: {
      type: 'enum',
      default: 'contain',
      options: [
        { value: 'contain', label: 'Fit inside' },
        { value: 'cover', label: 'Fill' },
        { value: 'stretch', label: 'Stretch' },
      ],
      label: 'Top size',
    },
    opacity: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Upper opacity', aka: ['Opacity', 'Top opacity'], hint: 'For every layer above the bottom one that has no opacity of its own.' },
    // per wire, bottom first (lib/stack-layers.ts); edited on the rows of the Layers list
    layers: { type: 'json', default: null },
  },
  summary: (p) => p.fit,
  render(ctx) {
    const layers = ctx.in.images as (ImageValue | null)[];
    // entry i is wire i; the first one that carries a picture is the bottom and sets the size
    const bottom = layers.findIndex((x) => x !== null);
    const first = layers[bottom];
    if (!first) return { image: null };
    const sized = (ctx.in.sizeFrom ?? null) as ImageValue | null;
    const base = sized ?? first;
    const { fit, opacity } = ctx.params;
    const set = readLayers(ctx.params.layers);
    const { topMask } = ctx.in;
    const masks = (ctx.in.masks ?? []) as (MaskValue | null)[];
    // the layer's own mask (`lm`), sampled over the frame, or where the layer sits when it was made from the layer
    const maskOf = (s: LayerSettings | null | undefined, at: string): { lm: MaskValue | null; times: string } => {
      const lm = s?.mask === undefined ? null : (masks[s.mask] ?? null);
      if (!lm) return { lm, times: '' };
      const v = `textureSampleLevel(lm, smp, ${s!.maskFit ? at : 'uv'}, 0.0).r`;
      return { lm, times: s!.maskInvert ? `(1.0 - ${v})` : v };
    };
    // with a size of its own the stack starts see-through, and the bottom layer goes through the same steps as the others
    let acc: ImageValue = sized ? ctx.gpu.pass({ label: 'stack-frame', size: base, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) : base;
    if (!sized) {
      // the bottom layer needs a pass of its own only when something was done to it
      const s = set[bottom];
      const mask = bottom === layers.length - 1 ? topMask : null;
      const amount = s?.hidden ? 0 : (s?.opacity ?? 1);
      const { lm, times } = maskOf(s, 'uv');
      if (amount < 1 || mask || lm) {
        acc = ctx.gpu.pass({
          label: 'stack-bottom',
          size: base,
          textures: { fg: base, m: mask, ...(lm ? { lm } : {}) },
          uniforms: { opacity: amount },
          wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var f = textureSampleLevel(fg, smpNearest, uv, 0.0) * u.opacity;
  ${mask ? 'f *= textureSampleLevel(m, smp, uv, 0.0).r;' : ''}${lm ? `\n  f *= ${times};` : ''}
  return f;
}`,
        });
      }
    }
    for (let i = sized ? bottom : bottom + 1; i < layers.length; i++) {
      const fg = layers[i];
      const s = set[i];
      // (the bottom layer is full unless it says otherwise; Upper opacity is for those above it)
      const upper = i === bottom ? 1 : opacity;
      if (!fg || s?.hidden) continue;
      const mode = BLEND_MODES.findIndex((m) => m.value === (s?.blend ?? 'normal'));
      const mask = i === layers.length - 1 ? topMask : null;
      let sx = 1;
      let sy = 1;
      if (fit !== 'stretch') {
        const k = fit === 'contain' ? Math.min(base.width / fg.width, base.height / fg.height) : Math.max(base.width / fg.width, base.height / fg.height);
        sx = (fg.width * k) / base.width;
        sy = (fg.height * k) / base.height;
      }
      const same = fg.width === base.width && fg.height === base.height;
      const prev: ImageValue = acc;
      const { lm, times } = maskOf(s, 'fuv');
      const sample = same ? 'textureSampleLevel(fg, smpNearest, fuv, 0.0)' : 'sampleCrisp(fg, fuv, vec2f(textureDimensions(fg)) / (u.fsize * u.size))';
      if (s?.blend === 'replace') {
        // the layer instead of what is below, alpha included; where the layer does not reach it is see-through
        acc = ctx.gpu.pass({
          label: 'stack-replace',
          size: base,
          textures: { bg: prev, fg, m: mask, ...(lm ? { lm } : {}) },
          uniforms: { fsize: [sx, sy], opacity: s.opacity ?? upper },
          wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let b = textureSampleLevel(bg, smpNearest, uv, 0.0);
  let fuv = (uv - 0.5) / u.fsize + 0.5;
  var f = vec4f(0.0);
  if (fuv.x >= 0.0 && fuv.y >= 0.0 && fuv.x <= 1.0 && fuv.y <= 1.0) { f = ${sample}; }
  return mix(b, f, u.opacity${mask ? ' * textureSampleLevel(m, smp, uv, 0.0).r' : ''}${lm ? ` * ${times}` : ''});
}`,
        });
        continue;
      }
      acc = ctx.gpu.pass({
        label: 'stack',
        size: base,
        textures: { bg: prev, fg, m: mask, ...(lm ? { lm } : {}) },
        uniforms: { fsize: [sx, sy], opacity: s?.opacity ?? upper, mode },
        wgsl: /* wgsl */ `${mode ? BLEND_WGSL : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let b = textureSampleLevel(bg, smpNearest, uv, 0.0);
  let fuv = (uv - 0.5) / u.fsize + 0.5;
  if (fuv.x < 0.0 || fuv.y < 0.0 || fuv.x > 1.0 || fuv.y > 1.0) { return b; }
  ${mask || lm || mode ? 'var' : 'let'} f = ${sample} * u.opacity;
  ${mask ? 'f *= textureSampleLevel(m, smp, uv, 0.0).r;' : ''}${lm ? `\n  f *= ${times};` : ''}
  ${
    mode
      ? `let bs = unpremul(b); let fs = unpremul(f);
  // blend where both exist, the layer itself where nothing is below
  let mixed = mix(fs.rgb, clamp(blend(i32(u.mode), bs.rgb, fs.rgb), vec3f(0.0), vec3f(1.0)), bs.a);
  return vec4f(mixed * f.a + b.rgb * (1.0 - f.a), f.a + b.a * (1.0 - f.a));`
      : 'return f + b * (1.0 - f.a);'
  }
}`,
      });
    }
    // what can be clicked stays clickable, upper layers last (they win a hit); a hidden layer has nothing to click
    const spots: Spot[] = [];
    for (let i = bottom; i < layers.length; i++) {
      const fg = layers[i];
      const s = set[i];
      if (!fg?.spots?.length || s?.hidden || (s?.opacity ?? (i === bottom ? 1 : opacity)) <= 0) continue;
      const k = fit === 'contain' ? Math.min(base.width / fg.width, base.height / fg.height) : Math.max(base.width / fg.width, base.height / fg.height);
      const scale: [number, number] = fit === 'stretch' || (i === bottom && !sized) ? [1, 1] : [(fg.width * k) / base.width, (fg.height * k) / base.height];
      spots.push(...placedSpots(fg.spots, scale));
    }
    if (!spots.length && !acc.spots) return { image: acc };
    const { spots: _old, ...bare } = acc;
    return { image: spots.length ? { ...bare, spots } : bare };
  },
});
