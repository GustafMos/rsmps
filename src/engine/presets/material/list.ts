/**
 * The material presets. Albedo and reflectance are measured values written as linear numbers; each surface varies in color and
 * roughness at two sizes or more. Ids never change.
 */
import { amountShow, bumpShow, colorShow, gradient, grey, levels, lin, mat, material, math, mix, noise, rgb, roughShow, scratches, tiles, wave, wear, weave, type RGBA } from './parts';

const WHITE: RGBA = [1, 1, 1, 1];
const BLACK: RGBA = [0, 0, 0, 1];
/** Two sizes of soft variation multiplied together: color blotches, then finer mottling. */
const mottle = (lo: RGBA, fine: RGBA, scale = 3, more: Record<string, unknown> = {}) => [
  noise('big', lo, WHITE, { scale, contrast: 2, seed: 3, ...more }),
  noise('small', fine, WHITE, { scale: scale * 7, contrast: 1.6, seed: 8 }),
  math('color', 'multiply'),
];
const MOTTLE = ['big.image -> color.image', 'small.image -> color.b'];
/** A roughness picture: the slider's value, varied by `k` either way (0.5 = as set). */
const vary = (k: number, scale = 5, more: Record<string, unknown> = {}, id = 'rmap') => noise(id, grey(0.5 - k), grey(0.5 + k), { scale, contrast: 1.8, seed: 21, ...more });

// ---------------------------------------------------------------- wood

interface Wood { id: string; title: string; words: string[]; desc: string; color: [number, number, number]; line: RGBA; count: number; pores: number; distortion: number; sharpness: number; rough: number; coat: number; bump: number; open: number }
const wood = (w: Wood) =>
  material({
    id: w.id, title: w.title, keywords: ['wood', 'timber', 'board', 'grain', 'furniture', ...w.words], description: w.desc, size: 0.6,
    nodes: [
      wave('figure', { kind: 'wood', count: w.count, pores: w.pores, distortion: w.distortion, sharpness: w.sharpness, detail: 5, colorA: WHITE, colorB: w.line }),
      noise('boards', rgb(0.82, 0.78, 0.74), WHITE, { scale: 2, stretchX: 6, contrast: 2, seed: 4 }),
      math('color', 'multiply'),
      // the uneven sheen, and the figure's dark bands a little rougher
      noise('sheen', grey(0.34), grey(0.62), { scale: 3, stretchX: 8, contrast: 1.8, seed: 21 }),
      levels('bands', { inBlack: 0.35, outBlack: 0.09, outWhite: 0 }),
      math('rmap', 'add'),
      // Height is only the open pores, thin dashes along the grain (under 1 mm wide at the usual Size): the figure stays flat
      noise('height', BLACK, WHITE, { scale: 100, stretchX: 8, detail: 2, contrast: 3.5, brightness: w.open, seed: 9, size: '2048' }),
      mat('m', { baseColor: lin(...w.color), roughness: w.rough, coat: w.coat, coatRoughness: 0.18, bumpHeight: w.bump, grain: 'piece' }),
    ],
    wires: ['figure.image -> color.image', 'boards.image -> color.b', 'color.image -> m.colorMap', 'figure.image -> bands.image', 'bands.image -> rmap.image', 'sheen.image -> rmap.b', 'rmap.image -> m.roughnessMap', 'height.image -> m.heightMap'],
    show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'coat', label: 'Varnish' }, { node: 'figure', param: 'count', label: 'Grain count', advanced: true }, bumpShow('m', 'Grain depth', 0.0005, true), { node: 'm', param: 'grain', label: 'Texture runs along', advanced: true }],
    thumb: 0.45,
  });

const WOODS = [
  wood({ id: 'oak', title: 'Oak', words: ['floor', 'brown'], desc: 'Oak: warm tan boards with open pores and bold rings.', color: [0.36, 0.2, 0.085], line: rgb(0.56, 0.45, 0.33), count: 14, pores: 0.85, distortion: 0.5, sharpness: 0.55, rough: 0.45, coat: 0.15, bump: 0.0001, open: 0.2 }),
  wood({ id: 'walnut', title: 'Walnut', words: ['dark', 'brown'], desc: 'Walnut: dark chocolate wood with a flowing figure and satin varnish.', color: [0.11, 0.052, 0.027], line: rgb(0.45, 0.38, 0.34), count: 9, pores: 0.45, distortion: 0.85, sharpness: 0.35, rough: 0.35, coat: 0.5, bump: 0.00007, open: 0.3 }),
  wood({ id: 'maple', title: 'Maple', words: ['light', 'pale', 'birch'], desc: 'Maple: pale, fine and tight grained wood with a light varnish.', color: [0.62, 0.43, 0.23], line: rgb(0.8, 0.7, 0.56), count: 22, pores: 0.12, distortion: 0.35, sharpness: 0.3, rough: 0.38, coat: 0.3, bump: 0.00005, open: 0.45 }),
];

// Boards about 120 mm wide. One long wood figure serves them all, slid by a different amount under each board (the grey per board
// pushes it), so the grain stops at every joint.
const PLANKS = material({
  id: 'wood-planks', title: 'Wood planks', keywords: ['floor', 'deck', 'desk', 'table', 'parquet', 'boards', 'wood', 'timber', 'grain', 'floorboards'], description: 'A floor or table top of wooden boards: thin dark joints, staggered ends and a tone for each board.', size: 1.2,
  nodes: [
    tiles('boards', { layout: 'planks', columns: 1, rows: 10, gap: 0.028, bevel: 0.05, rounded: 0, chips: 0, uneven: 0.2, seed: 4, size: '2048' }),
    wave('figure', { kind: 'wood', count: 28, pores: 0.7, distortion: 0.55, sharpness: 0.45, detail: 5, colorA: WHITE, colorB: rgb(0.6, 0.49, 0.37), size: '2048' }),
    { id: 'slide', type: 'displace-map', params: { amountX: 1000, amountY: 730, edge: 'wrap' } },
    gradient('tones', [rgb(0.58, 0.53, 0.49), rgb(1, 0.97, 0.92), rgb(0.74, 0.66, 0.58), rgb(0.9, 0.88, 0.86), rgb(0.66, 0.6, 0.55)]),
    math('wood', 'multiply'),
    levels('joint', { outBlack: 0.08 }),
    math('color', 'multiply'),
    vary(0.1, 6, { stretchX: 6 }),
    mat('m', { baseColor: lin(0.27, 0.14, 0.055), roughness: 0.42, coat: 0.3, coatRoughness: 0.2, bumpHeight: 0.002 }),
  ],
  wires: ['figure.image -> slide.image', 'boards.random -> slide.map', 'boards.random -> tones.image', 'slide.image -> wood.image', 'tones.image -> wood.b', 'boards.mask -> joint.image', 'wood.image -> color.image', 'joint.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'boards.image -> m.heightMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'coat', label: 'Varnish' }, { node: 'boards', param: 'gap', label: 'Joint width', min: 0, max: 0.08 }, { node: 'tones', param: 'palette', label: 'Board tones' }, bumpShow('m', 'Joint depth', 0.008, true)],
  thumb: 0.55,
});

// Flat: the figure is only colour. What reads as rough is fine fibre, open pores, an uneven sheen and hairline scratches.
const TABLETOP = material({
  id: 'worn-tabletop', title: 'Worn tabletop', keywords: ['desk', 'table', 'workbench', 'counter', 'used', 'scratched', 'wood', 'timber', 'grain', 'matte'], description: 'A flat wooden desk or table top in daily use: fine grain, a dull uneven sheen and hairline scratches.', size: 0.6,
  nodes: [
    wave('figure', { kind: 'wood', count: 17, pores: 0.5, distortion: 0.45, sharpness: 0.4, detail: 6, colorA: WHITE, colorB: rgb(0.66, 0.56, 0.46), size: '2048' }),
    noise('fibre', rgb(0.7, 0.66, 0.62), WHITE, { scale: 200, stretchX: 40, detail: 3, contrast: 1.7, seed: 12, size: '2048' }),
    math('wood', 'multiply'),
    scratches('pores', { count: 2000, length: 0.022, width: 1, direction: 0, spread: 3, curve: 0.1, seed: 9, size: '2048' }),
    levels('open', { outBlack: 1, outWhite: 0.5 }),
    math('grained', 'multiply'),
    noise('use', rgb(0.8, 0.77, 0.74), WHITE, { scale: 4, stretchX: 2, detail: 7, contrast: 1.7, seed: 15 }),
    math('color', 'multiply'),
    noise('sheen', grey(0.34), grey(0.66), { scale: 5, detail: 8, roughness: 0.62, contrast: 1.9, seed: 21, size: '1024' }),
    scratches('marks', { count: 520, length: 0.045, width: 0.6, curve: 0.25, seed: 6, size: '2048' }),
    levels('scratched', { outWhite: 1 }),
    math('rmap', 'add'),
    mat('m', { baseColor: lin(0.25, 0.135, 0.062), roughness: 0.56, coat: 0.1, coatRoughness: 0.35, bumpHeight: 0.00008, grain: 'piece' }),
  ],
  wires: ['figure.image -> wood.image', 'fibre.image -> wood.b', 'pores.image -> open.image', 'wood.image -> grained.image', 'open.image -> grained.b', 'grained.image -> color.image', 'use.image -> color.b', 'color.image -> m.colorMap', 'sheen.image -> rmap.image', 'marks.image -> scratched.image', 'scratched.image -> rmap.b', 'rmap.image -> m.roughnessMap', 'fibre.image -> m.heightMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'scratched', param: 'outWhite', label: 'Scratches' }, { node: 'm', param: 'coat', label: 'Varnish' }, { node: 'figure', param: 'count', label: 'Grain count', advanced: true }, { node: 'm', param: 'grain', label: 'Texture runs along', advanced: true }],
  thumb: 0.45,
});

const PLY = material({
  id: 'ply-edge', title: 'Ply edge', keywords: ['plywood', 'layers', 'laminate', 'edge', 'wood', 'veneer', 'birch', 'deck', 'skateboard'], description: 'The cut edge of plywood: thin layers with dark glue lines.', size: 0.06,
  nodes: [
    wave('layers', { kind: 'bands', count: 20, distortion: 0.02, detail: 3, sharpness: 0.85, colorA: WHITE, colorB: rgb(0.83, 0.75, 0.65), size: '1024' }),
    wave('glue', { kind: 'bands', count: 40, distortion: 0.02, detail: 3, sharpness: 0.9, colorA: WHITE, colorB: rgb(0.66, 0.57, 0.48), size: '1024' }),
    math('both', 'multiply'),
    noise('fibre', rgb(0.72, 0.68, 0.62), WHITE, { scale: 3, stretchX: 24, contrast: 2.2, seed: 5 }),
    math('color', 'multiply'),
    vary(0.15, 6, { stretchX: 6 }),
    mat('m', { baseColor: lin(0.54, 0.35, 0.18), roughness: 0.55, bumpHeight: 0.0001, grain: 'x' }),
  ],
  wires: ['layers.image -> both.image', 'glue.image -> both.b', 'both.image -> color.image', 'fibre.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'both.image -> m.heightMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'layers', param: 'count', label: 'Layers', min: 1, max: 64 }, bumpShow('m', 'Groove depth', 0.002, true)],
  thumb: 0.045,
});

