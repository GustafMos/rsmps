/**
 * The material presets. Albedo and reflectance are measured values written as linear numbers; each surface varies in color and
 * roughness at two sizes or more. Ids never change.
 */
import { amountShow, bumpShow, colorShow, gradient, grey, levels, lin, mat, material, math, mix, noise, rgb, roughShow, scratches, tiles, wave, weave, type RGBA } from './parts';

const WHITE: RGBA = [1, 1, 1, 1];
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

interface Wood { id: string; title: string; words: string[]; desc: string; color: [number, number, number]; line: RGBA; count: number; pores: number; distortion: number; sharpness: number; rough: number; coat: number; bump: number }
const wood = (w: Wood) =>
  material({
    id: w.id, title: w.title, keywords: ['wood', 'timber', 'board', 'grain', 'furniture', ...w.words], description: w.desc, size: 0.6,
    nodes: [
      wave('figure', { kind: 'wood', count: w.count, pores: w.pores, distortion: w.distortion, sharpness: w.sharpness, detail: 5, colorA: WHITE, colorB: w.line }),
      noise('boards', rgb(0.82, 0.78, 0.74), WHITE, { scale: 2, stretchX: 6, contrast: 2, seed: 4 }),
      math('color', 'multiply'),
      vary(0.14, 3, { stretchX: 8 }),
      wave('height', { kind: 'wood', count: w.count, pores: w.pores, distortion: w.distortion, sharpness: w.sharpness, detail: 5, colorA: WHITE, colorB: grey(0.2) }),
      mat('m', { baseColor: lin(...w.color), roughness: w.rough, coat: w.coat, coatRoughness: 0.18, bumpHeight: w.bump }),
    ],
    wires: ['figure.image -> color.image', 'boards.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'height.image -> m.heightMap'],
    show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'coat', label: 'Varnish' }, { node: 'figure', param: 'count', label: 'Grain count', advanced: true }, bumpShow('m', 'Grain depth', 0.01, true)],
    thumb: 0.45,
  });

const WOODS = [
  wood({ id: 'oak', title: 'Oak', words: ['floor', 'brown'], desc: 'Oak: warm tan boards with open pores and bold rings.', color: [0.36, 0.2, 0.085], line: rgb(0.56, 0.45, 0.33), count: 14, pores: 0.85, distortion: 0.5, sharpness: 0.55, rough: 0.45, coat: 0.15, bump: 0.0015 }),
  wood({ id: 'walnut', title: 'Walnut', words: ['dark', 'brown'], desc: 'Walnut: dark chocolate wood with a flowing figure and satin varnish.', color: [0.11, 0.052, 0.027], line: rgb(0.45, 0.38, 0.34), count: 9, pores: 0.45, distortion: 0.85, sharpness: 0.35, rough: 0.35, coat: 0.5, bump: 0.0008 }),
  wood({ id: 'maple', title: 'Maple', words: ['light', 'pale', 'birch'], desc: 'Maple: pale, fine and tight grained wood with a light varnish.', color: [0.62, 0.43, 0.23], line: rgb(0.8, 0.7, 0.56), count: 22, pores: 0.12, distortion: 0.35, sharpness: 0.3, rough: 0.38, coat: 0.3, bump: 0.0004 }),
];

