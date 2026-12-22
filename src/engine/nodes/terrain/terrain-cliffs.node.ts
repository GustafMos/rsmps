import { defineNode } from '../../define';
import { TERRAIN_OUTPUTS, TERRAIN_SPLIT_WGSL, regionOf, terrainPass, terrainPreview, terrainTex } from '../../lib/terrain';
import { CLIFF_WEIGHT_WGSL, cliffSoftness } from '../../lib/terrain-cliffs';

/** Cliffs: steep slopes become sheer rock walls with horizontal layers of rock and little ledges. */
export default defineNode({
  id: 'terrain-cliffs',
  title: 'Cliffs',
  category: 'terrain',
  description: 'Turns the steep slopes into sheer rock faces with horizontal layers and ledges, like sandstone or limestone cliffs. Flat land stays as it is.',
  guide: {
    does: 'Steep slopes become near-vertical cliffs, cut into layers of rock with ledges. Gentle land is not touched.',
    steps: [
      'Wire a terrain (Mountains is a good start) into Terrain, and Cliffs’ Terrain into Terrain 3D.',
      'Steepness from: slopes steeper than this many degrees turn into cliffs. Lower = more cliffs.',
      'Layers sets how many rock layers there are from bottom to top; Ledge depth makes the ledges flat shelves (high) or gentle steps (low). Roughness makes the layers uneven and the walls ragged. Seed gives a different pattern.',
      'Breaks splits the walls into blocks with upright cracks and layers of unequal thickness. To colour the rock, wire Cliff mask into Terrain Colors (or any picture effect’s Mask).',
    ],
    needs: [{ input: 'terrain', hint: 'The land to cut cliffs into, e.g. from Mountains.' }],
    seeAlso: ['terrain-mountains', 'terrain-terraces', 'terrain-slope-mask', 'terrain-3d'],
  },
  keywords: ['terrain', 'cliff', 'cliffs', 'rock', 'strata', 'layers', 'ledge', 'sandstone', 'limestone', 'canyon', 'wall', 'sheer', 'escarpment'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: { ...TERRAIN_OUTPUTS, cliffs: { type: 'mask', label: 'Cliff mask' } },
  optionalOutputs: ['preview', 'cliffs'],
  previewOutput: 'preview',
  defaultPins: ['from', 'layers', 'ledge'],
  params: {
    from: { type: 'number', default: 40, min: 5, max: 80, step: 1, unit: 'deg', label: 'Steepness from', hint: 'Slopes steeper than this turn into cliffs. Lower = more of the land becomes cliff.' },
    layers: { type: 'number', default: 14, min: 2, max: 60, step: 1, integer: true, label: 'Layers', hint: 'How many layers of rock from the lowest ground to the highest peak.' },
    ledge: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Ledge depth', hint: 'High: flat shelves between sheer walls. Low: gentle steps.' },
    roughness: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Roughness', hint: 'Uneven layers and ragged walls. 0 = perfectly even layers.' },
    breaks: { type: 'number', default: 0.5, absent: 0, min: 0, max: 1, step: 0.01, label: 'Breaks', aka: ['cracks', 'fractures', 'jagged', 'blocks'], hint: 'Upright cracks, jointed blocks and layers of unequal thickness, so the walls look like broken rock. 0 = smooth layers.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives a different pattern of layers and cracks.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to cut cliffs' : `Cliffs on slopes over ${p.from}° · ${p.layers} layers`),
  render(ctx) {
    const p = ctx.params;
    const src = ctx.in.terrain;
    const from = p.from as number;
    const common = { texel: 1 / src.size, ext: 1 / regionOf(src).extent, lo: from, soft: cliffSoftness(from) };
    const terrain = terrainPass(ctx, {
      label: 'terrain-cliffs',
      from: src,
      size: src.size,
      terrains: { src },
      reach: 2,
      uniforms: (size, region) => ({ ...common, texel: 1 / size, ext: 1 / region.extent, layers: Math.max(2, p.layers as number), flat: p.ledge as number, rough: p.roughness as number, breaks: p.breaks as number, seed: (p.seed as number) * 7.31 }),
      wgsl: `${CLIFF_WEIGHT_WGSL}
// jointed blocks: the ground is cut into irregular cells. x = how far to the nearest joint (in cells), y = a number of the cell
fn joint(p: vec2f) -> vec2f {
  let i = floor(p);
  let f = p - i;
  var d1 = 8.0;
  var d2 = 8.0;
  var id = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let g = vec2f(f32(x), f32(y));
      let h = fract(sin(vec2f(dot(i + g, vec2f(127.1, 311.7)), dot(i + g, vec2f(269.5, 183.3)))) * 43758.55);
      let d = length(g + h - f);
      if (d < d1) { d2 = d1; d1 = d; id = fract(h.x * 7.13 + h.y); } else if (d < d2) { d2 = d; }
    }
  }
  return vec2f(d2 - d1, id);
}
fn height(uv: vec2f, px: vec2f) -> f32 {
  let h = th(textureSampleLevel(src, smp, uv, 0.0));
  let c = cliffWeight(uv);
  if (c <= 0.0) { return h; }
  let q = tworld(uv) * 6.0 + vec2f(u.seed, u.seed * 0.37);
  // uneven layers: the cut levels wander up and down by up to a layer
  let n = u.rough * (0.9 * tnoise(q) + 0.4 * tnoise(q * 3.1 + 11.0)) ;
  var x = h * u.layers + n;
  var crack = 0.0;
  if (u.breaks > 0.0) {
    let p = q * 3.2 + vec2f(tnoise(q * 4.0 + 5.0), tnoise(q * 4.0 + 9.0)) * 0.6;
    let big = joint(p);
    let small = joint(p * 2.7 + 17.0);
    // thick and thin layers, and every block sits a little higher or lower than its neighbours
    // very thick and very thin layers (the slow waves), and every block sits higher or lower than its neighbours
    x += u.breaks * (1.1 * sin(x * 0.83 + u.seed) + 0.55 * sin(x * 1.91 + u.seed * 1.7) + 1.3 * (big.y - 0.5) + 0.5 * (small.y - 0.5));
    crack = max(1.0 - smoothstep(0.02, 0.16, big.x), 0.6 * (1.0 - smoothstep(0.02, 0.14, small.x)));
    // whole columns stand out or step back, so the wall is not one smooth round
    crack += 0.7 * (small.y - 0.5) + 0.9 * (big.y - 0.5);
  }
  let f = fract(x);
  let wall = 1.0 - u.flat * 0.94;
  let t = smoothstep(1.0 - wall, 1.0, f);
  let strata = (floor(x) + t - (x - h * u.layers)) / u.layers - crack * u.breaks * 0.04;
  // ragged walls and a slight tilt of each ledge back into the rock
  let rag = u.rough * 0.012 * tnoise(tworld(uv) * 90.0 + vec2f(u.seed, 3.0)) * (1.0 - u.flat * 0.5);
  return mix(h, strata + rag * c, c);
}`,
    });
    const out: Record<string, unknown> = { terrain };
    if (ctx.wants('preview')) out.preview = terrainPreview(ctx, terrain);
    if (ctx.wants('cliffs')) {
      out.cliffs = ctx.gpu.passMask({
        label: 'terrain-cliff-mask',
        size: { width: src.size, height: src.size, unit: 1 },
        textures: { src: terrainTex(src) },
        uniforms: common,
        wgsl: `${TERRAIN_SPLIT_WGSL}${CLIFF_WEIGHT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(cliffWeight(uv)), 1.0); }`,
      });
    }
    return out as never;
  },
});