const PAINTED = material({
  id: 'painted-wood', title: 'Painted wood', keywords: ['paint', 'peeling', 'worn', 'distressed', 'wood', 'shabby', 'board'], description: 'Painted boards with the paint worn through to the wood in places.', size: 0.8,
  nodes: [
    wave('figure', { kind: 'wood', count: 12, pores: 0.6, distortion: 0.5, sharpness: 0.5, colorA: WHITE, colorB: rgb(0.55, 0.45, 0.35) }),
    mat('bare', { baseColor: lin(0.3, 0.18, 0.09), roughness: 0.65, bumpHeight: 0.002 }, 'Bare wood'),
    noise('brush', rgb(0.9, 0.9, 0.9), WHITE, { scale: 4, stretchX: 16, contrast: 2 }),
    noise('brushh', grey(0.35), grey(0.65), { scale: 8, stretchX: 24, contrast: 1.6, seed: 6 }),
    mat('paint', { baseColor: lin(0.09, 0.22, 0.27), roughness: 0.42, bumpHeight: 0.0015 }, 'Paint'),
    noise('chips', grey(0), grey(1), { scale: 4, stretchX: 3, detail: 8, roughness: 0.7, contrast: 1, seed: 17, size: '1024' }),
    math('wear', 'add', { amount: -0.02 }),
    levels('edge', { inBlack: 0.56, inWhite: 0.6 }),
    mix('m'),
  ],
  wires: ['figure.image -> bare.colorMap', 'figure.image -> bare.heightMap', 'brush.image -> paint.colorMap', 'brushh.image -> paint.heightMap', 'chips.image -> wear.image', 'wear.image -> edge.image', 'edge.image -> m.mask', 'paint.material -> m.a', 'bare.material -> m.b'],
  show: [colorShow('paint', 'Paint color'), amountShow('wear', 'Wear'), colorShow('bare', 'Wood color'), roughShow('paint', 'Paint roughness', true)],
  thumb: 0.6,
});

// ---------------------------------------------------------------- fabric and skin

const LEATHER = material({
  id: 'leather', title: 'Leather', keywords: ['hide', 'grain', 'sofa', 'bag', 'saddle', 'skin', 'fabric'], description: 'Full grain leather: pebbled cells, creases and a soft sheen.', size: 0.15,
  nodes: [
    noise('pebble', grey(0.2), grey(1), { kind: 'cells', scale: 96, detail: 3, roughness: 0.5, contrast: 1.6, brightness: 0.1, size: '1024' }),
    // (the creases and blotches are fine and soft: anything broad and strong shows the repeat on a ball)
    noise('crease', WHITE, grey(0.7), { kind: 'ridged', scale: 18, detail: 5, distortion: 0.6, contrast: 1.2, seed: 9, size: '1024' }),
    math('height', 'multiply'),
    ...mottle(rgb(0.86, 0.85, 0.84), rgb(0.88, 0.87, 0.86), 7),
    math('shade', 'multiply'),
    levels('cavity', { outBlack: 0.62 }),
    vary(0.13, 24),
    mat('m', { baseColor: lin(0.16, 0.063, 0.027), roughness: 0.42, bumpHeight: 0.00035, coat: 0.12, coatRoughness: 0.3 }),
  ],
  wires: ['pebble.image -> height.image', 'crease.image -> height.b', 'height.image -> m.heightMap', ...MOTTLE, 'height.image -> cavity.image', 'color.image -> shade.image', 'cavity.image -> shade.b', 'shade.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Grain depth', 0.0015), { node: 'pebble', param: 'scale', label: 'Pebble count', min: 32, max: 192, advanced: true }],
  thumb: 0.07,
});

