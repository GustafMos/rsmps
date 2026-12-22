import { defineNode } from '../../define';
import { applyCameraLight, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { copiesOf, detailLevels, placeCopies, placeholderTree, plantsOf, type DetailMode, type DetailView, type MaskGrid } from '../../lib/environment/scatter-terrain';
import { inputReadKey, ReadMemo } from '../../lib/read-memo';
import { buildTerrainMesh, IDENTITY_4, landOf, readTerrainGridCached } from '../../lib/environment/terrain-mesh';
import { TERRAIN_LOOKS, terrainCamera } from '../../lib/terrain-render';
import type { MaskValue, ModelPart, NodeGpu } from '../../types';

/**
 * Scatter on Terrain: plants copies of 3D models (trees, rocks, anything) on the land of a terrain. It reads only what is wired in: the
 * terrain, the models, and optionally a mask that says where things may grow. The 3D Model output holds every copy (the SAME meshes as
 * the sources, only their places differ, so a thousand trees stay light); wire it into Terrain 3D's 3D Models to see it in the land.
 * With no model wired it plants simple stand-in trees so a forest shows at once.
 */
const LOOK_OPTIONS = Object.entries(TERRAIN_LOOKS).map(([value, l]) => ({ value, label: l.label }));
const MASK_SIDE = 256;

/** A still mask is read once, not every frame. */
const maskMemo = new ReadMemo<MaskGrid>(4, 8 << 20, (g) => g.v.byteLength);

/** The mask as numbers: resampled to a small square on the GPU (any mask size), then read back. */
async function readMask(gpu: Pick<NodeGpu, 'pass' | 'read' | 'recycle'>, m: MaskValue): Promise<MaskGrid> {
  const img = gpu.pass({
    label: 'scatter-terrain mask',
    size: { width: MASK_SIDE, height: MASK_SIDE, unit: 1 },
    textures: { src: { texture: m.texture } },
    wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let v = textureSampleLevel(src, smp, uv, 0.0).r; return vec4f(v, v, v, 1.0); }',
  });
  const px = await gpu.read(img, false);
  gpu.recycle(img);
  const v = new Float32Array(MASK_SIDE * MASK_SIDE);
  for (let i = 0; i < v.length; i++) v[i] = px[i * 4] / 255;
  return { size: MASK_SIDE, v };
}

