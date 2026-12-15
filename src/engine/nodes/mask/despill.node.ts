import { defineNode } from '../../define';
import { colorSources, wiredColor } from '../../lib/color-source';

/**
 * Removes the colour cast a keyed backdrop leaves on the subject (green/blue fringe, reflected light).
 * The key colour is normalised to per-channel weights k' (0..1): the key's own channels are limited
 * to the average (or max) of the remaining channels, exactly like the classic "green = min(green, (red+blue)/2)".
 * It generalises to any key colour (cyan limits g and b against r, and so on).
 */
export default defineNode({
  id: 'despill',
  title: 'Despill',
  category: 'mask',
  description: 'Removes the color cast of a key color (green or blue screen spill) from the image edges.',
  guide: {
    does: 'Removes the color cast of a key color (green or blue screen spill) from the image edges.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a mask into Mask (optional).',
      'Change Key color, Amount and Limit in the panel until it looks right. Key color: Wire a picture of the empty backdrop (a clean plate) to remove the cast pixel by pixel.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['key-color'],
  },
  keywords: ['spill', 'green screen', 'fringe', 'cast', 'chroma', 'decontaminate'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    key: { type: 'color', default: [0.0, 0.7, 0.25, 1], label: 'Key color', perPixel: true, hint: 'Wire a picture of the empty backdrop (a clean plate) to remove the cast pixel by pixel.' },
    amount: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount' },
    limit: {
      aka: ['Average of others', 'Max of others'],
      type: 'enum',
      default: 'average',
      options: [
        { value: 'average', label: 'Average' },
        { value: 'max', label: 'Maximum' },
      ],
      label: 'Limit',
    },
    keepLuma: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Keep brightness', hint: 'Adds back the brightness lost by removing the cast.' },
  },
  summary: (p) => `${Math.round(p.amount * 100)}%`,
  render(ctx) {
    const p = ctx.params;
    const cs = colorSources(ctx, ['key']);
    if (p.amount <= 0) return { image: ctx.in.image };
    if (!wiredColor(ctx, 'key') && Math.max(p.key[0], p.key[1], p.key[2]) - Math.min(p.key[0], p.key[1], p.key[2]) < 0.02) return { image: ctx.in.image };
    const image = ctx.gpu.pass({
      label: 'despill',
      size: ctx.in.image,
      textures: { src: ctx.in.image, ...cs.textures },
      uniforms: { ...cs.uniforms, amount: p.amount, useMax: p.limit === 'max', keep: p.keepLuma },
      wgsl: cs.wgsl + /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = unpremul(textureSampleLevel(src, smpNearest, uv, 0.0));
  // Channels where the key is strong count as "key channels"; weak ones (the blue in a typical green screen) are limiters.
  let kc = key_at(uv).rgb;
  let klo = min(kc.r, min(kc.g, kc.b));
  let khi = max(kc.r, max(kc.g, kc.b));
  if (khi - klo < 0.02) { return premul(s); }
  let kw = smoothstep(vec3f(0.45), vec3f(0.75), (kc - vec3f(klo)) / (khi - klo));
  let x = s.rgb;
  let inv = vec3f(1.0) - kw;
  let keyAvg = dot(x, kw) / max(kw.x + kw.y + kw.z, 1e-4);
  let otherAvg = dot(x, inv) / max(inv.x + inv.y + inv.z, 1e-4);
  let otherMax = max(max(x.r * step(0.5, inv.x), x.g * step(0.5, inv.y)), x.b * step(0.5, inv.z));
  let useMx = u.useMax > 0.5;
  let other = select(otherAvg, otherMax, useMx);
  let spill = max(0.0, keyAvg - other);
  var y = x - u.amount * spill * kw;
  y += (luma(x) - luma(y)) * u.keep * u.amount;
  return premul(vec4f(clamp(y, vec3f(0.0), vec3f(1.0)), s.a));
}`,
    });
    return { image };
  },
});