const SUEDE = material({
  id: 'suede', title: 'Suede', keywords: ['nubuck', 'leather', 'nap', 'fuzzy', 'shoe', 'fabric'], description: 'Suede: a short matte nap that shows brushed light and dark patches.', size: 0.25,
  nodes: [
    noise('big', grey(0.76), WHITE, { scale: 3, detail: 4, distortion: 0.6, contrast: 1.5, seed: 3 }),
    noise('small', grey(0.9), WHITE, { scale: 18, detail: 4, contrast: 1.4, seed: 8, size: '1024' }),
    math('color', 'multiply'),
    noise('nap', grey(0), grey(1), { kind: 'grain', size: '1024', contrast: 1 }),
    vary(0.08, 6),
    mat('m', { baseColor: lin(0.15, 0.066, 0.028), roughness: 0.95, specularLevel: 0.1, sheen: 0.4, sheenRoughness: 0.55, sheenTint: rgb(0.82, 0.62, 0.48), bumpHeight: 0.0004 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'nap.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), { node: 'm', param: 'sheen', label: 'Nap sheen' }, bumpShow('m', 'Nap depth', 0.002), roughShow('m', 'Roughness', true)],
});

interface Cloth { id: string; title: string; words: string[]; desc: string; weave: 'plain' | 'twill'; threads: number; warp: [number, number, number]; weft: [number, number, number]; size: number; bump: number; wear: RGBA; thickness?: number; shade?: number; thumb?: number }
const cloth = (c: Cloth) =>
  material({
    id: c.id, title: c.title, keywords: ['fabric', 'cloth', 'textile', 'woven', ...c.words], description: c.desc, size: c.size,
    nodes: [
      weave('threads', { weave: c.weave, threadsX: c.threads, threadsY: c.threads, thickness: c.thickness ?? 0.92, fuzz: 0.4 }),
      // lower threads sit in shadow
      levels('shade', { inWhite: 0.8, outBlack: c.shade ?? 0.35 }),
      noise('fade', c.wear, WHITE, { scale: 3, stretchY: 3, contrast: 2, seed: 11 }),
      noise('slub', grey(0.8), WHITE, { scale: 3, stretchX: 32, contrast: 2.2, seed: 13 }),
      math('tone', 'multiply'),
      mat('warp', { baseColor: lin(...c.warp), roughness: 0.85, specularLevel: 0.15, sheen: 0.1, sheenRoughness: 0.5, bumpHeight: c.bump }, 'Warp thread'),
      mat('weft', { baseColor: lin(...c.weft), roughness: 0.9, specularLevel: 0.15, sheen: 0.1, sheenRoughness: 0.5, bumpHeight: c.bump }, 'Weft thread'),
      math('warpc', 'multiply'),
      math('weftc', 'multiply'),
      mix('m', { heightBlend: 0 }),
    ],
    wires: ['threads.image -> shade.image', 'fade.image -> tone.image', 'slub.image -> tone.b', 'shade.image -> warpc.image', 'tone.image -> warpc.b', 'shade.image -> weftc.image', 'slub.image -> weftc.b', 'warpc.image -> warp.colorMap', 'weftc.image -> weft.colorMap', 'threads.image -> warp.heightMap', 'threads.image -> weft.heightMap', 'weft.material -> m.a', 'warp.material -> m.b', 'threads.mask -> m.mask'],
    show: [colorShow('warp', 'Color'), colorShow('weft', 'Second color'), { node: 'threads', param: 'threadsX', label: 'Threads across', min: 8, max: 160, advanced: true }, { node: 'threads', param: 'threadsY', label: 'Threads down', min: 8, max: 160, advanced: true }, bumpShow('warp', 'Thread depth', 0.004, true)],
    thumb: c.thumb ?? 0.14,
  });
const CLOTHS = [
  cloth({ id: 'denim', title: 'Denim', words: ['jeans', 'twill', 'indigo', 'blue'], desc: 'Denim: indigo twill with a pale cross thread and faded streaks.', weave: 'twill', threads: 64, warp: [0.012, 0.035, 0.11], weft: [0.12, 0.17, 0.26], size: 0.08, bump: 0.001, wear: rgb(0.6, 0.62, 0.66) }),
  cloth({ id: 'canvas', title: 'Cotton canvas', words: ['canvas', 'linen', 'cotton', 'tote', 'beige', 'sail'], desc: 'Cotton canvas: a coarse plain weave of natural thread.', weave: 'plain', threads: 24, warp: [0.46, 0.35, 0.19], weft: [0.3, 0.22, 0.12], size: 0.05, bump: 0.0018, wear: rgb(0.86, 0.84, 0.8), thickness: 0.82, shade: 0.18, thumb: 0.05 }),
];

const VELVET = material({
  id: 'velvet', title: 'Velvet', keywords: ['velour', 'plush', 'soft', 'curtain', 'fabric', 'cloth', 'red'], description: 'Velvet: deep color that glows toward the edges, with crushed patches.', size: 0.5,
  nodes: [
    noise('crush', rgb(0.84, 0.84, 0.84), WHITE, { scale: 3, distortion: 0.9, contrast: 1.6, seed: 5 }),
    noise('pile', grey(0.75), WHITE, { kind: 'grain', size: '1024' }),
    math('color', 'multiply'),
    vary(0.04, 4, { distortion: 0.7 }),
    mat('m', { baseColor: lin(0.22, 0.008, 0.025), roughness: 0.82, specularLevel: 0.08, sheen: 0.7, sheenRoughness: 0.28, sheenTint: rgb(0.85, 0.2, 0.3), bumpHeight: 0.0006 }),
  ],
  wires: ['crush.image -> color.image', 'pile.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'pile.image -> m.heightMap'],
  show: [colorShow('m'), colorShow('m', 'Edge glow color', 'sheenTint'), { node: 'm', param: 'sheen', label: 'Sheen' }, roughShow('m', 'Roughness', true)],
});

// ---------------------------------------------------------------- ground and wall

const BRICK = material({
  id: 'brick', title: 'Brick', keywords: ['wall', 'masonry', 'mortar', 'clay', 'red', 'building'], description: 'A brick wall: fired clay bricks of uneven color in gritty mortar.', size: 1, fit: [4, 'courses'],
  nodes: [
    // (the Rows setting: the pattern and the Materials that fit it to pieces read the same number)
    { id: 'courses', type: 'value', params: { value: 12 }, label: 'Rows' },
    tiles('wall', { layout: 'brick', columns: 4, rows: 12, gap: 0.14, bevel: 0.16, rounded: 0.08, chips: 0.35, uneven: 0.45 }),
    gradient('each', [rgb(0.55, 0.45, 0.45), rgb(1, 0.92, 0.86), rgb(0.78, 0.62, 0.55), rgb(1, 1, 1)]),
    noise('grit', rgb(0.68, 0.66, 0.64), WHITE, { scale: 24, contrast: 2, detail: 6, size: '1024' }),
    math('color', 'multiply'),
    noise('sandc', grey(0.55), WHITE, { kind: 'grain', size: '512' }),
    noise('sandh', grey(0), grey(0.25), { scale: 48, detail: 5, contrast: 1.5, seed: 4 }),
    mat('mortar', { baseColor: lin(0.36, 0.33, 0.28), roughness: 0.95, specularLevel: 0.25, bumpHeight: 0.006, heightMode: 'both', heightLevel: -0.012, edgeRound: 0.012 }, 'Mortar'),
    mat('brick', { baseColor: lin(0.32, 0.09, 0.045), roughness: 0.82, specularLevel: 0.3, bumpHeight: 0.016, heightMode: 'both', heightLevel: -0.006, edgeRound: 0.012 }, 'Bricks'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['courses.value -> wall.rows', 'wall.random -> each.image', 'each.image -> color.image', 'grit.image -> color.b', 'color.image -> brick.colorMap', 'wall.image -> brick.heightMap', 'sandc.image -> mortar.colorMap', 'sandh.image -> mortar.heightMap', 'mortar.material -> m.a', 'brick.material -> m.b', 'wall.mask -> m.mask'],
  show: [colorShow('brick', 'Brick color'), colorShow('mortar', 'Mortar color'), { node: 'wall', param: 'gap', label: 'Mortar width', min: 0.02, max: 0.35 }, { node: 'wall', param: 'chips', label: 'Chipped edges' }, bumpShow('brick', 'Depth', 0.04, true), { node: 'courses', param: 'value', label: 'Rows', min: 2, max: 32, advanced: true }],
});

// Big chunky bricks and thick leafy moss. The relief only grows outward (Height level = half the Bump height: the deepest mortar sits
// on the shape), so the mortar notches show at the corners of a box too.
const MOSSY = material({
  id: 'mossy-brick', title: 'Mossy brick', keywords: ['moss', 'wall', 'masonry', 'mortar', 'overgrown', 'ivy', 'old', 'ruin', 'garden', 'chunky', 'displacement'], description: 'Big uneven bricks with deep mortar joints under thick leafy moss.', size: 1 / 0.7, fit: [3, 8],
  nodes: [
    tiles('wall', { layout: 'brick', columns: 3, rows: 8, gap: 0.12, bevel: 0.18, chips: 0.45, uneven: 0.55 }),
    { id: 'tones', type: 'gradient-map', params: { palette: [[0.26, 0.09, 0.07], [0.45, 0.16, 0.09], [0.54, 0.25, 0.14], [0.33, 0.12, 0.09]] } },
    { id: 'grit', type: 'texture-noise', params: { kind: 'soft', scale: 32, detail: 6, roughness: 0.8, contrast: 1.4, colorA: grey(0.62), colorB: WHITE } },
    math('face', 'multiply'),
    { id: 'mortar', type: 'texture-noise', params: { kind: 'soft', scale: 48, detail: 4, colorA: rgb(0.48, 0.45, 0.4), colorB: rgb(0.68, 0.65, 0.58) } },
    { id: 'color', type: 'merge', params: { fit: 'stretch' } },
    { id: 'joints', type: 'invert', params: {} },
    mat('brick', { baseColor: WHITE, roughness: 0.85, bumpHeight: 0.08, heightMode: 'both', heightLevel: 0.04, reliefSlope: 78, edgeRound: 0.03 }, 'Bricks'),
    { id: 'leaves', type: 'texture-noise', params: { kind: 'billow', scale: 28, detail: 6, roughness: 0.7, contrast: 1.6, colorA: rgb(0.04, 0.09, 0.02), colorB: rgb(0.22, 0.31, 0.06), seed: 3 } },
    { id: 'clumps', type: 'texture-noise', params: { kind: 'billow', scale: 20, detail: 6, roughness: 0.6, brightness: -0.02, seed: 3 } },
    mat('moss', { baseColor: WHITE, roughness: 0.95, specularLevel: 0.2, sheen: 0.4, sheenTint: rgb(0.6, 0.8, 0.3), bumpHeight: 0.05, heightMode: 'both', heightLevel: 0.04, reliefSlope: 78, edgeRound: 0.03 }, 'Moss'),
    { id: 'patch', type: 'texture-noise', params: { kind: 'soft', scale: 3, detail: 7, roughness: 0.65, contrast: 3.5, brightness: -0.04, seed: 8 } },
    mix('m', { heightBlend: 0.8 }),
  ],
  wires: [
    'wall.random -> tones.image', 'tones.image -> face.image', 'grit.image -> face.b', 'face.image -> color.background', 'mortar.image -> color.foreground', 'wall.mask -> joints.image', 'joints.image -> color.mask',
    'color.image -> brick.colorMap', 'wall.image -> brick.heightMap', 'leaves.image -> moss.colorMap', 'clumps.image -> moss.heightMap',
    'brick.material -> m.a', 'moss.material -> m.b', 'patch.image -> m.mask',
  ],
  show: [{ node: 'tones', param: 'palette', label: 'Brick colors' }, colorShow('mortar', 'Mortar color', 'colorB'), colorShow('moss', 'Moss tint'), { node: 'patch', param: 'brightness', label: 'Moss', min: -0.3, max: 0.3, hint: 'Higher = more of it.' }, { node: 'wall', param: 'chips', label: 'Chipped edges', advanced: true }, bumpShow('brick', 'Depth', 0.1, true), { node: 'patch', param: 'seed', label: 'Moss shape', min: 0, max: 99, advanced: true }],
  thumb: 1.3,
});

const MOSSY_WALL = material({
  id: 'mossy-wall', title: 'Mossy wall', keywords: ['moss', 'wall', 'masonry', 'mortar', 'overgrown', 'old', 'ruin', 'garden', 'damp', 'displacement'], description: 'A calm old brick wall: small bricks, sunken mortar and soft cushions of moss.', size: 1, fit: [4, 12],
  nodes: [
    tiles('wall', { layout: 'brick', columns: 4, rows: 12, gap: 0.13, bevel: 0.14, rounded: 0.12, chips: 0.6, uneven: 0.55, size: '1024' }),
    gradient('each', [rgb(0.45, 0.36, 0.38), rgb(1, 0.92, 0.86), rgb(0.62, 0.45, 0.42), rgb(0.9, 0.78, 0.62), rgb(0.55, 0.5, 0.5)]),
    noise('grit', rgb(0.5, 0.48, 0.46), WHITE, { scale: 20, contrast: 2.2, detail: 7, size: '1024' }),
    math('color', 'multiply'),
    // (hardly any of it moves the surface: the pitted face is in the normal picture)
    noise('face', grey(0.93), WHITE, { scale: 24, detail: 6, roughness: 0.65, contrast: 2, seed: 6, size: '1024' }),
    noise('pitted', grey(0), grey(1), { scale: 24, detail: 6, roughness: 0.65, contrast: 2, seed: 6, size: '1024' }),
    { id: 'pits', type: 'normal-map', params: { strength: 4 } },
    math('brickh', 'multiply'),
    noise('sandc', grey(0.55), WHITE, { kind: 'grain', size: '512' }),
    noise('sandh', grey(0.2), grey(0.8), { scale: 48, detail: 5, contrast: 1.8, seed: 4, size: '1024' }),
    mat('mortar', { baseColor: lin(0.3, 0.27, 0.22), roughness: 0.95, specularLevel: 0.2, bumpHeight: 0.008, heightMode: 'both', heightLevel: -0.02, edgeRound: 0.012 }, 'Mortar'),
    mat('brick', { baseColor: lin(0.32, 0.09, 0.045), roughness: 0.82, specularLevel: 0.3, bumpHeight: 0.022, heightMode: 'both', heightLevel: -0.008, edgeRound: 0.012 }, 'Bricks'),
    mix('laid', { heightBlend: 0 }),
    // where the moss grows: in the joints and on the top edges of the bricks under them (one soft band, a little low), thinning out
    // over the faces, in big patches with bare wall between them
    tiles('joints', { layout: 'brick', columns: 4, rows: 12, gap: 0.1, bevel: 0.85, rounded: 0.3, chips: 0.5, uneven: 0, size: '512' }),
    { id: 'near', type: 'invert', params: {} },
    { id: 'ledge', type: 'transform', params: { translate: [0, 0.008], edge: 'wrap' } },
    noise('patch', grey(0), grey(1), { scale: 3, detail: 6, roughness: 0.6, contrast: 3.2, seed: 8, size: '1024' }),
    math('grow', 'average'),
    levels('where', { inBlack: 0.3, inWhite: 0.7 }),
    math('thick', 'multiply'),
    noise('ragged', grey(0.22), grey(0.78), { scale: 40, detail: 4, roughness: 0.6, contrast: 1.6, seed: 12, size: '1024' }),
    math('frayed', 'add', { amount: -0.5 }),
    math('rough', 'add'),
    math('more', 'add', { amount: 0 }),
    levels('cover', { inBlack: 0.48, inWhite: 0.76 }),
    // low soft cushions move the surface; the fine grain and the tufts are only in the normal picture
    noise('cushion', grey(0.15), grey(0.85), { scale: 16, detail: 2, contrast: 2, seed: 17, size: '1024' }),
    noise('tufts', grey(0), grey(1), { kind: 'billow', scale: 64, detail: 3, distortion: 0.3, contrast: 2, seed: 3, size: '1024' }),
    { id: 'fuzz', type: 'normal-map', params: { strength: 3.5 } },
    math('tone', 'average'),
    gradient('greens', [rgb(0.42, 0.47, 0.47), rgb(0.55, 0.61, 0.6), rgb(0.72, 0.77, 0.74), rgb(1, 1, 1)]),
    noise('age', rgb(0.74, 0.76, 0.74), WHITE, { scale: 6, detail: 6, contrast: 2.5, seed: 29 }),
    math('mossc', 'multiply'),
    mat('moss', { baseColor: lin(0.11, 0.15, 0.03), roughness: 1, specularLevel: 0.04, sheen: 0.08, sheenRoughness: 0.5, sheenTint: rgb(0.5, 0.58, 0.25), bumpHeight: 0.008, heightMode: 'both', heightLevel: 0.004, edgeRound: 0.012 }, 'Moss'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: [
    'wall.random -> each.image', 'each.image -> color.image', 'grit.image -> color.b', 'color.image -> brick.colorMap', 'wall.image -> brickh.image', 'face.image -> brickh.b', 'brickh.image -> brick.heightMap',
    'pitted.image -> pits.image', 'pits.image -> brick.normalMap',
    'sandc.image -> mortar.colorMap', 'sandh.image -> mortar.heightMap', 'mortar.material -> laid.a', 'brick.material -> laid.b', 'wall.mask -> laid.mask',
    'joints.image -> near.image', 'near.image -> ledge.image', 'ledge.image -> grow.image', 'patch.image -> grow.b', 'patch.image -> where.image', 'grow.image -> thick.image', 'where.image -> thick.b',
    'ragged.image -> frayed.image', 'thick.image -> rough.image', 'frayed.image -> rough.b', 'rough.image -> more.image', 'more.image -> cover.image',
    'cushion.image -> moss.heightMap', 'tufts.image -> fuzz.image', 'fuzz.image -> moss.normalMap', 'cushion.image -> tone.image', 'tufts.image -> tone.b', 'tone.image -> greens.image', 'greens.image -> mossc.image', 'age.image -> mossc.b', 'mossc.image -> moss.colorMap',
    'laid.material -> m.a', 'moss.material -> m.b', 'cover.image -> m.mask',
  ],
  show: [colorShow('brick', 'Brick color'), colorShow('mortar', 'Mortar color'), colorShow('moss', 'Moss color'), amountShow('more', 'Moss'), { node: 'wall', param: 'chips', label: 'Chipped edges', advanced: true }, bumpShow('brick', 'Depth', 0.04, true), { node: 'patch', param: 'seed', label: 'Moss shape', min: 0, max: 99, advanced: true }],
});

const PLASTER = material({
  id: 'plaster', title: 'Plaster', keywords: ['stucco', 'wall', 'render', 'paint', 'white', 'interior'], description: 'Trowelled wall plaster: broad overlapping strokes, small pits and a chalky face.', size: 1,
  nodes: [
    noise('trowel', grey(0), grey(1), { scale: 6, stretchX: 2, detail: 3, distortion: 1, contrast: 1.6, seed: 2, size: '1024' }),
    levels('stroke', { inBlack: 0.43, inWhite: 0.6 }),
    noise('trowel2', grey(0), grey(1), { scale: 7, stretchY: 2, detail: 3, distortion: 1, contrast: 1.6, seed: 41, size: '1024' }),
    levels('stroke2', { inBlack: 0.45, inWhite: 0.62 }),
    math('both', 'average'),
    noise('pits', WHITE, grey(0.75), { kind: 'billow', scale: 48, detail: 3, contrast: 1.8, seed: 14, size: '1024' }),
    math('height', 'multiply'),
    levels('tone', { outBlack: 0.87 }),
    noise('cloud', rgb(0.9, 0.89, 0.87), WHITE, { scale: 4, detail: 6, contrast: 2, seed: 3 }),
    math('color', 'multiply'),
    vary(0.08, 4),
    mat('m', { baseColor: lin(0.34, 0.28, 0.2), roughness: 0.92, specularLevel: 0.2, bumpHeight: 0.012 }),
  ],
  wires: ['trowel.image -> stroke.image', 'trowel2.image -> stroke2.image', 'stroke.image -> both.image', 'stroke2.image -> both.b', 'both.image -> height.image', 'pits.image -> height.b', 'height.image -> m.heightMap', 'both.image -> tone.image', 'tone.image -> color.image', 'cloud.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), bumpShow('m', 'Texture depth', 0.03), roughShow('m'), { node: 'trowel', param: 'scale', label: 'Stroke count', min: 2, max: 24, advanced: true }],
});

// An old brick wall with its plaster coming off. ONE noise says where (`lost`), pushed up or down by "Fallen off"; every border is a
// Levels of that same picture at its own threshold, so the hole, the browner coat beside it and the lifted lip always follow each other:
// the lip just under 0.57, the bare coat from 0.57, brick from 0.62.
const at = (id: string, t: number) => levels(id, { inBlack: t, inWhite: t + 0.012 });
const OLD_PLASTER = material({
  id: 'old-plaster', title: 'Old plaster', keywords: ['stucco', 'wall', 'brick', 'ruin', 'crumbling', 'peeling', 'damaged', 'weathered', 'facade', 'village', 'cracks', 'render', 'broken', 'displacement', 'damp', 'rain streaks', 'water stains'], description: 'An old brick wall whose limewashed plaster has partly fallen off, with cracks and lifting edges.', size: 2.4, fit: [10, 32],
  nodes: [
    // ---- the brick wall underneath
    tiles('wall', { layout: 'brick', columns: 10, rows: 32, gap: 0.13, bevel: 0.2, rounded: 0.14, chips: 0.6, uneven: 0.65, size: '1024' }),
    gradient('each', [rgb(0.45, 0.42, 0.45), rgb(1, 0.95, 0.9), rgb(0.66, 0.58, 0.55), rgb(0.95, 0.94, 0.86), rgb(0.56, 0.55, 0.57), rgb(0.85, 0.7, 0.6)]),
    noise('grit', rgb(0.6, 0.58, 0.55), WHITE, { scale: 32, contrast: 1.8, detail: 6, size: '1024' }),
    math('brickc', 'multiply'),
    noise('sandc', grey(0.6), WHITE, { kind: 'grain', size: '512' }),
    noise('sandh', grey(0.3), grey(0.7), { scale: 64, detail: 4, contrast: 1.5, seed: 4, size: '1024' }),
    // old mortar and plaster dust left smeared on the faces
    noise('dust', grey(1), grey(0.45), { scale: 10, detail: 6, roughness: 0.6, contrast: 2.5, seed: 31, size: '1024' }),
    math('bricks', 'multiply'),
    mat('mortar', { baseColor: lin(0.34, 0.285, 0.2), roughness: 0.95, specularLevel: 0.2, bumpHeight: 0.008, heightMode: 'both', heightLevel: 0.002, reliefSlope: 56, edgeRound: 0.014 }, 'Mortar'),
    mat('brick', { baseColor: lin(0.25, 0.115, 0.07), roughness: 0.86, specularLevel: 0.25, bumpHeight: 0.012, heightMode: 'both', heightLevel: 0.006, reliefSlope: 56, edgeRound: 0.014 }, 'Bricks'),
    mix('laid', { heightBlend: 0 }),
    // how far the brick face sits behind the plaster face. The wall only grows outward (the brick on the shape, the coats proud of it),
    // so a break at the corner of a box shows as a notch: relief that sinks there runs out flat.
    { id: 'depth', type: 'value', params: { value: 0.025 }, label: 'Plaster depth' },
    { id: 'faceat', type: 'math', params: { op: 'add', b: 0.006 } },
    { id: 'coatat', type: 'math', params: { op: 'subtract', b: 0.004 } },
    // ---- where the plaster is gone
    noise('gone', grey(0), grey(1), { scale: 2, detail: 8, roughness: 0.57, distortion: 0.2, contrast: 1.5, seed: 5, size: '1024' }),
    { id: 'fallen', type: 'value', params: { value: 0.35 }, label: 'Fallen off' },
    // (0 takes the picture down until nothing reaches a threshold; the curve gives the small amounts more of the slider)
    { id: 'curve', type: 'math', params: { op: 'power', b: 0.53 } },
    { id: 'reach', type: 'math', params: { op: 'multiply', b: 0.94 } },
    { id: 'push', type: 'math', params: { op: 'subtract', b: 0.52 } },
    math('lost', 'add', { amount: 0 }),
    at('bare', 0.57),
    at('hole', 0.62),
    // ---- the browner base coat beside the holes
    noise('coatc', rgb(0.7, 0.68, 0.64), WHITE, { scale: 24, detail: 7, roughness: 0.65, contrast: 2, seed: 19, size: '1024' }),
    noise('coath', grey(0.15), grey(0.85), { scale: 40, detail: 6, roughness: 0.7, contrast: 1.6, seed: 23, size: '1024' }),
    mat('coat', { baseColor: lin(0.2, 0.135, 0.075), roughness: 0.97, specularLevel: 0.15, bumpHeight: 0.006, heightMode: 'both', heightLevel: 0.021, reliefSlope: 56, edgeRound: 0.014 }, 'Base coat'),
    mix('under', { heightBlend: 0 }),
    // ---- the lip: the face lifts toward the break, and shows its pale thickness at the very edge
    levels('ramp', { inBlack: 0.515, inWhite: 0.57 }),
    { id: 'raised', type: 'value', params: { value: 0.6 }, label: 'Raised edge' },
    math('raise', 'multiply', { amount: 0.6 }),
    levels('lift', { outWhite: 0.45 }),
    levels('brim', { inBlack: 0.54, inWhite: 0.555 }),
    math('pale', 'multiply'),
    noise('nicks', grey(0.2), WHITE, { scale: 24, detail: 6, contrast: 3, seed: 37, size: '1024' }),
    math('lipmask', 'multiply'),
    // ---- cracks: the middle line of a soft noise is long and wanders; only parts of it are kept, more of them near the holes
    noise('veins', grey(0), grey(1), { scale: 2, detail: 7, roughness: 0.48, distortion: 0.2, contrast: 2.6, seed: 43, size: '1024' }),
    math('off', 'difference', { amount: 0.5 }),
    levels('line', { inBlack: 0.003, inWhite: 0.013, outBlack: 1, outWhite: 0 }),
    levels('near', { inBlack: 0.3, inWhite: 0.55 }),
    noise('some', grey(0), grey(1), { scale: 2, detail: 3, contrast: 2.5, seed: 47 }),
    levels('few', { inBlack: 0.5, inWhite: 0.6 }),
    math('gate', 'larger'),
    math('crack', 'multiply'),
    math('cracked', 'multiply', { amount: 0.7 }),
    // ---- the plaster face: limewash in soft blotches, faint trowel strokes, fine chalk
    noise('cloud', rgb(0.77, 0.74, 0.69), WHITE, { scale: 3, detail: 8, roughness: 0.68, contrast: 2.2, seed: 3 }),
    noise('chalk', rgb(0.9, 0.89, 0.87), WHITE, { scale: 18, detail: 6, roughness: 0.7, contrast: 2, seed: 9, size: '1024' }),
    math('wash', 'multiply'),
    levels('dark', { outBlack: 1, outWhite: 0.2 }),
    math('facec', 'multiply'),
    noise('trowel', grey(0.35), grey(0.65), { scale: 5, stretchX: 2, detail: 4, distortion: 1, contrast: 1.8, seed: 41, size: '1024' }),
    noise('tooth', grey(0.85), grey(1), { scale: 64, detail: 4, contrast: 1.8, seed: 14, size: '1024' }),
    math('skim', 'multiply'),
    math('lifted', 'add'),
    levels('sunk', { outWhite: 0.5 }),
    math('faceh', 'subtract'),
    mat('face', { baseColor: lin(0.5, 0.385, 0.235), roughness: 0.93, specularLevel: 0.15, bumpHeight: 0.02, heightMode: 'both', heightLevel: 0.031, reliefSlope: 56, edgeRound: 0.014 }, 'Plaster'),
    mat('edge', { baseColor: lin(0.68, 0.62, 0.5), roughness: 0.95, specularLevel: 0.15, bumpHeight: 0.02, heightMode: 'both', heightLevel: 0.031, reliefSlope: 56, edgeRound: 0.014 }, 'Broken edge'),
    mix('skin', { heightBlend: 0 }),
    mix('m', { heightBlend: 0 }),
    // ---- water, laid over the finished wall by the shape of the model (a Wear Mask each). Each look is the wall itself mixed part way
    // to a tint, so the cracks and the bricks stay visible through it
    { id: 'damp', type: 'value', params: { value: 0.35 }, label: 'Damp' },
    { id: 'dampcurve', type: 'math', params: { op: 'power', b: 0.6 } },
    { id: 'tide', type: 'math', params: { op: 'multiply', b: 0.9 }, label: 'Tide line' },
    // the salt dries out just above the water: the same border a little higher, mostly covered by the damp
    { id: 'saltat', type: 'math', params: { op: 'multiply', b: 1.06 }, label: 'Salt line' },
    { id: 'dampw', type: 'math', params: { op: 'multiply', b: 0.22 } },
    { id: 'dampb', type: 'math', params: { op: 'multiply', b: 0.2 } },
    wear('dampmask', { where: 'low', breakup: 0.6, softness: 0.3, seed: 4 }, 'Rising damp'),
    wear('saltmask', { where: 'low', breakup: 0.6, softness: 0.3, seed: 4 }, 'Salt'),
    noise('mould', rgb(1, 0.93, 0.84), rgb(0.62, 0.62, 0.54), { scale: 6, detail: 8, roughness: 0.7, contrast: 1.6, seed: 61 }),
    mat('wet', { baseColor: lin(0.028, 0.02, 0.009), roughness: 0.22, specularLevel: 0.45 }, 'Damp tint'),
    mat('salt', { baseColor: lin(0.74, 0.72, 0.66), roughness: 0.96, specularLevel: 0.15 }, 'Salt tint'),
    mix('soaked', { mask: 0.6, heightBlend: 0 }),
    mix('crust', { mask: 0.3, heightBlend: 0 }),
    mix('salted', { heightBlend: 0.3 }),
    mix('damped', { heightBlend: 0.3 }),
    // lowest down it stays wet, and green grows
    { id: 'footat', type: 'math', params: { op: 'multiply', b: 0.62 }, label: 'Foot line' },
    wear('footmask', { where: 'low', breakup: 0.65, softness: 0.45, seed: 9 }, 'Wet foot'),
    mat('algae', { baseColor: lin(0.018, 0.019, 0.007), roughness: 0.3, specularLevel: 0.4 }, 'Green tint'),
    mix('mossed', { mask: 0.62, heightBlend: 0 }),
    mix('footed', { heightBlend: 0.6 }),
    { id: 'rain', type: 'value', params: { value: 0.4 }, label: 'Rain streaks' },
    { id: 'rainamount', type: 'math', params: { op: 'power', b: 0.8 } },
    { id: 'rainw', type: 'math', params: { op: 'multiply', b: 0.14 } },
    { id: 'rainb', type: 'math', params: { op: 'multiply', b: 0.06 } },
    wear('rainmask', { where: 'under', streaks: 0.85, breakup: 0.6, softness: 0.3, seed: 2 }, 'Under ledges'),
    mat('soot', { baseColor: lin(0.102, 0.072, 0.042), roughness: 0.8, specularLevel: 0.2 }, 'Streak tint'),
    mix('dirty', { mask: 0.88, heightBlend: 0 }),
    mix('streaked', { heightBlend: 0.2 }),
  ],
  wires: [
    'depth.value -> faceat.a', 'depth.value -> coatat.a', 'faceat.value -> face.heightLevel', 'faceat.value -> edge.heightLevel', 'coatat.value -> coat.heightLevel',
    'wall.random -> each.image', 'each.image -> brickc.image', 'grit.image -> brickc.b', 'brickc.image -> brick.colorMap', 'wall.image -> brick.heightMap',
    'sandc.image -> mortar.colorMap', 'sandh.image -> mortar.heightMap', 'wall.mask -> bricks.image', 'dust.image -> bricks.b',
    'mortar.material -> laid.a', 'brick.material -> laid.b', 'bricks.image -> laid.mask',
    'fallen.value -> curve.a', 'curve.value -> reach.a', 'reach.value -> push.a', 'push.value -> lost.amount', 'gone.image -> lost.image', 'lost.image -> bare.image', 'lost.image -> hole.image',
    'coatc.image -> coat.colorMap', 'coath.image -> coat.heightMap', 'coat.material -> under.a', 'laid.material -> under.b', 'hole.image -> under.mask',
    'lost.image -> ramp.image', 'ramp.image -> raise.image', 'raised.value -> raise.amount', 'raised.value -> pale.amount', 'raise.image -> lift.image', 'lost.image -> brim.image', 'brim.image -> pale.image', 'pale.image -> lipmask.image', 'nicks.image -> lipmask.b',
    'veins.image -> off.image', 'off.image -> line.image', 'lost.image -> near.image', 'some.image -> few.image', 'near.image -> gate.image', 'few.image -> gate.b', 'line.image -> crack.image', 'gate.image -> crack.b', 'crack.image -> cracked.image',
    'cloud.image -> wash.image', 'chalk.image -> wash.b', 'cracked.image -> dark.image', 'wash.image -> facec.image', 'dark.image -> facec.b', 'facec.image -> face.colorMap',
    'trowel.image -> skim.image', 'tooth.image -> skim.b', 'skim.image -> lifted.image', 'lift.image -> lifted.b', 'cracked.image -> sunk.image', 'lifted.image -> faceh.image', 'sunk.image -> faceh.b',
    'faceh.image -> face.heightMap', 'faceh.image -> edge.heightMap', 'chalk.image -> edge.colorMap',
    'face.material -> skin.a', 'edge.material -> skin.b', 'lipmask.image -> skin.mask',
    'skin.material -> m.a', 'under.material -> m.b', 'bare.image -> m.mask',
    'damp.value -> dampcurve.a', 'dampcurve.value -> tide.a', 'tide.value -> dampmask.strength', 'tide.value -> saltat.a', 'saltat.value -> saltmask.strength',
    'size.value -> dampw.a', 'dampw.value -> dampmask.width', 'dampw.value -> saltmask.width', 'size.value -> dampb.a', 'dampb.value -> dampmask.breakupSize', 'dampb.value -> saltmask.breakupSize',
    'mould.image -> wet.colorMap', 'm.material -> soaked.a', 'wet.material -> soaked.b', 'm.material -> crust.a', 'salt.material -> crust.b',
    'm.material -> salted.a', 'crust.material -> salted.b', 'saltmask.mask -> salted.where',
    'salted.material -> damped.a', 'soaked.material -> damped.b', 'dampmask.mask -> damped.where',
    'rain.value -> rainamount.a', 'rainamount.value -> rainmask.strength', 'size.value -> rainw.a', 'rainw.value -> rainmask.width', 'size.value -> rainb.a', 'rainb.value -> rainmask.breakupSize',
    'm.material -> dirty.a', 'soot.material -> dirty.b',
    'm.material -> mossed.a', 'algae.material -> mossed.b', 'damped.material -> footed.a', 'mossed.material -> footed.b', 'footmask.mask -> footed.where',
    'tide.value -> footat.a', 'footat.value -> footmask.strength', 'dampw.value -> footmask.width', 'dampb.value -> footmask.breakupSize',
    'footed.material -> streaked.a', 'dirty.material -> streaked.b', 'rainmask.mask -> streaked.where',
  ],
  out: 'streaked',
  show: [
    colorShow('face', 'Plaster color'),
    { node: 'fallen', param: 'value', label: 'Fallen off', min: 0, max: 1, hint: '0 = the whole wall is plastered, 1 = nearly all of it is gone.' },
    { node: 'cracked', param: 'amount', label: 'Cracks', min: 0, max: 1, hint: '0 = none.' },
    { node: 'raised', param: 'value', label: 'Raised edge', min: 0, max: 1, hint: 'How far the plaster lifts off beside a break. 0 = none.' },
    { node: 'damp', param: 'value', label: 'Damp', min: 0, max: 1, hint: 'Water rising from the ground: higher = a higher tide line. 0 = none.' },
    { ...colorShow('brick', 'Brick color'), advanced: true },
    { node: 'rain', param: 'value', label: 'Rain streaks', min: 0, max: 1, hint: 'Dirty runs under sills and other ledges. 0 = none.', advanced: true },
    { ...colorShow('edge', 'Edge color'), advanced: true },
    { node: 'depth', param: 'value', label: 'Plaster depth', min: 0.005, max: 0.05, hint: 'How far the brick sits behind the face, at the usual Size.', advanced: true },
    roughShow('face', 'Roughness', true),
    { node: 'gone', param: 'seed', label: 'Shape', min: 0, max: 99, advanced: true },
    { ...colorShow('mortar', 'Mortar color'), advanced: true },
  ],
  thumb: 1.5,
});

const CONCRETE = material({
  id: 'concrete', title: 'Concrete', keywords: ['cement', 'wall', 'floor', 'grey', 'industrial', 'urban'], description: 'Cast concrete: cloudy grey with air holes and stains.', size: 1.2,
  nodes: [
    ...mottle(rgb(0.82, 0.815, 0.8), rgb(0.91, 0.91, 0.905), 3, { detail: 7, distortion: 0.3 }),
    noise('holes', grey(0), grey(1), { kind: 'cells', scale: 24, detail: 2, seed: 31, size: '1024' }),
    levels('dents', { inBlack: 0.07, inWhite: 0.14, outBlack: 0.5 }),
    // only a few of the holes are left open
    noise('where', grey(0), grey(1), { scale: 9, detail: 2, contrast: 2, seed: 5 }),
    levels('few', { inBlack: 0.2, inWhite: 0.24 }),
    math('open', 'larger'),
    math('spots', 'multiply'),
    noise('sandh', grey(0.75), WHITE, { scale: 64, detail: 4, contrast: 1.5, seed: 4, size: '1024' }),
    math('height', 'multiply'),
    vary(0.15, 4),
    mat('m', { baseColor: lin(0.12, 0.117, 0.11), roughness: 0.82, specularLevel: 0.35, bumpHeight: 0.006 }),
  ],
  wires: [...MOTTLE, 'holes.image -> dents.image', 'where.image -> few.image', 'dents.image -> open.image', 'few.image -> open.b', 'color.image -> spots.image', 'open.image -> spots.b', 'spots.image -> m.colorMap', 'open.image -> height.image', 'sandh.image -> height.b', 'height.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'dents', param: 'inBlack', label: 'Hole size', min: 0, max: 0.13 }, bumpShow('m', 'Depth', 0.02, true)],
});

/** Asphalt's surface: loose stones of two sizes, each with its own grey, lying in dark binder. */
const ROAD = [
  // short fat strokes dropped anywhere: chips that lie loose, two sizes of them
  scratches('stones', { count: 1500, length: 0.018, width: 16, curve: 1, seed: 5 }),
  scratches('gravel', { count: 2000, length: 0.012, width: 8, curve: 1, seed: 27 }),
  math('laid', 'larger'),
  gradient('tones', [rgb(0.55, 0.55, 0.55), rgb(0.9, 0.89, 0.87), rgb(1, 0.99, 0.97)]),
  noise('mineral', rgb(0.5, 0.48, 0.47), WHITE, { scale: 40, detail: 2, contrast: 3, seed: 31, size: '1024' }),
  math('mixed', 'multiply'),
  noise('grit', rgb(0.62, 0.62, 0.62), WHITE, { kind: 'grain', size: '1024' }),
  math('speck', 'multiply'),
  noise('patch', rgb(0.82, 0.82, 0.82), WHITE, { scale: 3, contrast: 2, seed: 6 }),
  math('color', 'multiply'),
];
const ROAD_WIRES = ['stones.image -> laid.image', 'gravel.image -> laid.b', 'laid.image -> tones.image', 'tones.image -> mixed.image', 'mineral.image -> mixed.b', 'mixed.image -> speck.image', 'grit.image -> speck.b', 'speck.image -> color.image', 'patch.image -> color.b'];

const ASPHALT = material({
  id: 'asphalt', title: 'Asphalt', keywords: ['road', 'tarmac', 'street', 'ground', 'black', 'urban'], description: 'Dry road asphalt: loose stones of mixed sizes in dark binder.', size: 0.6,
  nodes: [...ROAD, vary(0.12, 6), mat('m', { baseColor: lin(0.13, 0.125, 0.118), roughness: 0.88, specularLevel: 0.3, bumpHeight: 0.0035 })],
  wires: [...ROAD_WIRES, 'color.image -> m.colorMap', 'laid.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Stone depth', 0.02), { node: 'stones', param: 'count', label: 'Stone count', min: 100, max: 2000, advanced: true }],
  thumb: 0.5,
});

const WET = material({
  id: 'wet-asphalt', title: 'Wet asphalt', keywords: ['road', 'rain', 'puddle', 'tarmac', 'street', 'night', 'water', 'reflective'], description: 'Asphalt after rain: stones darkening as they soak, water standing flat in the low spots.', size: 2,
  nodes: [
    ...ROAD,
    mat('road', { baseColor: lin(0.075, 0.072, 0.069), roughness: 0.75, specularLevel: 0.35, bumpHeight: 0.008 }, 'Damp road'),
    mat('soaked', { baseColor: lin(0.035, 0.034, 0.033), roughness: 0.34, specularLevel: 0.45, bumpHeight: 0.006 }, 'Soaked road'),
    mat('water', { baseColor: lin(0.022), roughness: 0.02, ior: 1.33 }, 'Puddle water'),
    noise('pools', grey(0), grey(1), { scale: 3, detail: 4, contrast: 1.5, seed: 12, size: '1024' }),
    math('more', 'add', { amount: 0 }),
    // under water the stones' own tones show much less
    levels('dim', { outBlack: 0.45, outWhite: 0.8 }),
    // water lies lower between the stones than on them, so it gets there first
    levels('stoneh', { outWhite: 0.13 }),
    math('depth', 'subtract'),
    levels('soak', { inBlack: 0.14, inWhite: 0.5 }),
    levels('shore', { inBlack: 0.34, inWhite: 0.52 }),
    mix('damp', { heightBlend: 0 }),
    mix('m', { heightBlend: 0 }),
  ],
  wires: [...ROAD_WIRES, 'color.image -> road.colorMap', 'color.image -> dim.image', 'dim.image -> soaked.colorMap', 'dim.image -> water.colorMap', 'laid.image -> road.heightMap', 'laid.image -> soaked.heightMap', 'pools.image -> more.image', 'laid.image -> stoneh.image', 'more.image -> depth.image', 'stoneh.image -> depth.b', 'depth.image -> soak.image', 'depth.image -> shore.image', 'road.material -> damp.a', 'soaked.material -> damp.b', 'soak.image -> damp.mask', 'damp.material -> m.a', 'water.material -> m.b', 'shore.image -> m.mask'],
  show: [amountShow('more', 'Puddles'), colorShow('road', 'Road color'), colorShow('soaked', 'Wet color'), roughShow('road', 'Road roughness', true), roughShow('water', 'Puddle roughness', true), { node: 'pools', param: 'seed', label: 'Puddle shape', min: 0, max: 99, advanced: true }],
  thumb: 1.2,
});

const COBBLES = material({
  id: 'cobbles', title: 'Cobbles', keywords: ['cobblestone', 'street', 'paving', 'stones', 'path', 'ground', 'medieval'], description: 'A cobbled street: rounded stones of mixed greys with dirt between them.', size: 0.9,
  nodes: [
    tiles('set', { layout: 'cobbles', columns: 6, rows: 6, gap: 0.1, bevel: 0.6, rounded: 0.5, chips: 0.2, uneven: 0.6 }),
    gradient('each', [rgb(0.5, 0.5, 0.52), rgb(0.95, 0.9, 0.84), rgb(0.72, 0.72, 0.74), rgb(1, 0.98, 0.94)]),
    noise('grain', rgb(0.6, 0.6, 0.6), WHITE, { scale: 20, detail: 7, contrast: 2.2, size: '1024' }),
    math('color', 'multiply'),
    noise('soil', rgb(0.45, 0.4, 0.35), WHITE, { scale: 40, contrast: 2, seed: 7 }),
    mat('dirt', { baseColor: lin(0.13, 0.095, 0.06), roughness: 0.95, specularLevel: 0.2, bumpHeight: 0.014, heightMode: 'both', heightLevel: -0.012 }, 'Dirt'),
    vary(0.18, 7),
    mat('stone', { baseColor: lin(0.25, 0.235, 0.215), roughness: 0.62, specularLevel: 0.4, bumpHeight: 0.045, heightMode: 'both', heightLevel: -0.006 }, 'Stones'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['set.random -> each.image', 'each.image -> color.image', 'grain.image -> color.b', 'color.image -> stone.colorMap', 'set.image -> stone.heightMap', 'rmap.image -> stone.roughnessMap', 'soil.image -> dirt.colorMap', 'set.image -> dirt.heightMap', 'dirt.material -> m.a', 'stone.material -> m.b', 'set.mask -> m.mask'],
  show: [colorShow('stone', 'Stone color'), colorShow('dirt', 'Dirt color'), roughShow('stone'), { node: 'set', param: 'gap', label: 'Gap', min: 0.02, max: 0.35 }, bumpShow('stone', 'Depth', 0.1, true)],
});

const SETTS = material({
  id: 'stone-setts', title: 'Stone setts', keywords: ['cobblestone', 'cobbles', 'paving', 'pavement', 'street', 'road', 'sidewalk', 'square', 'granite', 'blocks', 'city', 'ground'], description: 'City paving: flat cut stones in tight staggered rows, with worn edges and sand in the joints.', size: 1, fit: [7, 9],
  nodes: [
    tiles('set', { layout: 'brick', columns: 7, rows: 9, gap: 0.05, bevel: 0.16, rounded: 0.3, chips: 0.28, uneven: 0.3, seed: 3, size: '2048' }),
    gradient('each', [rgb(0.62, 0.62, 0.64), rgb(0.96, 0.93, 0.88), rgb(0.78, 0.78, 0.8), rgb(1, 0.98, 0.95), rgb(0.7, 0.68, 0.67)]),
    noise('grain', rgb(0.66, 0.66, 0.66), WHITE, { scale: 34, detail: 6, contrast: 2.2, size: '1024' }),
    math('color', 'multiply'),
    noise('soil', rgb(0.5, 0.46, 0.4), WHITE, { scale: 50, contrast: 2, seed: 7 }),
    mat('dirt', { baseColor: lin(0.075, 0.065, 0.052), roughness: 0.92, specularLevel: 0.25, bumpHeight: 0.009, heightMode: 'both', heightLevel: -0.006 }, 'Joints'),
    vary(0.16, 7),
    mat('stone', { baseColor: lin(0.2, 0.2, 0.205), roughness: 0.55, specularLevel: 0.45, bumpHeight: 0.009, heightMode: 'both', heightLevel: -0.002 }, 'Stones'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['set.random -> each.image', 'each.image -> color.image', 'grain.image -> color.b', 'color.image -> stone.colorMap', 'set.image -> stone.heightMap', 'rmap.image -> stone.roughnessMap', 'soil.image -> dirt.colorMap', 'set.image -> dirt.heightMap', 'dirt.material -> m.a', 'stone.material -> m.b', 'set.mask -> m.mask'],
  show: [colorShow('stone', 'Stone color'), colorShow('dirt', 'Joint color'), roughShow('stone'), { node: 'set', param: 'gap', label: 'Joint width', min: 0.02, max: 0.25 }, bumpShow('stone', 'Depth', 0.03, true)],
});

const MARBLE = material({
  id: 'marble', title: 'Marble', keywords: ['stone', 'veins', 'carrara', 'white', 'polished', 'floor', 'statue'], description: 'Polished white marble with soft grey veins and a slight glow inside.', size: 1,
  nodes: [
    wave('veins', { kind: 'marble', count: 3, distortion: 0.8, sharpness: 0.35, detail: 6, colorA: WHITE, colorB: rgb(0.16, 0.18, 0.21), seed: 5 }),
    noise('cloud', rgb(0.84, 0.85, 0.86), WHITE, { scale: 4, detail: 7, contrast: 1.8 }),
    math('color', 'multiply'),
    vary(0.2, 4),
    mat('m', { baseColor: lin(0.66, 0.64, 0.6), roughness: 0.1, subsurface: 0.35, subsurfaceRadius: rgb(1, 0.8, 0.65), subsurfaceScale: 0.03 }),
  ],
  wires: ['veins.image -> color.image', 'cloud.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), colorShow('veins', 'Vein color', 'colorB'), roughShow('m'), { node: 'veins', param: 'count', label: 'Vein count', min: 1, max: 12 }, { node: 'veins', param: 'seed', label: 'Vein shape', min: 0, max: 99, advanced: true }],
});

const ROCK = material({
  id: 'rock', title: 'Rock', keywords: ['stone', 'cliff', 'boulder', 'mountain', 'granite', 'ground', 'nature'], description: 'Rough rock: sharp ridges, cracks and mineral speckle.', size: 1,
  nodes: [
    noise('ridges', grey(0), grey(1), { kind: 'ridged', scale: 2, detail: 6, roughness: 0.45, distortion: 0.3, contrast: 1.2, size: '1024' }),
    noise('cracks', grey(0.2), WHITE, { kind: 'cracks', scale: 3, detail: 6, seed: 9, size: '1024' }),
    levels('split', { inWhite: 0.12 }),
    math('height', 'multiply'),
    gradient('strata', [rgb(0.62, 0.59, 0.56), rgb(0.82, 0.76, 0.7), rgb(0.86, 0.86, 0.85), rgb(1, 0.97, 0.92)]),
    noise('speck', rgb(0.72, 0.72, 0.72), WHITE, { scale: 40, detail: 4, contrast: 2, seed: 3, size: '1024' }),
    math('color', 'multiply'),
    levels('tint', { outBlack: 0.35 }),
    math('shaded', 'multiply'),
    vary(0.12, 5),
    mat('m', { baseColor: lin(0.18, 0.155, 0.13), roughness: 0.82, specularLevel: 0.35, bumpHeight: 0.05, heightMode: 'both', edgeRound: 0.03 }),
  ],
  wires: ['ridges.image -> height.image', 'cracks.image -> split.image', 'split.image -> height.b', 'height.image -> m.heightMap', 'ridges.image -> strata.image', 'strata.image -> color.image', 'speck.image -> color.b', 'split.image -> tint.image', 'color.image -> shaded.image', 'tint.image -> shaded.b', 'shaded.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), bumpShow('m', 'Depth', 0.2), roughShow('m'), { node: 'ridges', param: 'seed', label: 'Shape', min: 0, max: 99, advanced: true }],
});

const SAND = material({
  id: 'sand', title: 'Sand', keywords: ['beach', 'desert', 'dune', 'ripples', 'ground', 'nature'], description: 'Dry sand with wind ripples and bright grains.', size: 0.8,
  nodes: [
    wave('ripple', { kind: 'bands', count: 8, distortion: 0.55, detail: 3, sharpness: 0, colorA: grey(0.3), colorB: WHITE, seed: 4 }),
    noise('grains', grey(0.65), WHITE, { kind: 'grain', size: '1024' }),
    math('height', 'multiply'),
    noise('patch', rgb(0.82, 0.78, 0.72), WHITE, { scale: 3, contrast: 2, seed: 15 }),
    noise('speck', rgb(0.55, 0.5, 0.45), WHITE, { kind: 'grain', size: '1024', seed: 6 }),
    math('color', 'multiply'),
    mat('m', { baseColor: lin(0.6, 0.43, 0.23), roughness: 0.92, specularLevel: 0.3, bumpHeight: 0.014 }),
  ],
  wires: ['ripple.image -> height.image', 'grains.image -> height.b', 'height.image -> m.heightMap', 'patch.image -> color.image', 'speck.image -> color.b', 'color.image -> m.colorMap'],
  show: [colorShow('m'), bumpShow('m', 'Ripple depth', 0.05), { node: 'ripple', param: 'count', label: 'Ripple count', min: 1, max: 32 }, roughShow('m', 'Roughness', true)],
  thumb: 0.6,
});

const GRASS = material({
  id: 'grass', title: 'Grass', keywords: ['lawn', 'turf', 'meadow', 'green', 'ground', 'field', 'nature'], description: 'A lawn seen from standing height: short blades in clumps of green and straw.', size: 0.5,
  nodes: [
    scratches('bladesa', { count: 2000, length: 0.09, width: 5, curve: 0.7, seed: 3 }),
    scratches('bladesb', { count: 2000, length: 0.06, width: 4, curve: 0.9, seed: 11 }),
    math('height', 'larger'),
    gradient('greens', [rgb(0.3, 0.36, 0.3), rgb(0.66, 0.74, 0.62), rgb(0.95, 1, 0.9), rgb(1, 1, 1)]),
    noise('clumps', rgb(0.45, 0.5, 0.48), WHITE, { scale: 5, detail: 6, contrast: 3, seed: 19 }),
    math('color', 'multiply'),
    mat('m', { baseColor: lin(0.05, 0.11, 0.02), roughness: 0.75, specularLevel: 0.2, sheen: 0.05, sheenTint: rgb(0.6, 0.75, 0.4), bumpHeight: 0.022, heightMode: 'both' }, 'Green blades'),
    // some blades have dried to straw
    scratches('bladesc', { count: 800, length: 0.08, width: 5, curve: 0.8, seed: 3 }),
    mat('dry', { baseColor: lin(0.2, 0.15, 0.05), roughness: 0.8, specularLevel: 0.2, bumpHeight: 0.022, heightMode: 'both' }, 'Dry blades'),
    mix('lawn', { heightBlend: 0 }),
  ],
  wires: ['bladesa.image -> height.image', 'bladesb.image -> height.b', 'height.image -> m.heightMap', 'height.image -> greens.image', 'greens.image -> color.image', 'clumps.image -> color.b', 'color.image -> m.colorMap', 'height.image -> dry.heightMap', 'm.material -> lawn.a', 'dry.material -> lawn.b', 'bladesc.image -> lawn.mask'],
  show: [colorShow('m'), colorShow('dry', 'Dry color'), bumpShow('m', 'Blade depth', 0.05), roughShow('m'), { node: 'clumps', param: 'scale', label: 'Clump count', min: 1, max: 24, advanced: true }],
  out: 'lawn',
  thumb: 0.32,
});

const ROOF = material({
  id: 'roof-tiles', title: 'Roof tiles', keywords: ['roof', 'shingles', 'terracotta', 'clay', 'house', 'building'], description: 'Terracotta roof tiles in overlapping rows, each a little different.', size: 1.2,
  nodes: [
    tiles('set', { layout: 'roof', columns: 6, rows: 6, gap: 0.05, bevel: 0.14, rounded: 0.6, chips: 0.15, uneven: 0.35 }),
    gradient('each', [rgb(0.55, 0.45, 0.45), rgb(1, 0.88, 0.8), rgb(0.78, 0.68, 0.62), rgb(1, 1, 0.96)]),
    noise('lichen', rgb(0.58, 0.62, 0.55), WHITE, { scale: 8, detail: 7, roughness: 0.65, contrast: 2.4, seed: 23, size: '1024' }),
    math('tone', 'multiply'),
    levels('shade', { inWhite: 0.6, outBlack: 0.3 }),
    math('color', 'multiply'),
    vary(0.14, 9),
    mat('m', { baseColor: lin(0.4, 0.13, 0.055), roughness: 0.68, specularLevel: 0.35, bumpHeight: 0.06, heightMode: 'both', heightLevel: -0.015 }),
  ],
  wires: ['set.random -> each.image', 'each.image -> tone.image', 'lichen.image -> tone.b', 'set.image -> shade.image', 'tone.image -> color.image', 'shade.image -> color.b', 'color.image -> m.colorMap', 'set.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'set', param: 'rows', label: 'Rows', min: 2, max: 16 }, { node: 'set', param: 'columns', label: 'Columns', min: 2, max: 16 }, bumpShow('m', 'Depth', 0.15, true)],
});

// ---------------------------------------------------------------- metal

interface Metal { id: string; title: string; words: string[]; desc: string; color: [number, number, number]; rough: number; marks: number }
const polished = (m: Metal) =>
  material({
    id: m.id, title: m.title, keywords: ['metal', 'shiny', 'polished', ...m.words], description: m.desc, size: 0.5,
    nodes: [
      noise('smudge', grey(0.42), grey(0.58), { scale: 4, detail: 6, distortion: 0.6, contrast: 1.5, seed: 2 }),
      scratches('marks', { count: 180, length: 0.1, width: 0.8 }),
      math('rmap', 'add', { amount: m.marks }),
      noise('tarnish', rgb(0.96, 0.95, 0.95), WHITE, { scale: 5, detail: 7, contrast: 1.8, seed: 9 }),
      mat('m', { baseColor: lin(...m.color), metallic: 1, roughness: m.rough }),
    ],
    wires: ['smudge.image -> rmap.image', 'marks.image -> rmap.b', 'rmap.image -> m.roughnessMap', 'tarnish.image -> m.colorMap'],
    show: [colorShow('m'), roughShow('m'), { node: 'marks', param: 'count', label: 'Scratches', min: 1, max: 1000 }, { node: 'marks', param: 'length', label: 'Scratch length', advanced: true }],
    thumb: 0.5,
  });
const METALS = [
  polished({ id: 'polished-steel', title: 'Polished steel', words: ['steel', 'chrome', 'stainless', 'mirror', 'silver'], desc: 'Polished steel: a near mirror with faint smudges and hairline scratches.', color: [0.56, 0.57, 0.58], rough: 0.14, marks: 0.6 }),
  polished({ id: 'brass', title: 'Brass', words: ['yellow', 'gold', 'vintage', 'hardware'], desc: 'Brass: warm yellow metal, a little tarnished.', color: [0.9, 0.66, 0.32], rough: 0.3, marks: 0.45 }),
  polished({ id: 'copper', title: 'Copper', words: ['orange', 'pipe', 'pan', 'bronze'], desc: 'Copper: pink orange metal with smudges and fine scratches.', color: [0.93, 0.5, 0.35], rough: 0.22, marks: 0.45 }),
  polished({ id: 'gold', title: 'Gold', words: ['yellow', 'jewelry', 'luxury'], desc: 'Gold: rich yellow metal with a soft polish.', color: [1, 0.6, 0.2], rough: 0.24, marks: 0.3 }),
];

const BRUSHED = material({
  id: 'brushed-steel', title: 'Brushed steel', keywords: ['steel', 'metal', 'stainless', 'brushed', 'anisotropic', 'appliance', 'aluminium', 'silver'], description: 'Brushed stainless steel: fine lines that stretch the highlights.', size: 0.4,
  nodes: [
    noise('lines', grey(0.25), grey(0.75), { scale: 1, stretchX: 2, detail: 1, contrast: 1, size: '1024' }),
    noise('hair', grey(0.35), grey(0.65), { scale: 3, stretchX: 64, detail: 4, roughness: 0.8, contrast: 2, seed: 4, size: '2048' }),
    math('rmap', 'average'),
    noise('tone', rgb(0.9, 0.9, 0.9), WHITE, { scale: 6, stretchX: 40, detail: 5, contrast: 2.5, seed: 4 }),
    mat('m', { baseColor: lin(0.56, 0.57, 0.58), metallic: 1, roughness: 0.34, anisotropy: 0.75, bumpHeight: 0.0002 }),
  ],
  wires: ['lines.image -> rmap.image', 'hair.image -> rmap.b', 'rmap.image -> m.roughnessMap', 'tone.image -> m.colorMap', 'hair.image -> m.heightMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'anisotropy', label: 'Brushed look' }, { node: 'm', param: 'anisotropyAngle', label: 'Brush angle' }, bumpShow('m', 'Line depth', 0.001, true)],
  thumb: 0.4,
});

const RUST = material({
  id: 'rusted-metal', title: 'Rusted metal', keywords: ['rust', 'corroded', 'iron', 'steel', 'old', 'weathered', 'metal', 'junk'], description: 'Steel eaten by rust: orange crusted patches over scratched dark metal.', size: 0.6,
  nodes: [
    noise('smudge', grey(0.25), grey(0.75), { scale: 5, detail: 6, contrast: 2 }),
    noise('dull', rgb(0.6, 0.55, 0.5), WHITE, { scale: 4, detail: 7, contrast: 2, seed: 9 }),
    mat('steel', { baseColor: lin(0.22, 0.2, 0.185), metallic: 1, roughness: 0.42 }, 'Steel'),
    gradient('oxide', [rgb(0.3, 0.27, 0.26), rgb(0.55, 0.45, 0.38), rgb(0.95, 0.74, 0.55), rgb(0.55, 0.47, 0.42), rgb(0.95, 0.82, 0.6)]),
    noise('crust', grey(0), grey(1), { scale: 9, detail: 8, roughness: 0.68, contrast: 2.2, seed: 5, size: '1024' }),
    noise('pits', grey(0.5), WHITE, { kind: 'grain', size: '1024' }),
    math('crusth', 'multiply'),
    noise('blooms', rgb(0.52, 0.5, 0.5), rgb(1, 0.96, 0.9), { scale: 4, detail: 7, roughness: 0.62, contrast: 3, seed: 33, size: '1024' }),
    math('stain', 'multiply'),
    mat('rust', { baseColor: lin(0.16, 0.072, 0.036), roughness: 0.85, specularLevel: 0.3, bumpHeight: 0.008 }, 'Rust'),
    noise('where', grey(0), grey(1), { scale: 3, detail: 8, roughness: 0.68, contrast: 1.5, seed: 27, size: '1024' }),
    math('more', 'add', { amount: 0 }),
    levels('edge', { inBlack: 0.44, inWhite: 0.6 }),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['smudge.image -> steel.roughnessMap', 'dull.image -> steel.colorMap', 'crust.image -> oxide.image', 'oxide.image -> stain.image', 'blooms.image -> stain.b', 'stain.image -> rust.colorMap', 'crust.image -> crusth.image', 'pits.image -> crusth.b', 'crusth.image -> rust.heightMap', 'where.image -> more.image', 'more.image -> edge.image', 'edge.image -> m.mask', 'steel.material -> m.a', 'rust.material -> m.b'],
  show: [amountShow('more', 'Wear'), colorShow('steel', 'Metal color'), colorShow('rust', 'Rust color'), roughShow('steel', 'Metal roughness', true), { node: 'where', param: 'seed', label: 'Patch shape', min: 0, max: 99, advanced: true }],
});

const CARPAINT = material({
  id: 'car-paint', title: 'Car paint', keywords: ['automotive', 'metallic', 'flakes', 'glossy', 'lacquer', 'vehicle', 'clear coat'], description: 'Metallic car paint: sparkling flakes under a mirror clear coat.', size: 0.18,
  nodes: [
    noise('sparkle', grey(0), WHITE, { scale: 200, detail: 1, contrast: 2.2 }),
    // most flakes lie dim, a few face the light
    levels('flakes', { inBlack: 0.5, inWhite: 0.9, outBlack: 0.58 }),
    vary(0.22, 128, { seed: 44, contrast: 3 }),
    mat('m', { baseColor: lin(0.36, 0.008, 0.018), metallic: 0.85, roughness: 0.3, coat: 1, coatRoughness: 0.02 }),
  ],
  wires: ['sparkle.image -> flakes.image', 'flakes.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m', 'Flake softness'), { node: 'flakes', param: 'outBlack', label: 'Base between', min: 0, max: 1 }, { node: 'm', param: 'coatRoughness', label: 'Coat roughness' }],
  thumb: 0.16,
});

// ---------------------------------------------------------------- clear

interface Glass { id: string; title: string; words: string[]; desc: string; color: RGBA; rough: number; ior: number; tint?: [number, number, number]; depth?: number; ripple: number }
const clear = (g: Glass) =>
  material({
    id: g.id, title: g.title, keywords: ['clear', 'transparent', 'refraction', 'see through', ...g.words], description: g.desc, size: 0.8, backdrop: true,
    nodes: [
      noise('smudge', grey(0.42), grey(0.58), { scale: 3, detail: 6, distortion: 0.7, contrast: 2, seed: 4 }),
      noise('waves', grey(0), grey(1), { scale: 3, detail: 2, distortion: 0.3, seed: 16 }),
      mat('m', { baseColor: g.color, roughness: g.rough, transmission: 1, ior: g.ior, bumpHeight: g.ripple, ...(g.tint ? { absorbColor: rgb(...g.tint), absorbDepth: g.depth } : {}) }),
    ],
    wires: ['smudge.image -> m.roughnessMap', 'waves.image -> m.heightMap'],
    show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'ior', label: 'IOR', min: 1, max: 2.5 }, bumpShow('m', 'Ripple', 0.05), { node: 'm', param: 'absorbDepth', label: 'Color depth', min: 0.01, max: 4, advanced: true }, { node: 'm', param: 'absorbColor', label: 'Depth color', advanced: true }],
    thumb: 1,
  });
const CLEAR = [
  clear({ id: 'clear-glass', title: 'Clear glass', words: ['glass', 'window', 'crystal'], desc: 'Clear window glass with faint smears.', color: rgb(0.97, 0.99, 0.99), rough: 0.02, ior: 1.52, tint: [0.86, 0.97, 0.93], depth: 1.2, ripple: 0.001 }),
  clear({ id: 'frosted-glass', title: 'Frosted glass', words: ['glass', 'matte', 'etched', 'sandblasted', 'bathroom'], desc: 'Sandblasted glass: light comes through, shapes blur.', color: rgb(0.93, 0.97, 0.98), rough: 0.38, ior: 1.52, tint: [0.9, 0.96, 0.95], depth: 1, ripple: 0.0015 }),
  clear({ id: 'tinted-glass', title: 'Tinted glass', words: ['glass', 'colored', 'bottle', 'green', 'stained'], desc: 'Colored glass that deepens where it is thick.', color: rgb(0.9, 1, 0.95), rough: 0.03, ior: 1.52, tint: [0.3, 0.72, 0.48], depth: 1, ripple: 0.002 }),
  clear({ id: 'water', title: 'Water', words: ['liquid', 'ripples', 'pool', 'sea', 'drink'], desc: 'Water with small ripples: clear where thin, faintly blue green where deep.', color: rgb(0.99, 1, 1), rough: 0.01, ior: 1.33, tint: [0.68, 0.92, 0.93], depth: 1.4, ripple: 0.022 }),
];

// ---------------------------------------------------------------- other

const GRIP = material({
  id: 'grip-tape', title: 'Grip tape', keywords: ['sandpaper', 'griptape', 'skateboard', 'deck', 'fingerboard', 'grit', 'black', 'abrasive'], description: 'Black grip tape: sharp grit, fully matte, with a few tiny glints.', size: 0.125,
  nodes: [
    noise('grain', grey(0), grey(1), { kind: 'grain', size: '1024' }),
    noise('clump', grey(0.4), WHITE, { scale: 64, detail: 3, contrast: 2, seed: 7, size: '1024' }),
    math('height', 'multiply'),
    levels('shade', { inBlack: 0.05, inWhite: 0.75, outBlack: 0.25 }),
    mat('grit', { baseColor: lin(0.012), roughness: 1, specularLevel: 0.04, bumpHeight: 0.0006 }, 'Black grit'),
    noise('dots', grey(0), grey(1), { kind: 'grain', size: '1024', seed: 91 }),
    levels('few', { inBlack: 0.985, inWhite: 0.99 }),
    mat('glint', { baseColor: lin(0.25), roughness: 0.3, specularLevel: 0.5, bumpHeight: 0.0006 }, 'Glints'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['grain.image -> height.image', 'clump.image -> height.b', 'height.image -> grit.heightMap', 'height.image -> shade.image', 'shade.image -> grit.colorMap', 'height.image -> glint.heightMap', 'dots.image -> few.image', 'few.image -> m.mask', 'grit.material -> m.a', 'glint.material -> m.b'],
  show: [colorShow('grit'), bumpShow('grit', 'Grain height', 0.002), { node: 'few', param: 'inBlack', label: 'Fewer glints', min: 0.9, max: 0.989 }, colorShow('glint', 'Glint color')],
  thumb: 0.14,
});

const RUBBER = material({
  id: 'rubber', title: 'Rubber', keywords: ['tyre', 'tire', 'black', 'matte', 'soft', 'wheel'], description: 'Black rubber with a fine molded grain and dusty patches.', size: 0.3,
  nodes: [
    ...mottle(rgb(0.7, 0.7, 0.7), rgb(0.8, 0.8, 0.8), 3),
    noise('pimples', grey(0.2), grey(0.8), { scale: 64, detail: 3, contrast: 1.8, seed: 5, size: '1024' }),
    vary(0.14, 4),
    mat('m', { baseColor: lin(0.012), roughness: 0.68, specularLevel: 0.22, bumpHeight: 0.0008 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'pimples.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Grain depth', 0.003)],
  thumb: 0.3,
});

interface Plastic { id: string; title: string; words: string[]; desc: string; color: [number, number, number]; rough: number; bump: number; vary: number }
const plastic = (p: Plastic) =>
  material({
    id: p.id, title: p.title, keywords: ['plastic', 'toy', 'polymer', ...p.words], description: p.desc, size: 0.5,
    nodes: [
      noise('flow', rgb(0.93, 0.93, 0.93), WHITE, { scale: 3, detail: 5, distortion: 0.5, contrast: 2 }),
      vary(p.vary, 5),
      scratches('marks', { count: 90, length: 0.1, width: 1.2 }),
      math('rough', 'add', { amount: 0.4 }),
      noise('grain', grey(0), grey(1), { scale: 96, detail: 2, contrast: 1.5, seed: 8, size: '1024' }),
      mat('m', { baseColor: lin(...p.color), roughness: p.rough, ior: 1.46, bumpHeight: p.bump }),
    ],
    wires: ['flow.image -> m.colorMap', 'rmap.image -> rough.image', 'marks.image -> rough.b', 'rough.image -> m.roughnessMap', 'grain.image -> m.heightMap'],
    show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Mold grain', 0.002), { node: 'marks', param: 'count', label: 'Scratches', min: 1, max: 600 }],
    thumb: 0.5,
  });
const PLASTICS = [
  plastic({ id: 'glossy-plastic', title: 'Glossy plastic', words: ['shiny', 'abs', 'red'], desc: 'Shiny molded plastic with faint scuffs.', color: [0.6, 0.02, 0.015], rough: 0.09, bump: 0.00005, vary: 0.15 }),
  plastic({ id: 'matte-plastic', title: 'Matte plastic', words: ['satin', 'textured', 'blue'], desc: 'Matte plastic with a fine textured mold grain.', color: [0.02, 0.16, 0.45], rough: 0.5, bump: 0.0006, vary: 0.08 }),
];

const CERAMIC = material({
  id: 'ceramic', title: 'Ceramic', keywords: ['porcelain', 'glaze', 'pottery', 'mug', 'cup', 'plate', 'white'], description: 'Glazed ceramic: a wavy blue glaze over speckled clay.', size: 0.4,
  nodes: [
    noise('dots', grey(0), grey(1), { kind: 'cells', scale: 30, detail: 2, seed: 4, size: '1024' }),
    levels('speck', { inBlack: 0.05, inWhite: 0.09, outBlack: 0.35 }),
    noise('pool', rgb(0.88, 0.9, 0.92), WHITE, { scale: 3, detail: 5, contrast: 1.6, seed: 9 }),
    math('color', 'multiply'),
    noise('ripple', grey(0), grey(1), { scale: 5, detail: 2, seed: 33 }),
    vary(0.06, 4),
    mat('m', { baseColor: lin(0.025, 0.12, 0.26), roughness: 0.05, ior: 1.5, bumpHeight: 0.002 }),
  ],
  wires: ['dots.image -> speck.image', 'speck.image -> color.image', 'pool.image -> color.b', 'color.image -> m.colorMap', 'ripple.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'speck', param: 'inBlack', label: 'Speck size', min: 0, max: 0.085 }, bumpShow('m', 'Glaze waves', 0.008, true)],
  thumb: 0.35,
});

const SKIN = material({
  id: 'skin', title: 'Skin', keywords: ['human', 'face', 'flesh', 'pores', 'character', 'body'], description: 'Skin: pores, creases, blotches and light soaking in.', size: 0.12,
  nodes: [
    noise('blotch', rgb(0.95, 0.89, 0.88), WHITE, { scale: 4, detail: 6, contrast: 1.6 }),
    noise('mottle', rgb(0.95, 0.93, 0.92), WHITE, { scale: 14, detail: 4, contrast: 1.6, seed: 8, size: '1024' }),
    math('color', 'multiply'),
    noise('pores', grey(0.1), WHITE, { kind: 'cells', scale: 44, detail: 2, contrast: 2.5, brightness: 0.25, size: '1024' }),
    noise('lines', WHITE, grey(0.5), { kind: 'cracks', scale: 14, detail: 3, contrast: 1, seed: 6, size: '1024' }),
    math('height', 'average'),
    vary(0.14, 7),
    mat('m', { baseColor: lin(0.36, 0.165, 0.1), roughness: 0.46, ior: 1.4, subsurface: 0.85, subsurfaceRadius: rgb(1, 0.4, 0.2), subsurfaceScale: 0.012, bumpHeight: 0.0004 }),
  ],
  wires: ['blotch.image -> color.image', 'mottle.image -> color.b', 'color.image -> m.colorMap', 'pores.image -> height.image', 'lines.image -> height.b', 'height.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m', 'Skin tone'), roughShow('m'), bumpShow('m', 'Pore depth', 0.002), { node: 'm', param: 'subsurface', label: 'Soft light' }],
  thumb: 0.12,
});

const WAX = material({
  id: 'wax', title: 'Wax', keywords: ['candle', 'soap', 'paraffin', 'soft', 'translucent'], description: 'Candle wax: creamy, translucent and faintly lumpy.', size: 0.4,
  nodes: [
    ...mottle(rgb(0.9, 0.85, 0.74), rgb(0.95, 0.93, 0.88), 3, { distortion: 0.6 }),
    noise('lumps', grey(0), grey(1), { scale: 5, detail: 4, distortion: 0.5, seed: 12 }),
    vary(0.16, 5),
    mat('m', { baseColor: lin(0.75, 0.38, 0.07), roughness: 0.3, ior: 1.44, subsurface: 0.9, subsurfaceRadius: rgb(1, 0.75, 0.45), subsurfaceScale: 0.12, bumpHeight: 0.006 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'lumps.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'subsurface', label: 'Translucency' }, bumpShow('m', 'Lumps', 0.02)],
  thumb: 0.4,
});

const PAPER = material({
  id: 'paper', title: 'Paper', keywords: ['cardboard', 'sheet', 'page', 'card', 'white', 'fibre'], description: 'Smooth uncoated paper with faint fibres.', size: 0.12,
  nodes: [
    scratches('hairs', { count: 900, length: 0.07, width: 2.4, curve: 0.8, seed: 5 }),
    levels('fibres', { outBlack: 1, outWhite: 0.45 }),
    noise('cloud', rgb(0.93, 0.92, 0.9), WHITE, { scale: 5, detail: 7, contrast: 2.2, seed: 4 }),
    math('color', 'multiply'),
    noise('tooth', grey(0.3), grey(0.7), { scale: 128, detail: 2, contrast: 1.5, seed: 5, size: '1024' }),
    mat('m', { baseColor: lin(0.6, 0.57, 0.49), roughness: 0.62, specularLevel: 0.3, bumpHeight: 0.00008 }),
  ],
  wires: ['hairs.image -> fibres.image', 'fibres.image -> color.image', 'cloud.image -> color.b', 'color.image -> m.colorMap', 'tooth.image -> m.heightMap'],
  show: [colorShow('m'), bumpShow('m', 'Tooth', 0.002), roughShow('m')],
  thumb: 0.09,
});

export const MATERIAL_PRESETS = [
  ...WOODS, PLANKS, TABLETOP, PLY, PAINTED,
  LEATHER, SUEDE, ...CLOTHS, VELVET,
  BRICK, MOSSY, MOSSY_WALL, PLASTER, OLD_PLASTER, CONCRETE, ASPHALT, WET, COBBLES, SETTS, MARBLE, ROCK, SAND, GRASS, ROOF,
  BRUSHED, ...METALS, RUST, CARPAINT,
  ...CLEAR,
  GRIP, RUBBER, ...PLASTICS, CERAMIC, SKIN, WAX, PAPER,
];
