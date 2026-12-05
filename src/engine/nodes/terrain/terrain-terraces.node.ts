import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, terrainPass, terrainTex, withPreview } from '../../lib/terrain';

/** Terraces: cuts the slopes into flat steps, like rice terraces or layered rock. */
export default defineNode({
  id: 'terrain-terraces',
  title: 'Terraces',
  category: 'terrain',
  description: 'Cuts the slopes into flat steps, like rice terraces, mesas or layered rock.',
  guide: {
    does: 'Turns smooth slopes into a staircase of flat ledges.',
    steps: [
      'Wire a terrain into Terrain and Terraces’ Terrain into Terrain 3D.',
      'Steps sets how many ledges there are from bottom to top; Sharpness makes them crisp or soft.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to cut into steps.' }],
    seeAlso: ['terrain-mountains', 'terrain-crumble', 'terrain-3d'],
  },
  keywords: ['terrain', 'terraces', 'terrace', 'steps', 'stairs', 'ledges', 'mesa', 'rice', 'layers', 'strata', 'quantize', 'canyon'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['steps', 'sharpness'],
  params: {
    steps: { type: 'number', default: 8, min: 1, max: 60, step: 1, integer: true, label: 'Steps', hint: 'How many ledges from the lowest ground to the highest peak.' },
    sharpness: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Sharpness', hint: '0 = gentle bumps, 1 = flat ledges with steep walls.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to cut steps' : `${p.steps} terraces`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const terrain = terrainPass(ctx, {
      label: 'terrain-terraces',
      from: src,
      size: src.size,
      textures: { src: terrainTex(src) },
      uniforms: { steps: Math.max(1, p.steps as number), sharp: p.sharpness as number },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let h = textureSampleLevel(src, smpNearest, uv, 0.0).r;
  let x = h * u.steps;
  let f = fract(x);
  // each step: flat ledge, then a wall up to the next one (the wall gets narrower as sharpness grows)
  let w = mix(1.0, 0.08, u.sharp);
  let t = smoothstep(1.0 - w, 1.0, f);
  return (floor(x) + t) / u.steps;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