const PLY = material({
  id: 'ply-edge', title: 'Ply edge', keywords: ['plywood', 'layers', 'laminate', 'edge', 'wood', 'veneer', 'birch', 'deck', 'skateboard'], description: 'The cut edge of plywood: thin layers with dark glue lines.', size: 0.06,
  nodes: [
    wave('layers', { kind: 'bands', count: 7, distortion: 0.02, detail: 3, sharpness: 0.92, colorA: WHITE, colorB: rgb(0.62, 0.48, 0.34), size: '512' }),
    wave('glue', { kind: 'bands', count: 14, distortion: 0.02, detail: 3, sharpness: 1, colorA: WHITE, colorB: rgb(0.55, 0.45, 0.36), size: '512' }),
    math('both', 'multiply'),
    noise('fibre', rgb(0.72, 0.68, 0.62), WHITE, { scale: 3, stretchX: 24, contrast: 2.2, seed: 5 }),
    math('color', 'multiply'),
    vary(0.15, 6, { stretchX: 6 }),
    mat('m', { baseColor: lin(0.56, 0.36, 0.18), roughness: 0.55, bumpHeight: 0.0004, grain: 'x' }),
  ],
  wires: ['layers.image -> both.image', 'glue.image -> both.b', 'both.image -> color.image', 'fibre.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'both.image -> m.heightMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'layers', param: 'count', label: 'Layers', min: 1, max: 24 }, bumpShow('m', 'Groove depth', 0.002, true)],
  thumb: 0.12,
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
  id: 'leather', title: 'Leather', keywords: ['hide', 'grain', 'sofa', 'bag', 'saddle', 'skin', 'fabric'], description: 'Full grain leather: pebbled cells, creases and a soft sheen.', size: 0.25,
  nodes: [
    noise('pebble', grey(0.2), grey(1), { kind: 'cells', scale: 34, detail: 3, roughness: 0.5, contrast: 1.6, brightness: 0.1, size: '1024' }),
    noise('crease', WHITE, grey(0.45), { kind: 'ridged', scale: 5, detail: 6, distortion: 0.4, contrast: 1.3, seed: 9, size: '1024' }),
    math('height', 'multiply'),
    ...mottle(rgb(0.72, 0.68, 0.66), rgb(0.85, 0.83, 0.82), 3),
    math('shade', 'multiply'),
    levels('cavity', { outBlack: 0.62 }),
    vary(0.13, 9),
    mat('m', { baseColor: lin(0.16, 0.063, 0.027), roughness: 0.42, bumpHeight: 0.0012, coat: 0.12, coatRoughness: 0.3 }),
  ],
  wires: ['pebble.image -> height.image', 'crease.image -> height.b', 'height.image -> m.heightMap', ...MOTTLE, 'height.image -> cavity.image', 'color.image -> shade.image', 'cavity.image -> shade.b', 'shade.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Grain depth', 0.004), { node: 'pebble', param: 'scale', label: 'Pebble count', min: 8, max: 96, advanced: true }],
});

