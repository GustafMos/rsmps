import { defineNode } from '../../define';
import { cachedRockMesh } from '../../lib/environment/rock-gen';
import { modelValue } from '../../lib/model-value';
import { TERRAIN_OUTPUTS, TERRAIN_PREVIEW, withPreview } from '../../lib/terrain';
import { STAMP_JOINS, renderStamp, stampPlacement, stampTerrain } from '../../lib/terrain-stamp';
import type { ModelValue } from '../../types';

/** The stand-in shape when no model is wired: a boulder, so the node shows a rock in the land the moment it is added. */
function defaultModel(): ModelValue {
  const mesh = cachedRockMesh(
    { kind: 'boulder', seed: 3, size: 1, roughness: 0.55, sharp: 0.2, detail: 'normal', stretch: [1, 1.1, 1], flat: false },
    { color: [0.5, 0.5, 0.5, 1], pictured: false, moss: 0, mossColor: [0.3, 0.45, 0.2, 1], variation: 0, seed: 3 },
  );
  return modelValue([{ mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]);
}

/** A flat land when no land is wired. */
const FLAT_LAND = 0.1;

/** Terrain Stamp: presses a 3D model into the land like a stamp, from above. */
export default defineNode({
  id: 'terrain-stamp',
  title: 'Terrain Stamp',
  category: 'terrain',
  description: 'Presses a 3D model into a landscape, like a stamp: a rock becomes a mountain, a bowl becomes a crater. Then Erosion or Terrain Smooth can weather it. Add it and you see a rock stamped into flat land; wire your own land and model in.',
  guide: {
    does: 'Turns the shape of a 3D model, seen from above, into hills and dips of the land.',
    steps: [
      'Add it: a rock is stamped into flat land so you see the idea. Wire Terrain 3D after it to see it in 3D.',
      'Wire your own land into Land and a 3D Model (a Rock, a 3D Object...) into 3D Model.',
      'Move it with Position X and Z, make it bigger with Size, and turn it with Turn.',
      'Raise Edge blend to melt it into the land, then wire Erosion after it to weather it.',
    ],
    seeAlso: ['terrain-erosion', 'terrain-3d', 'terrain-hills', 'rock'],
  },
  keywords: ['terrain', 'stamp', 'press', 'model', 'mesh', 'heightmap', 'height map', 'land', 'crater', 'mountain', 'imprint', 'rock', 'carve', 'sculpt', 'Stamp into Terrain'],
  inputs: {
    terrain: { type: 'terrain', label: 'Land', hint: 'The land to stamp into. Empty = a flat land.' },
    model: { type: 'model', label: '3D Model', hint: 'The shape to press in. Empty = a rock.' },
  },
  outputs: TERRAIN_OUTPUTS,
  ...TERRAIN_PREVIEW,
  defaultPins: ['x', 'z', 'size'],
  params: {
    x: { type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Position X', hint: 'Slides the stamp left or right on the land. 0 = the middle.' },
    z: { type: 'number', default: 0, min: -0.5, max: 0.5, step: 0.005, label: 'Position Z', hint: 'Slides the stamp toward or away from you. 0 = the middle.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', hint: 'Turns the stamp round, seen from above.' },
    size: { type: 'number', default: 0.4, min: 0.05, max: 1.5, step: 0.005, label: 'Size', hint: 'How wide the stamp is, as a share of the land. Its height grows with it.' },
    heightOffset: { type: 'number', default: 0, min: -1, max: 2, step: 0.01, label: 'Height offset', hint: 'Lifts or lowers the stamp. 0 = its lowest point at the lowest ground.' },
    from: {
      type: 'enum',
      default: 'raise',
      label: 'Use',
      options: [
        { value: 'raise', label: 'Raise up' },
        { value: 'press', label: 'Press down' },
      ],
      hint: 'Raise up copies the top of the model into the land. Press down copies its underside, like a mould.',
    },
    join: {
      type: 'enum',
      default: 'raise',
      label: 'Join',
      options: Object.entries(STAMP_JOINS).map(([value, label]) => ({ value, label })),
      hint: 'Raise: the stamp only adds. Carve: it only digs. Replace: the land inside it becomes the stamp.',
    },
    blend: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Edge blend', hint: '0 = a hard edge, 1 = it melts softly into the land.' },
    landWidth: { type: 'number', default: 0, min: 0, max: 1e7, softMax: 1000, step: 0.1, label: 'Land width', advanced: true, hint: 'For a model drawn to scale: how many of its units the land is wide. It then stands where the model itself is (Size and Height offset are not used). 0 = off.' },
    landHeight: { type: 'number', default: 1, min: 1e-6, max: 1e7, softMax: 1000, step: 0.1, label: 'Land height', advanced: true, hint: 'With Land width: how many of the model\'s units go from the lowest ground to the highest peak.', visibleIf: (p) => (p.landWidth as number) > 0 },
    zeroLevel: { type: 'number', default: 0, min: -0.3, max: 1.6, step: 0.01, label: 'Zero level', advanced: true, hint: 'With Land width: the land height where the model\'s height 0 sits, such as the sea level.', visibleIf: (p) => (p.landWidth as number) > 0 },
  },
  summary: (p, wired) => {
    const what = wired?.has('model') ? 'Your model' : 'A rock';
    const into = wired?.has('terrain') ? 'your land' : 'flat land';
    const how = p.join === 'carve' ? 'carved into' : p.join === 'replace' ? 'set into' : p.from === 'press' ? 'pressed into' : 'raised from';
    return `${what} ${how} ${into} · ${(p.landWidth as number) > 0 ? 'to scale' : `size ${p.size}`}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const land = ctx.in.terrain ?? null;
    const size = land ? land.size : Math.min(1024, ctx.gpu.device.limits.maxTextureDimension2D);
    const model = (ctx.in.model as ModelValue | undefined) ?? defaultModel();
    const side = p.from === 'press' ? 'bottom' : 'top';
    // an empty model has nothing to draw: the stamp stays clear and the land comes out as it came in
    const exact = p.landWidth > 0 ? { width: p.landWidth as number, height: p.landHeight as number, zero: p.zeroLevel as number } : undefined;
    const place = stampPlacement(model.parts, { x: p.x, z: p.z, turn: p.turn, size: p.size, heightOffset: p.heightOffset, side, exact }) ?? { matrices: [], lo: 0, hi: 1, footprint: { u0: 0, v0: 0, u1: 0, v1: 0 } };
    const stamp = renderStamp(ctx.gpu, model, place, side, size);
    const terrain = stampTerrain(ctx.gpu, land, stamp, { size, join: p.join, blend: p.blend, flatHeight: FLAT_LAND });
    ctx.gpu.recycle(stamp);
    return withPreview(ctx, terrain);
  },
});
