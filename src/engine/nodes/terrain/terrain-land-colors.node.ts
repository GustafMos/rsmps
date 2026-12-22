import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { DEFAULT_LAND_COLORS, LAND_LAYERS, LAND_LOOKS, landShader, landUniforms, layerColor, type LandLayer } from '../../lib/terrain-land-colors';
import { TERRAIN_NOISE_WGSL, terrainTex } from '../../lib/terrain';

/**
 * Terrain Colors: paints a top-down colour picture of a terrain by simple rules (sand on the low ground, grass, forest floor, rock on steep
 * slopes, snow on the peaks, water from a River mask). Wire the picture into Terrain 3D's "Colors from above" or Terrain to Mesh's Colors.
 * It reads only the terrain, the optional River mask and its own settings.
 */
const LOOK_OPTIONS = Object.entries(LAND_LOOKS).map(([value, l]) => ({ value, label: l.label }));
const COLOR_LABEL: Record<LandLayer, string> = { sand: 'Sand', grass: 'Grass', forest: 'Forest floor', rock: 'Rock', snow: 'Snow', water: 'Water' };
const COLOR_WHERE: Record<LandLayer, string> = {
  sand: 'on the low ground, the beaches',
  grass: 'on the flat ground',
  forest: 'on the middle heights, as patches',
  rock: 'on the steep slopes',
  snow: 'on the high ground, but not on the steepest slopes',
  water: 'where the River mask is white',
};
const colorParam = (k: LandLayer) =>
  ({
    type: 'color' as const,
    default: DEFAULT_LAND_COLORS[k],
    label: `${COLOR_LABEL[k]} color`,
    perPixel: true,
    advanced: true,
    group: 'Colors',
    hint: `The colour of the ${COLOR_LABEL[k].toLowerCase()}, painted ${COLOR_WHERE[k]}. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one.`,
  });

