import { defineNode } from '../../define';
import { TERRAIN_SPLIT_WGSL, terrainTex } from '../../lib/terrain';

/** Slope Mask: white where the land is steep (cliffs, rock faces) or flat (meadows, plateaus). */
export default defineNode({
  id: 'terrain-slope-mask',
  title: 'Slope Mask',
  category: 'terrain',
  description: 'A mask of how steep the land is: white on cliffs and rock faces, or on flat ground. Use it in Combine Terrains or as the mask of any effect.',
  guide: {
    does: 'Marks the steep parts of the land in white (or, with other numbers, the flat parts).',
    steps: [
      'Wire a terrain into Terrain. The viewer shows the mask from above.',
      'From and To choose which slopes turn white, in degrees: 0° is flat, 90° is a sheer wall.',
      'Wire Mask into Combine Terrains’ Where, or into the Mask of any picture effect.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to measure.' }],
    seeAlso: ['terrain-height-mask', 'terrain-combine'],
  },
  keywords: ['terrain', 'slope', 'mask', 'steep', 'cliff', 'rock', 'flat', 'angle', 'gradient', 'select'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  defaultPins: ['from', 'to'],
  params: {
    from: { type: 'number', default: 35, min: 0, max: 90, step: 1, unit: 'deg', label: 'From', hint: 'Gentlest slope that is white. 0° = flat.' },
    to: { type: 'number', default: 90, min: 0, max: 90, step: 1, unit: 'deg', label: 'To', hint: 'Steepest slope that is white. 90° = a sheer wall.' },
    softness: { type: 'number', default: 5, min: 0, max: 30, step: 1, unit: 'deg', label: 'Softness', hint: 'How gently the white fades out at the edges.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to measure it' : `White on slopes ${p.from}°–${p.to}°`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const mask = ctx.gpu.passMask({
      label: 'terrain-slope-mask',
      size: { width: src.size, height: src.size, unit: 1 },
      textures: { src: terrainTex(src) },
      uniforms: { lo: p.from as number, hi: p.to as number, soft: Math.max(0.05, p.softness as number), texel: 1 / src.size },
      wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn hgt(uv: vec2f) -> f32 { return th(textureSampleLevel(src, smp, uv, 0.0)); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let e = u.texel;
  // the steepness Terrain 3D shows at its default Width and Height: a rise of 1 over the whole tile is a slope of 0.25
  let gx = (hgt(uv + vec2f(e, 0.0)) - hgt(uv - vec2f(e, 0.0))) / (2.0 * e) * 0.25;
  let gy = (hgt(uv + vec2f(0.0, e)) - hgt(uv - vec2f(0.0, e))) / (2.0 * e) * 0.25;
  let deg = degrees(atan(length(vec2f(gx, gy))));
  let m = smoothstep(u.lo - u.soft, u.lo + u.soft, deg) * (1.0 - smoothstep(u.hi - u.soft, u.hi + u.soft, deg));
  return vec4f(vec3f(m), 1.0);
}`,
    });
    return { mask };
  },
});
