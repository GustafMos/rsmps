import { defineNode } from '../../define';
import { terrainPass, terrainPreview, terrainTex } from '../../lib/terrain';
import { riverLines } from '../../lib/terrain-rivers';

/** Rivers: finds where rain would gather and run downhill, and digs a river bed there. */
export default defineNode({
  id: 'terrain-rivers',
  title: 'Rivers',
  category: 'terrain',
  description: 'Digs rivers into the land where rain would gather and run downhill: small streams high up that grow into wide rivers below. Also gives a River mask for colouring the water.',
  guide: {
    does: 'Finds the paths water would take down your land and carves a river bed along them. Streams join and get wider and deeper downstream.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain, and Rivers’ Terrain into Terrain 3D.',
      'Amount of rivers: low gives a few big rivers, high gives many small streams. Width and Depth shape the river bed.',
      'Meander makes the rivers wind more on flat ground. Seed gives a different winding.',
      'To colour the water, wire River mask into the River input of Land Colors (or any picture effect’s Mask). Wet mask is the wider, softer strip of river banks.',
      'Terrain 3D’s Water input is one flat water level (Water Surface), so it floods low ground rather than filling the river beds. Use the River mask for river colour.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to dig rivers into, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-erosion', 'terrain-3d', 'land-colors'],
  },
  keywords: ['terrain', 'river', 'rivers', 'stream', 'creek', 'water', 'valley', 'flow', 'channel', 'gorge', 'wet', 'bank', 'canyon'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: {
    terrain: { type: 'terrain', label: 'Terrain' },
    river: { type: 'mask', label: 'River mask' },
    wet: { type: 'mask', label: 'Wet mask' },
    preview: { type: 'image', label: 'Preview', visibleIf: () => false },
  },
  optionalOutputs: ['preview', 'river', 'wet'],
  previewOutput: 'preview',
  defaultPins: ['amount', 'width', 'depth'],
  params: {
    amount: { type: 'number', default: 0.42, min: 0, max: 1, step: 0.01, label: 'Amount of rivers', hint: 'Low: one or two big rivers. High: many streams feeding them.' },
    width: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.01, label: 'River width', hint: 'How wide the rivers are. The biggest rivers are wider than the small streams.' },
    depth: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Depth', hint: 'How deep the river beds are cut. 0 = the land is not changed.' },
    meander: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Meander', hint: 'How much the rivers wind on flat ground. 0 = straight down the steepest way.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives a different winding of the rivers.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to dig rivers' : `Rivers · amount ${p.amount} · depth ${p.depth}`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const amount = p.amount as number;
    const lines = riverLines(ctx.gpu, src, { threshold: 9000 * Math.pow(150 / 9000, amount), meander: p.meander as number, seed: p.seed as number });
    const widthCells = 1.5 + 5.5 * (p.width as number);
    const reach = Math.min(16, Math.ceil(widthCells * 1.6) + 1);
    const field = ctx.gpu.pass({
      label: 'terrain-rivers-field',
      size: { width: src.size, height: src.size, unit: 1 },
      format: 'rgba16float',
      textures: { line: { texture: lines.texture } },
      uniforms: { m: lines.size, hw: widthCells * 0.5, reach },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let p = uv * u.m;
  let base = vec2i(floor(p));
  let r = i32(u.reach);
  let m = i32(u.m);
  var water = 0.0; var wet = 0.0; var carve = 0.0;
  for (var dy = -r; dy <= r; dy++) {
    for (var dx = -r; dx <= r; dx++) {
      let c = base + vec2i(dx, dy);
      if (c.x < 0 || c.y < 0 || c.x >= m || c.y >= m) { continue; }
      let s = textureLoad(line, c, 0).r;
      if (s <= 0.0) { continue; }
      let d = length(p - (vec2f(c) + 0.5));
      let hw = u.hw * (0.35 + 0.65 * s);
      water = max(water, 1.0 - smoothstep(hw * 0.6, hw, d));
      wet = max(wet, (1.0 - smoothstep(hw, hw * 3.0, d)) * (0.5 + 0.5 * s));
      // a wide smooth valley: depth and width both grow with the river size (s is a log of the flow)
      let vw = hw * 2.6;
      let t = clamp(1.0 - d / vw, 0.0, 1.0);
      carve = max(carve, (0.25 + 0.75 * s * s) * t * t * (3.0 - 2.0 * t));
    }
  }
  return vec4f(water, wet, carve, 1.0);
}`,
    });
    const depth = 0.16 * (p.depth as number);
    // soft banks: the carve is blurred (a round kernel a few cells wide) before it is cut
    const blur = Math.max(1, Math.round(widthCells * 0.8 * (src.size / lines.size)));
    const terrain = depth <= 0 ? src : terrainPass(ctx, {
      label: 'terrain-rivers-carve',
      from: src,
      size: src.size,
      terrains: { src },
      textures: { field: { texture: field.texture } },
      uniforms: { depth, rad: blur },
      wgsl: /* wgsl */ `
fn height(uv: vec2f, px: vec2f) -> f32 {
  let dim = vec2f(textureDimensions(field));
  var sum = 0.0; var wsum = 0.0;
  for (var j = -3; j <= 3; j++) {
    for (var i = -3; i <= 3; i++) {
      let o = vec2f(f32(i), f32(j)) / 3.0;
      let w = exp(-dot(o, o) * 2.0);
      sum += w * textureSampleLevel(field, smp, fuv(uv) + o * u.rad / dim, 0.0).b;
      wsum += w;
    }
  }
  return th(textureSampleLevel(src, smp, uv, 0.0)) - u.depth * sum / wsum;
}`,
    });
    const out: Record<string, unknown> = { terrain };
    if (ctx.wants('preview')) out.preview = terrainPreview(ctx, terrain);
    const mask = (channel: 'r' | 'g') => ctx.gpu.passMask({
      label: `terrain-rivers-${channel}`,
      size: { width: src.size, height: src.size, unit: 1 },
      textures: { field: { texture: field.texture } },
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { let m = textureSampleLevel(field, smp, uv, 0.0).${channel}; return vec4f(vec3f(m), 1.0); }`,
    });
    if (ctx.wants('river')) out.river = mask('r');
    if (ctx.wants('wet')) out.wet = mask('g');
    return out as never;
  },
});