export default defineNode({
  id: 'land-colors',
  title: 'Terrain Colors',
  category: 'terrain',
  description:
    'Paints a colour picture of the land seen from above: sand on the beaches, grass on flat ground, forest in the middle, rock on steep slopes and snow on the peaks. Wire it into Terrain 3D (Colors from above) to colour the 3D land, or use the picture alone as a map.',
  guide: {
    does: 'Colours a terrain by simple rules: low ground is sand, flat ground is grass, steep slopes are rock, high ground is snow. The result is a top-down picture the size of the terrain.',
    steps: [
      'Wire a terrain (from Mountains, Hills...) into Terrain. The viewer shows the coloured land from above.',
      'Pick a Look: Alpine, Green hills, Desert, Autumn, Snowy winter or Volcanic. Use Snow line, Rock on slopes and Sand at the bottom to move where each layer starts. Edge noise makes the borders ragged and natural.',
      'To colour the 3D land, wire Picture into Terrain 3D’s Colors from above (or Terrain to Mesh’s Colors). Rivers: wire a River mask into River mask and the water colour is painted along it.',
      'More choices are in Advanced: your own colours or photos for each layer, Shade for a lit map look, Bands for pixel-art colours.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to colour.' }],
    seeAlso: ['terrain-3d', 'terrain-slope-mask', 'terrain-height-mask', 'terrain-mountains'],
  },
  keywords: ['terrain', 'land', 'colors', 'colours', 'paint', 'texture', 'map', 'grass', 'sand', 'rock', 'snow', 'forest', 'biome', 'top down', 'pixel art', 'world map', 'autumn', 'desert', 'alpine', 'Land Colors'],
  inputs: {
    terrain: { type: 'terrain', label: 'Terrain', required: true },
    river: { type: 'mask', label: 'River mask' },
  },
  outputs: { image: { type: 'image', label: 'Picture' } },
  defaultPins: ['look', 'snowShift'],
  params: {
    look: { type: 'enum', default: 'alpine', label: 'Look', hint: 'Sets the colours and where each layer goes. The settings below fine-tune it.', options: LOOK_OPTIONS },
    snowShift: { type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.01, label: 'Snow line', hint: '0 = where the Look puts it. Up: snow only on the highest peaks. Down: snow comes lower into the valleys.' },
    rock: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Rock on slopes', hint: '0 = no bare rock. 1 = as the Look says. 2 = rock on even gentle slopes.' },
    sand: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Sand at the bottom', hint: '0 = no sand. 1 = as the Look says. 2 = sand climbs higher up the land.' },
    edge: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Edge noise', hint: '0 = clean, smooth borders between the layers. 1 = ragged, natural borders and a little speckle.' },
    ...(Object.fromEntries(LAND_LAYERS.map((k) => [`${k}Color`, colorParam(k)])) as Record<`${LandLayer}Color`, ReturnType<typeof colorParam>>),
    forest: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Forest floor', advanced: true, group: 'Rules', hint: '0 = no forest floor, 1 = as the Look says, 2 = more of it.' },
    steep: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Steep rock', aka: ['cliff color', 'rock on cliffs'], hint: 'Rock colour in bands on every steep wall, also thin ones such as cliff layers, over grass and snow. 0 = off.' },
    snowSlope: { type: 'number', default: 56, min: 10, max: 90, step: 1, unit: 'deg', label: 'Snow clings up to', advanced: true, group: 'Rules', hint: 'The steepest slope that still holds snow. Steeper rock faces stay bare.' },
    tile: { type: 'number', default: 0.125, min: 0.02, max: 1, step: 0.005, label: 'Tile size', advanced: true, group: 'Rules', hint: 'How big one repeat of a wired texture picture is, as a part of the land (0.125 = it repeats 8 times across).' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true, group: 'Rules', hint: 'Another number moves the ragged edges and forest patches.' },
    shade: { type: 'bool', default: false, label: 'Shade', advanced: true, group: 'Look', hint: 'Bakes sun and shadow into the picture (sun from the upper left) for a flat map look, handy for 2D game maps. Leave it off when the picture goes onto Terrain 3D, which lights the land itself.' },
    bands: { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, label: 'Bands', advanced: true, group: 'Look', hint: '0 = smooth colours. 2 to 16 = only that many shades per colour channel, for a pixel-art map.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to colour it';
    const look = LAND_LOOKS[p.look as string]?.label ?? 'Alpine';
    return `${look}${wired?.has('river') ? ' · with rivers' : ''}${p.shade ? ' · shaded map' : ''}${p.bands > 1 ? ` · ${p.bands} bands` : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const river = ctx.in.river ?? null;
    const keys = LAND_LAYERS.map((k) => `${k}Color`);
    // the Look's own colour stands in for a swatch the user has not changed
    const own = ctx.params as unknown as Record<string, number[]>;
    const params: Record<string, unknown> = {};
    for (const k of LAND_LAYERS) {
      const c = layerColor({ look: p.look, colors: { [k]: own[`${k}Color`] } } as never, k);
      params[`${k}Color`] = [c[0], c[1], c[2], 1];
    }
    const cs = colorSources({ params, colorMaps: ctx.colorMaps }, keys);
    const fns = LAND_LAYERS.map((k) => `fn ${k}_at(uv: vec2f) -> vec4f { return ${k}Color_at(uv); }`).join('\n');
    const size = Math.min(src.size, 2048);
    const image = ctx.gpu.pass({
      label: 'land-colors',
      size: { width: size, height: size, unit: 1 },
      textures: { src: terrainTex(src), river, ...cs.textures },
      uniforms: {
        ...cs.uniforms,
        ...landUniforms({ look: p.look, snowShift: p.snowShift, rock: p.rock, sand: p.sand, edge: p.edge, forest: p.forest, snowSlope: p.snowSlope, seed: p.seed, steep: p.steep, tile: p.tile, shade: p.shade, bands: p.bands, colors: {} }),
        texel: 1 / src.size,
      },
      wgsl: `${TERRAIN_NOISE_WGSL}\n${cs.wgsl}\n${fns}\n${landShader('', !!river)}`,
    });
    return { image };
  },
});
