import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, resampleTerrain, terrainPass, terrainTex, withPreview } from '../../lib/terrain';

const MODES: Record<string, string> = { add: 'Add on top', max: 'Highest wins', min: 'Lowest wins', blend: 'Blend', subtract: 'Dig out', multiply: 'Multiply' };
const MODE_ID: Record<string, number> = { add: 0, max: 1, min: 2, blend: 3, subtract: 4, multiply: 5 };

/** Combine Terrains: two terrains into one (a volcano on top of hills, mountains only where a mask says...). */
export default defineNode({
  id: 'terrain-combine',
  title: 'Combine Terrains',
  category: 'terrain',
  description: 'Puts two terrains together: one on top of the other, the higher of the two, a blend, or one dug out of the other. A mask can limit where the second one goes.',
  guide: {
    does: 'Joins two pieces of land into one, for example a volcano standing in rolling hills.',
    steps: [
      'Wire the main land into Base and the land to add into Add.',
      'Pick how they join: Add on top, Highest wins, Lowest wins, Blend, Dig out or Multiply. Amount sets how much of the second one shows.',
      'Optional: wire a mask (Height Mask, Slope Mask or any mask) into Where to use the second land only in the white parts.',
    ],
    needs: [
      { input: 'base', hint: 'The main land.' },
      { input: 'add', hint: 'The land to join onto it.' },
    ],
    seeAlso: ['terrain-shape', 'terrain-height-mask', 'terrain-3d'],
  },
  keywords: ['terrain', 'combine', 'merge', 'mix', 'blend', 'add', 'layer', 'max', 'min', 'subtract', 'join', 'stack'],
  inputs: {
    base: { type: 'terrain', required: true, label: 'Base' },
    add: { type: 'terrain', required: true, label: 'Add' },
    mask: { type: 'mask', label: 'Where' },
  },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['mode', 'amount'],
  params: {
    mode: { type: 'enum', default: 'add', label: 'Join', options: Object.entries(MODES).map(([value, label]) => ({ value, label })) },
    amount: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: 'Amount', hint: 'How strong the second land is. In Blend: 0 = only Base, 1 = only Add.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('base')) return 'Wire the main land into Base';
    if (wired && !wired.has('add')) return 'Wire a second land into Add';
    return `${MODES[p.mode as string] ?? 'Add'} · ${p.amount}${wired?.has('mask') ? ' · masked' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const base = ctx.in.base;
    const add = resampleTerrain(ctx, ctx.in.add, base.size);
    const mask = ctx.in.mask;
    const terrain = terrainPass(ctx, {
      label: 'terrain-combine',
      from: base,
      size: base.size,
      textures: { a: terrainTex(base), b: terrainTex(add), m: mask },
      uniforms: { mode: MODE_ID[p.mode as string] ?? 0, amount: p.amount as number },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let ha = textureSampleLevel(a, smpNearest, uv, 0.0).r;
  let hb = textureSampleLevel(b, smpNearest, uv, 0.0).r;
  ${mask ? 'let k = u.amount * textureSampleLevel(m, smp, uv, 0.0).r;' : 'let k = u.amount;'}
  let mode = i32(u.mode);
  var h = ha + hb * k;
  if (mode == 1) { h = mix(ha, max(ha, hb), clamp(k, 0.0, 1.0)); }
  if (mode == 2) { h = mix(ha, min(ha, hb), clamp(k, 0.0, 1.0)); }
  if (mode == 3) { h = mix(ha, hb, clamp(k, 0.0, 1.0)); }
  if (mode == 4) { h = ha - hb * k; }
  if (mode == 5) { h = ha * mix(1.0, hb * 2.0, clamp(k, 0.0, 2.0) * 0.5); }
  return h;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
