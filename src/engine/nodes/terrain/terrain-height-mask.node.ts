import { defineNode } from '../../define';
import { TERRAIN_SPLIT_WGSL, terrainTex } from '../../lib/terrain';

/** Height Mask: white where the land is between two heights (the snowy tops, the valley floors...). */
export default defineNode({
  id: 'terrain-height-mask',
  title: 'Height Mask',
  category: 'terrain',
  description: 'A mask of the land between two heights: white on the high tops, or on the valley floors. Use it in Combine Terrains or as the mask of any effect.',
  guide: {
    does: 'Marks the parts of the land that are high (or low) in white, the rest in black.',
    steps: [
      'Wire a terrain into Terrain. The viewer shows the mask from above.',
      'From and To choose the band of heights that turns white; Softness fades its edges.',
      'Wire Mask into Combine Terrains’ Where, or into the Mask of any picture effect.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to measure.' }],
    seeAlso: ['terrain-slope-mask', 'terrain-combine'],
  },
  keywords: ['terrain', 'height', 'mask', 'altitude', 'elevation', 'snow line', 'valley', 'peaks', 'select', 'band'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  defaultPins: ['from', 'to'],
  params: {
    from: { type: 'number', default: 0.6, min: -0.5, max: 1.5, step: 0.01, label: 'From', hint: 'Lowest height that is white. 0 = the lowest ground, 1 = the tallest peaks.' },
    to: { type: 'number', default: 1.5, min: -0.5, max: 1.5, step: 0.01, label: 'To', hint: 'Highest height that is white.' },
    softness: { type: 'number', default: 0.1, min: 0, max: 0.5, step: 0.01, label: 'Softness', hint: 'How gently the white fades out at the edges.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to measure it' : `White from ${p.from} to ${p.to}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const mask = ctx.gpu.passMask({
      label: 'terrain-height-mask',
      size: { width: src.size, height: src.size, unit: 1 },
      textures: { src: terrainTex(src) },
      uniforms: { lo: p.from as number, hi: p.to as number, soft: Math.max(0.0005, p.softness as number) },
      wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let h = th(textureSampleLevel(src, smpNearest, uv, 0.0));
  let m = smoothstep(u.lo - u.soft, u.lo + u.soft, h) * (1.0 - smoothstep(u.hi - u.soft, u.hi + u.soft, h));
  return vec4f(vec3f(m), 1.0);
}`,
    });
    return { mask };
  },
});
