import { defineNode } from '../../define';
import { TERRAIN_DETAIL_PARAM, TERRAIN_HEAVY, TERRAIN_OUTPUTS, TERRAIN_PREVIEW, terrainPass, terrainSizeOn, withPreview } from '../../lib/terrain';

const SHAPES: Record<string, string> = {
  mountain: 'Mountain',
  volcano: 'Volcano',
  crater: 'Crater',
  island: 'Island',
  plateau: 'Flat-topped hill',
  valley: 'Valley',
  ramp: 'Ramp',
  flat: 'Flat ground',
};
const SHAPE_ID: Record<string, number> = { mountain: 0, volcano: 1, crater: 2, island: 3, plateau: 4, valley: 5, ramp: 6, flat: 7 };

/** Terrain Shape: one smooth landform to build with (a single mountain, a volcano, a crater...). */
export default defineNode({
  id: 'terrain-shape',
  title: 'Terrain Shape',
  category: 'terrain',
  description: 'One smooth landform: a mountain, volcano, crater, island, flat-topped hill, valley, ramp or flat ground. Use it on its own or as the base you add detail to.',
  guide: {
    does: 'Makes one clean landform you choose, with no bumps, so you can place it exactly where you want it.',
    steps: [
      'Add it and pick a Shape. The viewer shows it from above.',
      'Wire Terrain into Terrain 3D to see it in 3D.',
      'Size and Position place it; Softness makes its edge gentle or steep.',
    ],
    seeAlso: ['terrain-3d', 'terrain-mountains', 'terrain-hills'],
  },
  keywords: ['terrain', 'shape', 'mountain', 'volcano', 'crater', 'island', 'mesa', 'plateau', 'valley', 'ramp', 'cone', 'landform', 'height map', 'heightmap', 'land'],
  inputs: {},
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['shape', 'shapeSize'],
  params: {
    shape: { type: 'enum', default: 'volcano', label: 'Shape', options: Object.entries(SHAPES).map(([value, label]) => ({ value, label })) },
    shapeSize: { type: 'number', default: 0.8, min: 0.05, max: 2, step: 0.01, label: 'Size', hint: 'How much of the land it covers. 1 = the whole width.' },
    posX: { type: 'number', default: 0.5, min: -1, max: 2, step: 0.01, label: 'Position X', hint: '0 = left edge, 0.5 = middle, 1 = right edge.' },
    posY: { type: 'number', default: 0.5, min: -1, max: 2, step: 0.01, label: 'Position Y', hint: '0 = far edge, 0.5 = middle, 1 = near edge.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', hint: '0 = steep sides, 1 = gentle slopes.' },
    ground: { type: 'number', default: 0.1, min: -0.3, max: 1.6, step: 0.01, label: 'Ground height', hint: 'How high the flat ground lies, to stamp shapes onto.', visibleIf: (p) => p.shape === 'flat' },
    ...TERRAIN_DETAIL_PARAM,
  },
  heavy: TERRAIN_HEAVY,
  summary: (p) => `${SHAPES[p.shape as string] ?? 'Shape'} · size ${p.shapeSize}`,
  render(ctx) {
    const p = ctx.params;
    const size = terrainSizeOn(ctx.gpu, p.detail);
    const terrain = terrainPass(ctx, {
      label: 'terrain-shape',
      size,
      uniforms: {
        kind: SHAPE_ID[p.shape as string] ?? 0,
        radius: Math.max(0.01, (p.shapeSize as number) * 0.5),
        pos: [p.posX as number, p.posY as number],
        soft: p.softness as number,
        ground: p.ground as number,
      },
      wgsl: /* wgsl */ `
fn edge(x: f32, soft: f32) -> f32 {
  // 1 inside, 0 outside, with a slope as wide as soft allows: x = distance / radius
  let w = mix(0.08, 0.9, soft);
  let t = clamp((1.0 - x) / w, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
fn cone(x: f32, soft: f32) -> f32 {
  let t = clamp(1.0 - x, 0.0, 1.0);
  return pow(t, mix(0.9, 2.2, soft)) * smoothstep(0.0, 0.25, t + 0.05 * soft);
}
fn height(uv: vec2f, px: vec2f) -> f32 {
  let w = tworld(uv);
  let d = length(w - u.pos) / u.radius;
  let k = i32(u.kind);
  let s = u.soft;
  if (k == 0) { return cone(d, s) * 0.95 + 0.05; }
  if (k == 1) {
    let c = cone(d, s) * 0.95;
    let bowl = (1.0 - smoothstep(0.0, 0.22, d)) * 0.28;
    return min(c, 0.66) - bowl + 0.05;
  }
  if (k == 2) {
    let rim = exp(-pow((d - 1.0) / mix(0.12, 0.35, s), 2.0)) * 0.3;
    let bowl = (1.0 - smoothstep(0.6, 1.0, d)) * 0.28;
    return 0.32 + rim - bowl * (1.0 - d * d * 0.3);
  }
  if (k == 7) { return u.ground; }
  if (k == 3) {
    let land = edge(d, s);
    let top = 1.0 - d * d * 0.35;
    return 0.02 + land * 0.38 * top;
  }
  if (k == 4) { return 0.05 + edge(d, s * 0.6) * 0.6; }
  if (k == 5) {
    let x = abs(w.x - u.pos.x) / u.radius;
    return 0.05 + (1.0 - edge(x, s)) * 0.7;
  }
  // ramp: low at the near edge, rising to the far edge, across the shape's size
  let y = clamp((u.pos.y + u.radius - w.y) / (2.0 * u.radius), 0.0, 1.0);
  let r = mix(y, y * y * (3.0 - 2.0 * y), s);
  return 0.05 + r * 0.8;
}`,
    });
    return withPreview(ctx, terrain);
  },
});