const SUEDE = material({
  id: 'suede', title: 'Suede', keywords: ['nubuck', 'leather', 'nap', 'fuzzy', 'shoe', 'fabric'], description: 'Suede: a short matte nap that shows brushed light and dark patches.', size: 0.25,
  nodes: [
    ...mottle(rgb(0.62, 0.6, 0.58), rgb(0.82, 0.8, 0.78), 4, { distortion: 0.6 }),
    noise('nap', grey(0), grey(1), { kind: 'grain', size: '1024', contrast: 1 }),
    vary(0.08, 6),
    mat('m', { baseColor: lin(0.26, 0.13, 0.06), roughness: 0.95, specularLevel: 0.12, sheen: 0.55, sheenRoughness: 0.55, sheenTint: rgb(0.82, 0.62, 0.48), bumpHeight: 0.0004 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'nap.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), { node: 'm', param: 'sheen', label: 'Nap sheen' }, bumpShow('m', 'Nap depth', 0.002), roughShow('m', 'Roughness', true)],
});

interface Cloth { id: string; title: string; words: string[]; desc: string; weave: 'plain' | 'twill'; threads: number; warp: [number, number, number]; weft: [number, number, number]; size: number; bump: number; wear: RGBA }
const cloth = (c: Cloth) =>
  material({
    id: c.id, title: c.title, keywords: ['fabric', 'cloth', 'textile', 'woven', ...c.words], description: c.desc, size: c.size,
    nodes: [
      weave('threads', { weave: c.weave, threadsX: c.threads, threadsY: c.threads, thickness: 0.92, fuzz: 0.4 }),
      // lower threads sit in shadow
      levels('shade', { inWhite: 0.8, outBlack: 0.35 }),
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
    thumb: 0.14,
  });
const CLOTHS = [
  cloth({ id: 'denim', title: 'Denim', words: ['jeans', 'twill', 'indigo', 'blue'], desc: 'Denim: indigo twill with a pale cross thread and faded streaks.', weave: 'twill', threads: 64, warp: [0.012, 0.035, 0.11], weft: [0.12, 0.17, 0.26], size: 0.08, bump: 0.001, wear: rgb(0.6, 0.62, 0.66) }),
  cloth({ id: 'canvas', title: 'Cotton canvas', words: ['canvas', 'linen', 'cotton', 'tote', 'beige', 'sail'], desc: 'Cotton canvas: a coarse plain weave of natural thread.', weave: 'plain', threads: 36, warp: [0.44, 0.34, 0.2], weft: [0.37, 0.28, 0.16], size: 0.07, bump: 0.0012, wear: rgb(0.86, 0.84, 0.8) }),
];

const VELVET = material({
  id: 'velvet', title: 'Velvet', keywords: ['velour', 'plush', 'soft', 'curtain', 'fabric', 'cloth', 'red'], description: 'Velvet: deep color that glows toward the edges, with crushed patches.', size: 0.5,
  nodes: [
    noise('crush', rgb(0.5, 0.5, 0.5), WHITE, { scale: 3, distortion: 0.9, contrast: 2.4, seed: 5 }),
    noise('pile', grey(0.75), WHITE, { kind: 'grain', size: '1024' }),
    math('color', 'multiply'),
    vary(0.1, 4, { distortion: 0.7 }),
    mat('m', { baseColor: lin(0.22, 0.008, 0.025), roughness: 0.82, specularLevel: 0.08, sheen: 0.7, sheenRoughness: 0.28, sheenTint: rgb(0.85, 0.2, 0.3), bumpHeight: 0.0006 }),
  ],
  wires: ['crush.image -> color.image', 'pile.image -> color.b', 'color.image -> m.colorMap', 'rmap.image -> m.roughnessMap', 'pile.image -> m.heightMap'],
  show: [colorShow('m'), colorShow('m', 'Edge glow color', 'sheenTint'), { node: 'm', param: 'sheen', label: 'Sheen' }, roughShow('m', 'Roughness', true)],
});

// ---------------------------------------------------------------- ground and wall

const BRICK = material({
  id: 'brick', title: 'Brick', keywords: ['wall', 'masonry', 'mortar', 'clay', 'red', 'building'], description: 'A brick wall: fired clay bricks of uneven color in gritty mortar.', size: 1,
  nodes: [
    tiles('wall', { layout: 'brick', columns: 4, rows: 12, gap: 0.14, bevel: 0.16, rounded: 0.08, chips: 0.35, uneven: 0.45 }),
    gradient('each', [rgb(0.55, 0.45, 0.45), rgb(1, 0.92, 0.86), rgb(0.78, 0.62, 0.55), rgb(1, 1, 1)]),
    noise('grit', rgb(0.68, 0.66, 0.64), WHITE, { scale: 24, contrast: 2, detail: 6, size: '1024' }),
    math('color', 'multiply'),
    noise('sandc', grey(0.55), WHITE, { kind: 'grain', size: '512' }),
    noise('sandh', grey(0), grey(0.25), { scale: 48, detail: 5, contrast: 1.5, seed: 4 }),
    mat('mortar', { baseColor: lin(0.36, 0.33, 0.28), roughness: 0.95, specularLevel: 0.25, bumpHeight: 0.012 }, 'Mortar'),
    mat('brick', { baseColor: lin(0.32, 0.09, 0.045), roughness: 0.82, specularLevel: 0.3, bumpHeight: 0.016 }, 'Bricks'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['wall.random -> each.image', 'each.image -> color.image', 'grit.image -> color.b', 'color.image -> brick.colorMap', 'wall.image -> brick.heightMap', 'sandc.image -> mortar.colorMap', 'sandh.image -> mortar.heightMap', 'mortar.material -> m.a', 'brick.material -> m.b', 'wall.mask -> m.mask'],
  show: [colorShow('brick', 'Brick color'), colorShow('mortar', 'Mortar color'), { node: 'wall', param: 'gap', label: 'Mortar width', min: 0.02, max: 0.35 }, { node: 'wall', param: 'chips', label: 'Chipped edges' }, bumpShow('brick', 'Depth', 0.04, true), { node: 'wall', param: 'rows', label: 'Rows', min: 2, max: 32, advanced: true }],
});

const PLASTER = material({
  id: 'plaster', title: 'Plaster', keywords: ['stucco', 'wall', 'render', 'paint', 'white', 'interior'], description: 'Trowelled wall plaster: broad strokes, small pits and a chalky face.', size: 1,
  nodes: [
    ...mottle(rgb(0.9, 0.89, 0.87), rgb(0.94, 0.93, 0.92), 3),
    noise('trowel', grey(0.2), grey(0.8), { scale: 5, stretchX: 2, distortion: 0.8, contrast: 1.6, seed: 2, size: '1024' }),
    noise('pits', WHITE, grey(0.6), { kind: 'billow', scale: 40, detail: 3, contrast: 1.5, seed: 14, size: '1024' }),
    math('height', 'multiply'),
    vary(0.08, 4),
    mat('m', { baseColor: lin(0.55, 0.43, 0.28), roughness: 0.9, specularLevel: 0.25, bumpHeight: 0.014 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'trowel.image -> height.image', 'pits.image -> height.b', 'height.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), bumpShow('m', 'Texture depth', 0.03), roughShow('m'), { node: 'trowel', param: 'scale', label: 'Stroke count', min: 2, max: 24, advanced: true }],
});

const CONCRETE = material({
  id: 'concrete', title: 'Concrete', keywords: ['cement', 'wall', 'floor', 'grey', 'industrial', 'urban'], description: 'Cast concrete: cloudy grey with air holes and stains.', size: 1.2,
  nodes: [
    ...mottle(rgb(0.66, 0.65, 0.63), rgb(0.82, 0.82, 0.81), 3, { detail: 7, distortion: 0.3 }),
    noise('holes', grey(0), grey(1), { kind: 'cells', scale: 24, detail: 2, seed: 31, size: '1024' }),
    levels('dents', { inBlack: 0.07, inWhite: 0.14, outBlack: 0.4 }),
    math('spots', 'multiply'),
    noise('sandh', grey(0.75), WHITE, { scale: 64, detail: 4, contrast: 1.5, seed: 4, size: '1024' }),
    math('height', 'multiply'),
    vary(0.15, 4),
    mat('m', { baseColor: lin(0.4, 0.39, 0.36), roughness: 0.8, specularLevel: 0.35, bumpHeight: 0.006 }),
  ],
  wires: [...MOTTLE, 'holes.image -> dents.image', 'color.image -> spots.image', 'dents.image -> spots.b', 'spots.image -> m.colorMap', 'dents.image -> height.image', 'sandh.image -> height.b', 'height.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'dents', param: 'inBlack', label: 'Hole size', min: 0, max: 0.13 }, bumpShow('m', 'Depth', 0.02, true)],
});

/** Asphalt's surface: stones of different greys in dark binder. */
const ROAD = [
  noise('stones', grey(1), grey(0.1), { kind: 'cells', scale: 52, detail: 3, contrast: 1.5, size: '1024' }),
  gradient('tones', [rgb(1, 1, 1), rgb(0.7, 0.69, 0.68), rgb(0.42, 0.41, 0.4), rgb(0.36, 0.36, 0.36)]),
  noise('grit', rgb(0.5, 0.5, 0.5), WHITE, { kind: 'grain', size: '1024' }),
  math('speck', 'multiply'),
  noise('patch', rgb(0.72, 0.72, 0.72), WHITE, { scale: 3, contrast: 2, seed: 6 }),
  math('color', 'multiply'),
];
const ROAD_WIRES = ['stones.image -> tones.image', 'tones.image -> speck.image', 'grit.image -> speck.b', 'speck.image -> color.image', 'patch.image -> color.b'];

const ASPHALT = material({
  id: 'asphalt', title: 'Asphalt', keywords: ['road', 'tarmac', 'street', 'ground', 'black', 'urban'], description: 'Dry road asphalt: packed stones in dark binder.', size: 0.6,
  nodes: [...ROAD, vary(0.12, 6), mat('m', { baseColor: lin(0.11, 0.105, 0.1), roughness: 0.88, specularLevel: 0.3, bumpHeight: 0.0035 })],
  wires: [...ROAD_WIRES, 'color.image -> m.colorMap', 'stones.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), bumpShow('m', 'Stone depth', 0.02), { node: 'stones', param: 'scale', label: 'Stone count', min: 8, max: 96, advanced: true }],
  thumb: 0.5,
});

const WET = material({
  id: 'wet-asphalt', title: 'Wet asphalt', keywords: ['road', 'rain', 'puddle', 'tarmac', 'street', 'night', 'water', 'reflective'], description: 'Asphalt after rain: dark, glossy puddles lying flat between damp stones.', size: 2,
  nodes: [
    ...ROAD,
    mat('road', { baseColor: lin(0.06, 0.058, 0.056), roughness: 0.55, specularLevel: 0.45, bumpHeight: 0.008 }, 'Damp road'),
    mat('water', { baseColor: lin(0.012, 0.012, 0.012), roughness: 0.02, ior: 1.33 }, 'Puddle water'),
    noise('pools', grey(0), grey(1), { scale: 3, detail: 5, contrast: 1.5, seed: 12, size: '1024' }),
    math('more', 'add', { amount: 0 }),
    levels('shore', { inBlack: 0.47, inWhite: 0.55 }),
    mix('m', { heightBlend: 0 }),
  ],
  wires: [...ROAD_WIRES, 'color.image -> road.colorMap', 'stones.image -> road.heightMap', 'pools.image -> more.image', 'more.image -> shore.image', 'shore.image -> m.mask', 'road.material -> m.a', 'water.material -> m.b'],
  show: [amountShow('more', 'Puddles'), colorShow('road', 'Road color'), roughShow('road', 'Road roughness'), roughShow('water', 'Puddle roughness', true), { node: 'pools', param: 'seed', label: 'Puddle shape', min: 0, max: 99, advanced: true }],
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
    mat('dirt', { baseColor: lin(0.13, 0.095, 0.06), roughness: 0.95, specularLevel: 0.2, bumpHeight: 0.02 }, 'Dirt'),
    vary(0.18, 7),
    mat('stone', { baseColor: lin(0.25, 0.235, 0.215), roughness: 0.62, specularLevel: 0.4, bumpHeight: 0.045 }, 'Stones'),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['set.random -> each.image', 'each.image -> color.image', 'grain.image -> color.b', 'color.image -> stone.colorMap', 'set.image -> stone.heightMap', 'rmap.image -> stone.roughnessMap', 'soil.image -> dirt.colorMap', 'set.image -> dirt.heightMap', 'dirt.material -> m.a', 'stone.material -> m.b', 'set.mask -> m.mask'],
  show: [colorShow('stone', 'Stone color'), colorShow('dirt', 'Dirt color'), roughShow('stone'), { node: 'set', param: 'gap', label: 'Gap', min: 0.02, max: 0.35 }, bumpShow('stone', 'Depth', 0.1, true)],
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
    mat('m', { baseColor: lin(0.18, 0.155, 0.13), roughness: 0.82, specularLevel: 0.35, bumpHeight: 0.12 }),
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
    gradient('greens', [rgb(0.14, 0.24, 0.1), rgb(0.5, 0.68, 0.34), rgb(0.85, 1, 0.55), rgb(1, 1, 0.8)]),
    noise('clumps', rgb(0.3, 0.4, 0.3), rgb(1, 0.98, 0.8), { scale: 5, detail: 6, contrast: 3, seed: 19 }),
    math('color', 'multiply'),
    mat('m', { baseColor: lin(0.19, 0.33, 0.055), roughness: 0.75, specularLevel: 0.2, sheen: 0.1, sheenTint: rgb(0.8, 1, 0.5), bumpHeight: 0.035 }),
  ],
  wires: ['bladesa.image -> height.image', 'bladesb.image -> height.b', 'height.image -> m.heightMap', 'height.image -> greens.image', 'greens.image -> color.image', 'clumps.image -> color.b', 'color.image -> m.colorMap'],
  show: [colorShow('m'), bumpShow('m', 'Blade depth', 0.05), roughShow('m'), { node: 'clumps', param: 'scale', label: 'Clump count', min: 1, max: 24, advanced: true }],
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
    mat('m', { baseColor: lin(0.4, 0.13, 0.055), roughness: 0.68, specularLevel: 0.35, bumpHeight: 0.07 }),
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
      noise('tarnish', rgb(0.96, 0.95, 0.93), WHITE, { scale: 5, detail: 7, contrast: 1.8, seed: 9 }),
      mat('m', { baseColor: lin(...m.color), metallic: 1, roughness: m.rough }),
    ],
    wires: ['smudge.image -> rmap.image', 'marks.image -> rmap.b', 'rmap.image -> m.roughnessMap', 'tarnish.image -> m.colorMap'],
    show: [colorShow('m'), roughShow('m'), { node: 'marks', param: 'count', label: 'Scratches', min: 1, max: 1000 }, { node: 'marks', param: 'length', label: 'Scratch length', advanced: true }],
    thumb: 0.5,
  });
const METALS = [
  polished({ id: 'polished-steel', title: 'Polished steel', words: ['steel', 'chrome', 'stainless', 'mirror', 'silver'], desc: 'Polished steel: a near mirror with faint smudges and hairline scratches.', color: [0.56, 0.57, 0.58], rough: 0.14, marks: 0.6 }),
  polished({ id: 'brass', title: 'Brass', words: ['yellow', 'gold', 'vintage', 'hardware'], desc: 'Brass: warm yellow metal, a little tarnished.', color: [0.89, 0.79, 0.43], rough: 0.24, marks: 0.45 }),
  polished({ id: 'copper', title: 'Copper', words: ['orange', 'pipe', 'pan', 'bronze'], desc: 'Copper: pink orange metal with smudges and fine scratches.', color: [0.96, 0.64, 0.54], rough: 0.22, marks: 0.45 }),
  polished({ id: 'gold', title: 'Gold', words: ['yellow', 'jewelry', 'luxury'], desc: 'Gold: rich yellow metal with a soft polish.', color: [1, 0.77, 0.34], rough: 0.14, marks: 0.3 }),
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
    mat('steel', { baseColor: lin(0.32, 0.3, 0.28), metallic: 1, roughness: 0.42 }, 'Steel'),
    gradient('oxide', [rgb(0.25, 0.16, 0.12), rgb(0.6, 0.35, 0.22), rgb(1, 0.72, 0.42), rgb(1, 0.9, 0.7)]),
    noise('crust', grey(0), grey(1), { scale: 9, detail: 8, roughness: 0.68, contrast: 2.2, seed: 5, size: '1024' }),
    noise('pits', grey(0.5), WHITE, { kind: 'grain', size: '1024' }),
    math('crusth', 'multiply'),
    mat('rust', { baseColor: lin(0.3, 0.085, 0.022), roughness: 0.85, specularLevel: 0.3, bumpHeight: 0.008 }, 'Rust'),
    noise('where', grey(0), grey(1), { scale: 3, detail: 8, roughness: 0.68, contrast: 1.5, seed: 27, size: '1024' }),
    math('more', 'add', { amount: 0 }),
    levels('edge', { inBlack: 0.44, inWhite: 0.6 }),
    mix('m', { heightBlend: 0 }),
  ],
  wires: ['smudge.image -> steel.roughnessMap', 'dull.image -> steel.colorMap', 'crust.image -> oxide.image', 'oxide.image -> rust.colorMap', 'crust.image -> crusth.image', 'pits.image -> crusth.b', 'crusth.image -> rust.heightMap', 'where.image -> more.image', 'more.image -> edge.image', 'edge.image -> m.mask', 'steel.material -> m.a', 'rust.material -> m.b'],
  show: [amountShow('more', 'Wear'), colorShow('steel', 'Metal color'), colorShow('rust', 'Rust color'), roughShow('steel', 'Metal roughness', true), { node: 'where', param: 'seed', label: 'Patch shape', min: 0, max: 99, advanced: true }],
});

const CARPAINT = material({
  id: 'car-paint', title: 'Car paint', keywords: ['automotive', 'metallic', 'flakes', 'glossy', 'lacquer', 'vehicle', 'clear coat'], description: 'Metallic car paint: sparkling flakes under a mirror clear coat.', size: 0.18,
  nodes: [
    noise('flakes', grey(0), grey(1), { kind: 'grain', size: '1024' }),
    noise('sparkle', rgb(0.3, 0.3, 0.3), WHITE, { kind: 'grain', size: '1024' }),
    vary(0.12, 8),
    mat('m', { baseColor: lin(0.5, 0.015, 0.02), metallic: 0.75, roughness: 0.38, coat: 1, coatRoughness: 0.02, bumpHeight: 0.0002 }),
  ],
  wires: ['flakes.image -> m.heightMap', 'sparkle.image -> m.colorMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m', 'Flake softness'), bumpShow('m', 'Flake sparkle', 0.0008), { node: 'm', param: 'coatRoughness', label: 'Coat roughness' }],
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
  clear({ id: 'water', title: 'Water', words: ['liquid', 'ripples', 'pool', 'sea', 'drink'], desc: 'Water with small ripples and a blue green depth.', color: rgb(0.95, 0.99, 1), rough: 0.01, ior: 1.33, tint: [0.35, 0.78, 0.82], depth: 0.8, ripple: 0.035 }),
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
  id: 'ceramic', title: 'Ceramic', keywords: ['porcelain', 'glaze', 'pottery', 'mug', 'cup', 'plate', 'white'], description: 'Glazed ceramic: a wavy glass skin over speckled clay.', size: 0.4,
  nodes: [
    noise('dots', grey(0), grey(1), { kind: 'cells', scale: 30, detail: 2, seed: 4, size: '1024' }),
    levels('speck', { inBlack: 0.05, inWhite: 0.09, outBlack: 0.35 }),
    noise('pool', rgb(0.88, 0.88, 0.86), WHITE, { scale: 3, detail: 5, contrast: 2, seed: 9 }),
    math('color', 'multiply'),
    noise('ripple', grey(0), grey(1), { scale: 5, detail: 2, seed: 33 }),
    vary(0.18, 4),
    mat('m', { baseColor: lin(0.72, 0.69, 0.6), roughness: 0.07, ior: 1.5, bumpHeight: 0.002 }),
  ],
  wires: ['dots.image -> speck.image', 'speck.image -> color.image', 'pool.image -> color.b', 'color.image -> m.colorMap', 'ripple.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'speck', param: 'inBlack', label: 'Speck size', min: 0, max: 0.085 }, bumpShow('m', 'Glaze waves', 0.008, true)],
  thumb: 0.35,
});

const SKIN = material({
  id: 'skin', title: 'Skin', keywords: ['human', 'face', 'flesh', 'pores', 'character', 'body'], description: 'Skin: pores, creases, blotches and light soaking in.', size: 0.12,
  nodes: [
    noise('blotch', rgb(0.95, 0.83, 0.81), WHITE, { scale: 4, detail: 6, contrast: 2 }),
    noise('freckle', rgb(0.8, 0.68, 0.6), WHITE, { scale: 22, detail: 3, contrast: 3.5, brightness: 0.7, seed: 8, size: '1024' }),
    math('color', 'multiply'),
    noise('pores', grey(0.1), WHITE, { kind: 'cells', scale: 44, detail: 2, contrast: 2.5, brightness: 0.25, size: '1024' }),
    noise('lines', WHITE, grey(0.5), { kind: 'cracks', scale: 14, detail: 3, contrast: 1, seed: 6, size: '1024' }),
    math('height', 'average'),
    vary(0.14, 7),
    mat('m', { baseColor: lin(0.45, 0.22, 0.14), roughness: 0.48, ior: 1.4, subsurface: 0.7, subsurfaceRadius: rgb(1, 0.4, 0.2), subsurfaceScale: 0.012, bumpHeight: 0.0006 }),
  ],
  wires: ['blotch.image -> color.image', 'freckle.image -> color.b', 'color.image -> m.colorMap', 'pores.image -> height.image', 'lines.image -> height.b', 'height.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m', 'Skin tone'), roughShow('m'), bumpShow('m', 'Pore depth', 0.002), { node: 'm', param: 'subsurface', label: 'Soft light' }],
  thumb: 0.12,
});

const WAX = material({
  id: 'wax', title: 'Wax', keywords: ['candle', 'soap', 'paraffin', 'soft', 'translucent'], description: 'Candle wax: creamy, translucent and faintly lumpy.', size: 0.4,
  nodes: [
    ...mottle(rgb(0.9, 0.85, 0.74), rgb(0.95, 0.93, 0.88), 3, { distortion: 0.6 }),
    noise('lumps', grey(0), grey(1), { scale: 5, detail: 4, distortion: 0.5, seed: 12 }),
    vary(0.16, 5),
    mat('m', { baseColor: lin(0.72, 0.52, 0.25), roughness: 0.34, ior: 1.44, subsurface: 0.9, subsurfaceRadius: rgb(1, 0.75, 0.45), subsurfaceScale: 0.12, bumpHeight: 0.006 }),
  ],
  wires: [...MOTTLE, 'color.image -> m.colorMap', 'lumps.image -> m.heightMap', 'rmap.image -> m.roughnessMap'],
  show: [colorShow('m'), roughShow('m'), { node: 'm', param: 'subsurface', label: 'Translucency' }, bumpShow('m', 'Lumps', 0.02)],
  thumb: 0.4,
});

const PAPER = material({
  id: 'paper', title: 'Paper', keywords: ['cardboard', 'sheet', 'page', 'card', 'white', 'fibre'], description: 'Uncoated paper: visible fibres and a slight tooth.', size: 0.15,
  nodes: [
    noise('fibres', rgb(0.84, 0.83, 0.8), WHITE, { kind: 'ridged', scale: 24, stretchX: 4, distortion: 1, detail: 4, contrast: 1.4, size: '1024' }),
    noise('cloud', rgb(0.93, 0.92, 0.9), WHITE, { scale: 6, detail: 7, contrast: 2.5, seed: 4 }),
    math('color', 'multiply'),
    noise('tooth', grey(0.2), grey(0.8), { scale: 96, detail: 3, contrast: 1.8, seed: 5, size: '1024' }),
    mat('m', { baseColor: lin(0.66, 0.62, 0.54), roughness: 0.9, specularLevel: 0.2, bumpHeight: 0.0004 }),
  ],
  wires: ['fibres.image -> color.image', 'cloud.image -> color.b', 'color.image -> m.colorMap', 'tooth.image -> m.heightMap'],
  show: [colorShow('m'), bumpShow('m', 'Tooth', 0.002), roughShow('m')],
  thumb: 0.1,
});

export const MATERIAL_PRESETS = [
  ...WOODS, PLY, PAINTED,
  LEATHER, SUEDE, ...CLOTHS, VELVET,
  BRICK, PLASTER, CONCRETE, ASPHALT, WET, COBBLES, MARBLE, ROCK, SAND, GRASS, ROOF,
  BRUSHED, ...METALS, RUST, CARPAINT,
  ...CLEAR,
  GRIP, RUBBER, ...PLASTICS, CERAMIC, SKIN, WAX, PAPER,
];