export default defineNode({
  id: 'scatter-terrain',
  title: 'Scatter on Terrain',
  category: 'environment',
  description:
    'Plants copies of 3D models on the land of a terrain: a forest of trees, a field of rocks. Wire a terrain in and a forest of simple trees appears at once. Wire Tree or Rock nodes into 3D Models to plant those instead (each copy picks one at random). A mask in Where keeps them to the places you choose. Wire the 3D Model output into Terrain 3D to see them standing in the land.',
  guide: {
    does: 'Puts many copies of a 3D model (a Tree, a Rock...) on the ground of a terrain, each a little different in size and heading, and never inside each other.',
    steps: [
      'Wire a terrain into Terrain. A forest of simple trees appears on the land at once.',
      'Wire a Tree or Rock node into 3D Models to plant that instead. Wire several and every copy picks one of them (a Tree with Variants plants all its kinds).',
      'Amount is how many, Seed makes another forest, Spacing keeps them apart. Wire a mask (Height Mask, Slope Mask) into Where to grow them only on the white parts.',
      'To see them, wire the 3D Model output into Terrain 3D\'s 3D Models and keep Land height the same as Terrain 3D\'s Height. Many trees? Detail far away (Advanced settings) draws lighter trees where they are small or many.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to plant on: Mountains, Hills or any black Terrain node.' }],
    seeAlso: ['terrain-3d', 'terrain-height-mask', 'terrain-slope-mask', 'tree', 'terrain-model'],
  },
  keywords: ['scatter', 'forest', 'trees', 'rocks', 'plant', 'grow', 'populate', 'instances', 'terrain', 'environment', 'vegetation', 'distribute', 'foliage', 'woods', 'meadow', 'place'],
  inputs: {
    terrain: { type: 'terrain', label: 'Terrain', required: true },
    models: { type: 'model', label: '3D Models', multi: true, addLabel: '+ add model' },
    mask: { type: 'mask', label: 'Where' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['image', 'model'],
  previewOutput: 'image',
  defaultPins: ['count', 'seed'],
  params: {
    count: { type: 'number', default: 80, min: 1, max: 2000, step: 1, integer: true, scrubSpan: 400, label: 'Amount', hint: 'How many copies to plant. If the land is too crowded to fit them, there are fewer.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number plants a different forest.' },
    scale: { type: 'number', default: 0.35, min: 0.02, max: 5, step: 0.01, scrubSpan: 1, label: 'Size', hint: 'How tall the tallest copy is, in scene units (the land is 6 wide by default). Models you wire in keep their sizes relative to each other.' },
    sizeVar: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Size variation', hint: '0 = all the same size. Higher = some small, some big.' },
    randomTurn: { type: 'bool', default: true, label: 'Random turn', hint: 'Turn every copy to a different heading, so they do not look alike.' },
    spacing: { type: 'number', default: 0.25, min: 0, max: 5, step: 0.01, scrubSpan: 1, label: 'Spacing', hint: 'The least distance between two copies, in scene units. 0 lets them touch.' },
    lean: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Lean with slope', hint: '0 = always upright. 1 = tips to follow the ground (good for rocks).' },
    height: { type: 'number', default: 1.5, min: 0, max: 20, step: 0.01, scrubSpan: 6, label: 'Land height', hint: 'Keep it equal to Terrain 3D\'s Height (default 1.5), or the copies float above or sink into the land.' },
    detailFar: {
      type: 'enum',
      default: 'balanced',
      label: 'Detail far away',
      advanced: true,
      group: 'Where',
      hint: 'Trees (from a Tree node) that are small in the picture, or many in number, are drawn with a lighter version that looks nearly the same. Full always draws every leaf (slow with many trees). Fast goes lighter sooner.',
      options: [
        { value: 'full', label: 'Full' },
        { value: 'balanced', label: 'Balanced' },
        { value: 'fast', label: 'Fast' },
      ],
    },
    maxSlope: { type: 'number', default: 45, min: 0, max: 90, step: 1, unit: 'deg', label: 'Not steeper than', advanced: true, group: 'Where', hint: 'Keeps copies off cliffs: no copy stands on ground steeper than this.' },
    sink: { type: 'number', default: 0.02, min: -1, max: 2, step: 0.005, scrubSpan: 0.5, label: 'Sink into ground', advanced: true, group: 'Where', hint: 'How far the foot of every copy goes below the surface, so none float on a slope.' },
    colorVar: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Colour variety', advanced: true, group: 'Where', hint: 'Every copy gets a slightly different shade, so a forest is not one green.' },
    width: { type: 'number', default: 6, min: 0.5, max: 100, step: 0.05, scrubSpan: 20, label: 'Land width', advanced: true, group: 'Land', hint: 'Keep it equal to Terrain 3D\'s Width (default 6).' },
    moveX: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Land Move X', advanced: true, group: 'Land', hint: 'Keep it equal to Terrain 3D\'s Move X.' },
    moveY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 6, label: 'Land Move Y', advanced: true, group: 'Land', hint: 'Keep it equal to Terrain 3D\'s Move Y.' },
    moveZ: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Land Move Z', advanced: true, group: 'Land', hint: 'Keep it equal to Terrain 3D\'s Move Z.' },
    look: { type: 'enum', default: 'natural', label: 'Land look', advanced: true, group: 'Picture', hint: 'How the land is coloured in this node\'s own picture.', options: LOOK_OPTIONS },
    turn: { type: 'number', default: 30, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', advanced: true, group: 'Picture', hint: 'Walk around the land in this node\'s picture. Used only when no Camera is wired.' },
    tilt: { type: 'number', default: 35, min: 3, max: 89, step: 1, scrubSpan: 90, unit: 'deg', label: 'Tilt', advanced: true, group: 'Picture', hint: 'How high you look from. Used only when no Camera is wired.' },
    zoom: { type: 'number', default: 1, min: 0.3, max: 6, step: 0.01, scrubSpan: 3, label: 'Size in picture', advanced: true, group: 'Picture', hint: 'Used only when no Camera is wired.' },
    ...LIGHT_PARAMS,
    ...LIGHT_FROM_CAMERA_PARAM,
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to plant on';
    const what = wired?.has('models') ? 'copies' : 'stand-in trees (wire 3D Models to plant yours)';
    return `${p.count} ${what} on the land, ${wired?.has('mask') ? 'only where the mask is white' : 'everywhere'}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const terr = ctx.in.terrain;
    const size = ctx.in.size ?? ctx.canvas;
    const land = landOf(p);
    const grid = await readTerrainGridCached(ctx, terr, Math.min(terr.size, 512));
    const mask = ctx.in.mask ? await maskMemo.get(inputReadKey(ctx, 'mask', ctx.in.mask.width, ctx.in.mask.height), () => readMask(ctx.gpu, ctx.in.mask!)) : null;
    const wired = (ctx.in.models ?? []).filter((m) => m && m.kind === 'model');
    const sources: ModelPart[][] = wired.length ? wired.map((m) => m.parts) : [[placeholderTree()]];
    const plants = plantsOf(sources.map((parts) => ({ parts })));
    const reference = Math.max(1e-6, ...plants.map((q) => q.height));
    const { placements } = placeCopies(grid, land, mask, plants, { count: p.count, seed: p.seed, size: p.scale / reference, sizeVar: p.sizeVar, randomTurn: p.randomTurn, spacing: p.spacing, lean: p.lean, maxSlope: p.maxSlope, sink: p.sink, colorVar: p.colorVar });
    // a camera that can be measured tells how big a copy is in the picture; without one the number of copies decides
    const cam0 = ctx.in.camera;
    const view: DetailView | null = cam0 && (cam0.projection === 'perspective' || cam0.projection === 'orthographic') ? { projection: cam0.projection, position: cam0.position, fov: cam0.fov, orthoSize: cam0.orthoSize, pixelsHigh: size.height } : null;
    const levels = detailLevels((p.detailFar ?? 'balanced') as DetailMode, placements, plants, view);
    const copies = copiesOf(placements, plants, p.lean, p.colorVar, levels);
    let image = null;
    if (ctx.wants('image')) {
      const mesh = buildTerrainMesh(grid, land, { detail: 128, look: p.look, picture: false, sink: (land.width / 128) * 0.3 });
      const ground: ModelPart = { mesh, matrix: IDENTITY_4, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } };
      const cam = ctx.in.camera ?? terrainCamera({ cx: land.cx, cz: land.cz, baseY: land.baseY, heightScale: land.height, width: land.width, turn: p.turn, tilt: p.tilt, zoom: p.zoom, aspect: size.width / Math.max(1, size.height) });
      image = await renderModelParts(ctx, { ...p, cameraType: 'perspective', fov: 32, x: 0.5, y: 0.5, scale: 1 }, size, cam, [ground, ...copies]);
    }
    return { image, model: ctx.wants('model') ? modelValue(copies) : null };
  },
});
