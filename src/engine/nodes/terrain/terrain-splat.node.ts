import { defineNode } from '../../define';
import { TERRAIN_SPLIT_WGSL, terrainTex } from '../../lib/terrain';

/**
 * Splat Map: one picture whose red, green, blue and alpha say how much of each ground layer is at every spot (grass, rock, snow, sand or wet),
 * always adding up to 1. Game engines blend their ground textures with such a picture. One GPU pass; a second, only when the viewer asks,
 * paints the four layers in readable colours.
 */
const LAYERS = ['grass', 'rock', 'snow', 'wet'] as const;
type Layer = (typeof LAYERS)[number];
const LABEL: Record<Layer, string> = { grass: 'Grass', rock: 'Rock', snow: 'Snow', wet: 'Wet' };

export default defineNode({
  id: 'terrain-splat',
  title: 'Splat Map',
  category: 'terrain',
  description:
    'Makes the picture a game engine uses to paint the ground: red = grass, green = rock, blue = snow, alpha = sand or wet ground. The four always add up to one. Works with just a terrain wired in; wire masks to decide a layer yourself.',
  guide: {
    does: 'Decides which ground layer goes where: grass on flat ground, rock on steep slopes, snow on the high ground, sand or wet ground low down and by water. The picture you save has one layer in each of red, green, blue and alpha.',
    steps: [
      'Wire a terrain into Terrain. The viewer shows the four layers in clear colours: green = grass, grey = rock, white = snow, sand = sand or wet.',
      'Move Snow line up or down, and make Rock on slopes smaller to get more rock.',
      'To decide a layer yourself, wire a mask into Grass, Rock, Snow or Wet (it replaces that rule). For wet ground, the Flow mask of Erosion works well.',
      'To save it for a game engine, wire Splat into Export Terrain (its Splat map input) and press Save files there.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to paint.' }],
    seeAlso: ['terrain-export', 'land-colors', 'terrain-erosion', 'terrain-slope-mask'],
  },
  keywords: ['splat', 'splatmap', 'splat map', 'weights', 'layers', 'ground', 'texture', 'blend', 'grass', 'rock', 'snow', 'sand', 'wet', 'terrain', 'game', 'unreal', 'unity', 'godot', 'paint'],
  inputs: {
    terrain: { type: 'terrain', required: true, label: 'Terrain' },
    grass: { type: 'mask', label: 'Grass' },
    rock: { type: 'mask', label: 'Rock' },
    snow: { type: 'mask', label: 'Snow' },
    wet: { type: 'mask', label: 'Wet' },
  },
  outputs: {
    splat: { type: 'image', label: 'Splat' },
    preview: { type: 'image', label: 'Preview', visibleIf: () => false },
  },
  optionalOutputs: ['preview'],
  previewOutput: 'preview',
  defaultPins: ['snowLine', 'rockSlope'],
  params: {
    snowLine: { type: 'number', default: 0.7, min: 0, max: 1.2, step: 0.01, label: 'Snow line', hint: 'How high the snow starts. Lower it for snow further down the mountain.' },
    rockSlope: { type: 'number', default: 35, min: 5, max: 85, step: 1, unit: 'deg', label: 'Rock on slopes', hint: 'From how steep the ground turns to rock. Smaller = more rock. 0 degrees is flat, 90 is a sheer wall.' },
    sandLevel: { type: 'number', default: 0.12, min: 0, max: 0.6, step: 0.01, label: 'Sand height', advanced: true, hint: 'How high the sand and wet ground reach above the lowest land. Not used when a Wet mask is wired.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', advanced: true, hint: 'How gently one layer fades into the next. 0 = hard edges.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to make its splat map';
    const own = LAYERS.filter((l) => wired?.has(l)).map((l) => LABEL[l].toLowerCase());
    return own.length ? `Grass, rock, snow, wet · you decide: ${own.join(', ')}` : `Snow above ${(p.snowLine as number).toFixed(2)}, rock above ${p.rockSlope}°`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const masks = LAYERS.map((l) => ctx.in[l] ?? null);
    const has = masks.map((m) => !!m);
    const size = Math.min(src.size, 4096, ctx.gpu.device.limits.maxTextureDimension2D);
    const textures: Record<string, { texture: GPUTexture }> = { src: terrainTex(src) };
    LAYERS.forEach((l, i) => {
      const m = masks[i];
      if (m) textures[`m_${l}`] = m;
    });
    const soft = 0.04 + 0.2 * (p.softness as number);
    const splat = ctx.gpu.pass({
      label: 'terrain-splat',
      size: { width: size, height: size, unit: 1 },
      textures,
      uniforms: { texel: 1 / src.size, snowLine: p.snowLine as number, rockSlope: p.rockSlope as number, sandLevel: p.sandLevel as number, soft, softDeg: 3 + 12 * (p.softness as number) },
      wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn hgt(uv: vec2f) -> f32 { return th(textureSampleLevel(src, smp, uv, 0.0)); }
${LAYERS.map((l, i) => `fn mk_${l}(uv: vec2f) -> f32 { ${has[i] ? `return clamp(textureSampleLevel(m_${l}, smp, uv, 0.0).r, 0.0, 1.0);` : 'return 0.0;'} }`).join('\n')}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let e = u.texel;
  let h = hgt(uv);
  // the steepness Terrain 3D shows at its default Width and Height (a rise of 1 over the whole tile is a slope of 0.25)
  let gx = (hgt(uv + vec2f(e, 0.0)) - hgt(uv - vec2f(e, 0.0))) / (2.0 * e) * 0.25;
  let gy = (hgt(uv + vec2f(0.0, e)) - hgt(uv - vec2f(0.0, e))) / (2.0 * e) * 0.25;
  let deg = degrees(atan(length(vec2f(gx, gy))));
  // default rules, layered so that they add up to 1: sand and wet first, then rock, then snow, grass is what is left
  var d = vec4f(0.0); // grass, rock, snow, wet
  let wetA = 1.0 - smoothstep(u.sandLevel - u.soft, u.sandLevel + u.soft, h) ;
  let flatLow = 1.0 - smoothstep(u.rockSlope * 0.4, u.rockSlope, deg);
  d.w = wetA * flatLow;
  var left = 1.0 - d.w;
  d.y = smoothstep(u.rockSlope - u.softDeg, u.rockSlope + u.softDeg, deg) * left;
  left = left - d.y;
  // snow clings to the high ground but not to the steepest faces
  d.z = smoothstep(u.snowLine - u.soft, u.snowLine + u.soft, h) * (1.0 - smoothstep(u.rockSlope + 20.0, u.rockSlope + 35.0, deg)) * left;
  d.x = left - d.z;
  // a layer with a mask wired takes the mask's value; the other layers share what is left in the proportion the rules gave them
  let m = vec4f(mk_grass(uv), mk_rock(uv), mk_snow(uv), mk_wet(uv));
  let own = vec4f(${has.map((h) => (h ? '1.0' : '0.0')).join(', ')});
  var taken = dot(m, own);
  var w = m * own;
  if (taken > 1.0) { w = w / taken; taken = 1.0; }
  let free = d * (vec4f(1.0) - own);
  let fs = free.x + free.y + free.z + free.w;
  var rest = vec4f(0.0);
  if (fs > 0.0001) { rest = free / fs * (1.0 - taken); }
  else if (own.x < 0.5) { rest.x = 1.0 - taken; }
  else if (own.y < 0.5) { rest.y = 1.0 - taken; }
  else if (own.z < 0.5) { rest.z = 1.0 - taken; }
  else { rest.w = 1.0 - taken; }
  return clamp(w + rest, vec4f(0.0), vec4f(1.0));
}`,
    });
    if (!ctx.wants('preview')) return { splat };
    // the four layers in readable colours (the picture itself is raw weights, which would look like a rainbow of noise)
    const preview = ctx.gpu.pass({
      label: 'terrain-splat-preview',
      size: { width: Math.min(size, 1024), height: Math.min(size, 1024), unit: 1 },
      textures: { splat },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let w = textureSampleLevel(splat, smp, uv, 0.0);
  let col = w.x * vec3f(0.30, 0.55, 0.22) + w.y * vec3f(0.42, 0.40, 0.40) + w.z * vec3f(0.97, 0.97, 1.0) + w.w * vec3f(0.85, 0.74, 0.50);
  return vec4f(col, 1.0);
}`,
    });
    return { splat, preview };
  },
});
