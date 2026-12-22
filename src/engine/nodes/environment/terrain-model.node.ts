import { defineNode } from '../../define';
import { applyCameraLight, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withTerrainMaterial } from '../../lib/environment/terrain-material';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { buildTerrainMesh, IDENTITY_4, landOf, readTerrainGridCached } from '../../lib/environment/terrain-mesh';
import { TERRAIN_LOOKS, terrainCamera } from '../../lib/terrain-render';
import type { ModelPart } from '../../types';

/**
 * Terrain to Mesh: the land as a real triangle mesh (not a picture of land), standing exactly where Terrain 3D draws it: same Width,
 * same Height, same Move settings and defaults, so the two line up. Give the 3D Model to a 3D Scene, another 3D node, or export it.
 * It draws its own picture (a built-in camera framed like Terrain 3D's) so it shows land the moment a terrain is wired.
 */
const LOOK_OPTIONS = [...Object.entries(TERRAIN_LOOKS).map(([value, l]) => ({ value, label: l.label })), { value: 'plain', label: 'Plain' }];
const SIDES = new Set([64, 128, 256, 512]);

export default defineNode({
  id: 'terrain-model',
  title: 'Terrain to Mesh',
  category: 'terrain',
  description:
    'Turns a terrain into a real 3D model made of triangles, so other 3D nodes can use it: a 3D Scene, a Camera, an exported file. It stands exactly where Terrain 3D puts the land (same Width and Height), coloured by height and steepness, or draped with your own picture.',
  guide: {
    does: 'Makes a 3D model of the land from any black Terrain node. A terrain wire is all it needs: you see the land at once.',
    steps: [
      'Wire a terrain (Mountains, Hills...) into Terrain. The land appears.',
      'Detail sets how many triangles it has: Rough is light for a phone, Very fine shows every gully.',
      'Pick a Look for the colours, or wire a picture into Colors to drape it over the land from above.',
      'Wire the 3D Model output into a 3D Scene (or any 3D node) to use it. Keep Width and Height equal to Terrain 3D if you use both.',
    ],
    needs: [{ input: 'terrain', hint: 'The land to turn into a model: Mountains, Hills or any black Terrain node.' }],
    seeAlso: ['terrain-3d', 'scatter-terrain', 'scene-3d'],
  },
  keywords: ['terrain', 'mesh', 'model', '3d model', 'land', 'landscape', 'export', 'triangles', 'ground', 'height map', 'heightmap', 'convert', 'geometry', 'Terrain to 3D Model', 'terrain model'],
  inputs: {
    terrain: { type: 'terrain', label: 'Terrain', required: true },
    camera: { type: 'camera', label: 'Camera' },
    material: { type: 'material', label: 'Material' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['image', 'model'],
  previewOutput: 'image',
  defaultPins: ['look', 'detail'],
  params: {
    look: { type: 'enum', default: 'natural', label: 'Look', hint: 'How the land is coloured: by height (valleys, hills, peaks) and by steepness (steep = rock). Plain is white, so a wired Material gives the colour. A wired Colors picture replaces it.', options: LOOK_OPTIONS },
    detail: {
      type: 'enum',
      default: '128',
      label: 'Detail',
      hint: 'How many triangles the land has. Rough is fast on a phone; Very fine keeps every small gully.',
      options: [
        { value: '64', label: 'Rough' },
        { value: '128', label: 'Medium' },
        { value: '256', label: 'Fine' },
        { value: '512', label: 'Very fine' },
      ],
    },
    color: { type: 'color', default: [0.4, 0.44, 0.18, 1], label: 'Colors', perPixel: true, hint: 'Wire a picture (a Terrain Heightmap, a painted map) to drape it over the land seen from above. Without one the land is coloured by height and steepness.' },
    crisp: { type: 'bool', default: true, absent: false, label: 'Crisp detail', hint: 'Lights the land from the full height field, so crags and gullies stay sharp even with few triangles.' },
    width: { type: 'number', default: 6, min: 0.5, max: 100, step: 0.05, scrubSpan: 20, label: 'Width', group: 'Place', hint: 'How wide the square of land is. Keep it equal to Terrain 3D (default 6) so the two line up.' },
    height: { type: 'number', default: 1.5, min: 0, max: 20, step: 0.01, scrubSpan: 6, label: 'Height', group: 'Place', hint: 'How tall the mountains are, from the lowest ground to the highest peak. Keep it equal to Terrain 3D (default 1.5).' },
    moveX: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Move X', group: 'Place', advanced: true },
    moveY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 6, label: 'Move Y', group: 'Place', advanced: true, hint: 'Up is positive. At 0 the lowest ground is at -1.5, as in Terrain 3D.' },
    moveZ: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Move Z', group: 'Place', advanced: true },
    edgeSlope: { type: 'number', default: 0, min: 0, max: 0.5, step: 0.005, label: 'Edge slope', group: 'Place', advanced: true, hint: 'Slopes the land down to Edge height within this share of its four edges, so it does not end in mid air over a sea. 0 = off.' },
    edgeHeight: { type: 'number', default: 0, min: -0.3, max: 1.6, step: 0.01, label: 'Edge height', group: 'Place', advanced: true, hint: 'The terrain height the edges go down to: a little under the Sea level.', visibleIf: (p) => (p.edgeSlope as number) > 0 },
    turn: { type: 'number', default: 30, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'View', hint: 'Walk around the land in the picture. Used only when no Camera is wired.' },
    tilt: { type: 'number', default: 35, min: 3, max: 89, step: 1, scrubSpan: 90, unit: 'deg', label: 'Tilt', group: 'View', hint: 'How high you look from. 89 is straight down. Used only when no Camera is wired.' },
    zoom: { type: 'number', default: 1, min: 0.3, max: 6, step: 0.01, scrubSpan: 3, label: 'Size in picture', group: 'View', hint: 'How big the land is in the picture. Used only when no Camera is wired.' },
    ...LIGHT_PARAMS,
    ...LIGHT_FROM_CAMERA_PARAM,
  },
  heavy: {
    best: () => ({ detail: '512' }),
  },
  summary: (p, wired) => {
    if (wired && !wired.has('terrain')) return 'Wire a terrain in to make the model';
    const d = Number(p.detail);
    return `${(2 * d * d).toLocaleString('en-US')} triangles · ${wired?.has('color') ? 'your picture' : `${LOOK_OPTIONS.find((o) => o.value === p.look)?.label ?? 'Natural'} colours`}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const terr = ctx.in.terrain;
    const size = ctx.in.size ?? ctx.canvas;
    const detail = SIDES.has(Number(p.detail)) ? Number(p.detail) : 128;
    const pic = ctx.colorMaps?.color ?? null;
    const land = landOf(p);
    const grid = await readTerrainGridCached(ctx, terr, detail + 1);
    const mesh = buildTerrainMesh(grid, land, { detail, look: p.look, picture: !!pic, ...(p.edgeSlope > 0 ? { edge: { width: p.edgeSlope as number, level: p.edgeHeight as number } } : {}) });
    const part: ModelPart = { mesh, matrix: IDENTITY_4, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] }, material: withTerrainMaterial(ctx, ctx.in.material ?? null, pic, p.crisp === true ? terr : null, land, detail) };
    let image = null;
    if (ctx.wants('image')) {
      const cam = ctx.in.camera ?? terrainCamera({ cx: land.cx, cz: land.cz, baseY: land.baseY, heightScale: land.height, width: land.width, turn: p.turn, tilt: p.tilt, zoom: p.zoom, aspect: size.width / Math.max(1, size.height) });
      image = await renderModelParts(ctx, { ...p, cameraType: 'perspective', fov: 32, x: 0.5, y: 0.5, scale: 1 }, size, cam, [part]);
    }
    return { image, model: ctx.wants('model') ? modelValue([part]) : null };
  },
});
