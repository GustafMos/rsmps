import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, terrainPass, terrainTex, withPreview } from '../../lib/terrain';

/** Terrain Levels: taller or flatter land, raised or lowered, with flattened valleys or cut-off peaks. */
export default defineNode({
  id: 'terrain-levels',
  title: 'Terrain Levels',
  category: 'terrain',
  description: 'Changes the heights of the land: taller or flatter, raised or sunk, valleys filled flat, peaks cut off, or turned upside down.',
  guide: {
    does: 'Adjusts how high the land is, without changing its shape from above.',
    steps: [
      'Wire a terrain into Terrain and this node’s Terrain onward.',
      'Height makes everything taller or flatter. Raise lifts or sinks the whole land.',
      'Flat valleys fills the low ground flat (good with water); Cut peaks flattens the tops into plateaus.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to adjust.' }],
    seeAlso: ['terrain-terraces', 'terrain-combine', 'terrain-3d'],
  },
  keywords: ['terrain', 'levels', 'height', 'scale', 'flatten', 'clamp', 'raise', 'lower', 'invert', 'plateau', 'curve', 'contrast'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['heightScale', 'raise'],
  params: {
    heightScale: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, label: 'Height', hint: '1 = unchanged, 2 = twice as tall, 0.5 = half as tall.' },
    raise: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Raise', hint: 'Lifts (or with minus, sinks) the whole land.' },
    floor: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Flat valleys', hint: 'Everything lower than this is filled flat. 0 = off.' },
    ceiling: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Cut peaks', hint: 'Everything higher than this is cut flat. 1 = off.' },
    invert: { type: 'bool', default: false, label: 'Upside down', hint: 'Peaks become pits and valleys become ridges.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to adjust it' : `Height ×${p.heightScale}${p.raise ? ` · raise ${p.raise}` : ''}${p.invert ? ' · upside down' : ''}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const terrain = terrainPass(ctx, {
      label: 'terrain-levels',
      from: src,
      size: src.size,
      textures: { src: terrainTex(src) },
      uniforms: { k: p.heightScale as number, raise: p.raise as number, lo: p.floor as number, hi: p.ceiling as number, inv: p.invert === true },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  var h = textureSampleLevel(src, smpNearest, uv, 0.0).r;
  if (u.inv > 0.5) { h = 1.0 - h; }
  // soft clamps so the edge of a filled valley or a cut peak is not a hard crease
  let lo = u.lo; let hi = max(u.hi, u.lo + 0.001);
  if (lo > 0.0) { let d = h - lo; h = lo + 0.5 * (d + sqrt(d * d + 0.0004)); }
  if (hi < 1.0) { let d = hi - h; h = hi - 0.5 * (d + sqrt(d * d + 0.0004)); }
  return h * u.k + u.raise;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
