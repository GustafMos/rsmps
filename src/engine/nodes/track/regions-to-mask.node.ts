import { defineNode } from '../../define';
import { validRegions } from '../../lib/track-core';
import { MAX_REGIONS, REGION_WGSL, regionTable } from '../../lib/track-gpu';
import { SHAPE_WGSL, regionShapeTable } from '../../lib/region-shape';

const SHAPES = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'rounded', label: 'Rounded rectangle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'object', label: 'Object shape' },
] as const;

export default defineNode({
  id: 'regions-to-mask',
  title: 'Regions To Mask',
  category: 'track',
  description:
    'Draws the regions as a mask (white inside). Plug the mask into the Mask socket of ANY effect node to apply that effect only to the tracked parts of the image.',
  keywords: ['mask', 'regions', 'apply', 'effect', 'only', 'tracked', 'rasterise', 'rasterize', 'shape', 'matte'],
  guide: {
    does: 'Makes a black and white mask that is white inside the regions, so any effect can be limited to them.',
    steps: [
      'Wire your picture into Picture (size only): only its size is used.',
      'Wire regions into Regions (boxes).',
      'Wire the Mask output into the Mask socket of any effect node.',
    ],
    needs: [
      { input: 'image', hint: 'Only its size is used, so the mask fits the picture.' },
      { input: 'regions', hint: 'The boxes that become white in the mask.' },
    ],
    seeAlso: ['region-fx', 'detect-motion', 'track'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Picture (size only)' },
    regions: { type: 'regions', required: true, label: 'Regions (boxes)' },
  },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    shape: {
      type: 'enum',
      default: 'rect',
      options: SHAPES,
      label: 'Shape',
      optionHints: { object: 'Follows the real outline of each thing, when the regions have one (Blob Tracker and Regions From Mask make them). A region with no outline stays a rectangle.' },
    },
    corner: { type: 'number', default: 24, min: 0, max: 500, step: 1, unit: 'px', label: 'Corner radius', visibleIf: (p) => p.shape === 'rounded' },
    feather: { type: 'number', default: 0, min: 0, max: 300, step: 0.5, unit: 'px', label: 'Feather', hint: 'Softens the edge. For a rectangle it is centered on the box edge.' },
    limit: { type: 'number', default: 0, min: 0, max: MAX_REGIONS, step: 1, integer: true, label: 'First N', hint: '0 = all.' },
    invert: { type: 'bool', default: false, label: 'Invert' },
  },
  summary: (p) => `${p.shape}${p.feather > 0 ? ` · feather ${p.feather}` : ''}`,
  render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    let items = validRegions(ctx.in.regions.items);
    if (p.limit > 0) items = items.slice(0, p.limit);
    items = items.slice(0, MAX_REGIONS);
    // Object shape: the outlines as a small table, and one more row next to the boxes. With no outline anywhere this is a plain rectangle mask, as before.
    const table = p.shape === 'object' ? regionShapeTable(ctx.gpu, items.map((r) => r.shape)) : null;
    const regs = regionTable(ctx.gpu, items.map((r) => r.box), table ? [table.info] : []);
    const mask = ctx.gpu.passMask({
      label: 'regions-to-mask',
      size: img,
      textures: { regs, ...(table ? { shp: table } : {}) },
      uniforms: { n: items.length, shape: p.shape === 'rect' || p.shape === 'object' ? 0 : p.shape === 'rounded' ? 1 : 2, corner: p.corner, feather: Math.max(p.feather, 1), inv: p.invert },
      wgsl: /* wgsl */ `
${REGION_WGSL}
${table ? SHAPE_WGSL : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var m = 0.0;
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let b = regBox(i) * vec4f(u.size, u.size);
    let c = (b.xy + b.zw) * 0.5;
    let hs = max((b.zw - b.xy) * 0.5, vec2f(0.0));
    let p = px - c;
    ${table ? `let si = regExtra(i, 0);
    if (si.x > 0.5) {
      if (abs(p.x) > hs.x || abs(p.y) > hs.y) { continue; }
      let sw = i32(si.y);
      let sh = i32(si.z);
      let q = p / (2.0 * max(hs, vec2f(0.5))) + vec2f(0.5);
      m = max(m, regShape(i, sw, sh, q, shpSoft(2.0 * hs, sw, sh, u.feather)));
      continue;
    }` : ''}
    var d = 0.0;
    if (u.shape < 0.5) { d = sdBox(p, hs); }
    else if (u.shape < 1.5) { d = sdRoundBox(p, hs, u.corner); }
    else { d = sdEllipse(p, hs); }
    m = max(m, clamp(0.5 - d / u.feather, 0.0, 1.0));
  }
  if (u.inv > 0.5) { m = 1.0 - m; }
  return vec4f(m, m, m, 1.0);
}`,
    });
    return { mask };
  },
});
