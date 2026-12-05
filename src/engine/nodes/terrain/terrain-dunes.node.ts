import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_HEAVY, TERRAIN_MOVE_PARAMS, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, TERRAIN_SEED_PARAM, terrainPass, terrainSizeOn, withPreview } from '../../lib/terrain';
import { seedOffset } from '../../lib/terrain-seed';

/** Dunes: wind-blown sand ridges, gentle on the windward side and steep on the sheltered side. */
export default defineNode({
  id: 'terrain-dunes',
  title: 'Dunes',
  category: 'terrain',
  description: 'Sand dunes shaped by the wind: long gentle slopes up, steep drops on the far side. Wire it into Terrain 3D with the Desert look.',
  guide: {
    does: 'Makes a desert of wind-blown sand dunes.',
    steps: [
      'Add it. The viewer shows the dunes from above.',
      'Wire Terrain into a Terrain 3D node and pick the Desert look.',
      'Wind direction turns the dunes. Wobble makes the crests curve like real dunes. Dune size makes them bigger or smaller.',
    ],
    seeAlso: ['terrain-3d', 'terrain-hills'],
  },
  keywords: ['terrain', 'dunes', 'dune', 'sand', 'desert', 'wind', 'sahara', 'ripples', 'landscape', 'height map', 'heightmap', 'land', 'generate'],
  inputs: {},
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['windDeg', 'seed'],
  params: {
    duneSize: { type: 'number', default: 1, min: 0.2, max: 5, step: 0.01, scrubSpan: 2, label: 'Dune size', hint: 'Distance from one dune to the next. 1 = about six dunes across the land.' },
    windDeg: { type: 'number', default: 30, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', hint: 'Where the wind blows from. 0 = from the far side toward you.' },
    wobble: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Wobble', hint: '0 = straight parallel dunes, 1 = curved, broken crests.' },
    ...TERRAIN_SEED_PARAM,
    ...TERRAIN_MOVE_PARAMS,
    ...TERRAIN_DETAIL_PARAM,
  },
  heavy: TERRAIN_HEAVY,
  summary: (p) => `Dunes · wind ${p.windDeg}° · seed ${p.seed}`,
  render(ctx) {
    const p = ctx.params;
    const size = terrainSizeOn(ctx.gpu, p.detail);
    const a = ((p.windDeg as number) * Math.PI) / 180;
    const terrain = terrainPass(ctx, {
      label: 'terrain-dunes',
      size,
      region: { x: p.moveX as number, y: p.moveY as number, extent: 1 },
      uniforms: {
        scale: 5 / Math.max(0.05, p.duneSize as number),
        dir: [Math.sin(a), Math.cos(a)],
        wobble: p.wobble as number,
        seed: seedOffset(p.seed),
      },
      wgsl: /* wgsl */ `
fn duneProfile(s: f32) -> f32 {
  // one dune: slow climb over 80% of the period (windward), quick fall over the last 20% (the sheltered slip face)
  let f = fract(s);
  let up = smoothstep(0.0, 0.8, f);
  let down = 1.0 - smoothstep(0.8, 1.0, f);
  return min(up, down) * 1.0;
}
fn height(uv: vec2f, px: vec2f) -> f32 {
  let p = tworld(uv) * u.scale;
  let q = p + u.seed;
  // along the wind (row 0 is far: the wind from the far side blows toward +y)
  let along = dot(p, u.dir);
  let across = dot(p, vec2f(-u.dir.y, u.dir.x));
  let bend = tlayers(vec2f(across * 0.3, along * 0.2) + q * 0.2, 3, 0.5) * 2.4 * u.wobble;
  let s = along + bend;
  let amp = 0.55 + 0.45 * (tlayers(q * 0.25 + vec2f(4.0, 2.0), 2, 0.5) * 0.5 + 0.5);
  let gaps = smoothstep(-0.6, 0.2, tlayers(vec2f(across * 0.5, along * 0.2) + q * 0.3 + 9.0, 2, 0.5) + 0.6 - 0.8 * u.wobble);
  let dune = duneProfile(s) * amp * mix(1.0, gaps, u.wobble);
  let base = tlayers(q * 0.12, 3, 0.5) * 0.15;
  return 0.15 + base + dune * 0.2;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
