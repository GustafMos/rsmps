import { defineNode } from '../../define';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { surfaceTriangles, type SurfaceTris } from '../../lib/scatter-surface';
import { decalMesh, MAX_CARDS, scatterCards } from '../../lib/surface-picture';
import type { ImageValue, ModelPart, ModelValue } from '../../types';

/**
 * Picture on Surface: a flat picture stuck onto a 3D model (one sticker) or many small picture cards scattered over it.
 * Pure CPU maths in lib/surface-picture.ts. Outputs ONLY the stickers as a model (wire it into the same 3D Scene as the surface)
 * and a picture of surface + stickers. Cached by (surface, picture, settings).
 */
interface Cached { picture: ImageValue; key: string; part: ModelPart | null }
const cache = new WeakMap<ModelValue, Cached>();
const tris = new WeakMap<ModelValue, SurfaceTris>();

const SIM = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

export default defineNode({
  id: 'picture-on-surface',
  title: 'Picture on Surface',
  category: 'generate',
  description: 'Sticks a picture onto a 3D model like a sticker, label or logo, or scatters many small copies of the picture over it. Transparent parts of the picture stay see-through.',
  keywords: ['sticker', 'decal', 'label', 'logo', 'tattoo', 'print', 'project', 'picture on 3d', 'wrap', 'scatter pictures', 'texture', 'stamp'],
  guide: {
    does: 'Puts a picture onto the surface of a 3D model: one sticker where you choose, or many small picture cards scattered over it (stars on a donut, a logo on a can).',
    steps: [
      'Wire the 3D Model output of your model (for example a 3D Object) into Surface.',
      'Wire a picture into Picture. Use a picture with a see-through background (a Text or Shape) so only the shape sticks.',
      'Place = One sticker: move Around and Up-down to choose the spot, then Size and Turn.',
      'Place = Scatter many: set How many, Size and Seed. Only on top keeps cards on the upward facing parts.',
      'Wire this node\'s 3D Model output into the same 3D Scene as the surface, so both are drawn together.',
    ],
    needs: [
      { input: 'surface', hint: 'Wire a 3D Model in (for example a 3D Object\'s 3D Model output).' },
      { input: 'picture', hint: 'Wire a picture in.' },
    ],
    seeAlso: ['scatter-surface', 'object-3d', 'scene-3d'],
  },
  inputs: {
    surface: { type: 'model', required: true, label: 'Surface' },
    picture: { type: 'image', required: true, label: 'Picture' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['place', 'around', 'height', 'size'],
  params: {
    place: {
      type: 'enum',
      default: 'one',
      label: 'Place',
      options: [
        { value: 'one', label: 'One sticker' },
        { value: 'many', label: 'Scatter many' },
      ],
    },
    around: { type: 'number', default: 0, min: 0, max: 1, step: 0.005, label: 'Around', hint: 'Walks around the model once. 0 = the side facing the front.', visibleIf: (q) => q.place !== 'many' },
    height: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.005, label: 'Up-down', hint: '0 = bottom, 1 = top.', visibleIf: (q) => q.place !== 'many' },
    size: { type: 'number', default: 0.4, min: 0.01, max: 2, step: 0.01, label: 'Size', hint: 'One sticker: its width as part of the model\'s size. Many: 1 = each card is about a 20th of it.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, label: 'Turn', unit: 'deg', visibleIf: (q) => q.place !== 'many' },
    count: { type: 'number', default: 60, min: 1, max: MAX_CARDS, step: 1, integer: true, scrubSpan: 500, label: 'How many', visibleIf: (q) => q.place === 'many' },
    sizeVariety: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Size variety', visibleIf: (q) => q.place === 'many' },
    onlyOnTop: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Only on top', hint: '0 = everywhere. 1 = only where the surface faces straight up.', visibleIf: (q) => q.place === 'many' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', visibleIf: (q) => q.place === 'many' },
  },
  summary: (p, wired) => {
    if (!wired?.has('surface')) return 'Wire a 3D Model into Surface';
    if (!wired?.has('picture')) return 'Wire a picture in';
    return p.place === 'many' ? `${Number(p.count).toLocaleString('en-US')} picture cards on the surface` : 'One sticker on the surface';
  },
  async render(ctx) {
    const surface: ModelValue = ctx.in.surface;
    const picture: ImageValue = ctx.in.picture;
    const p = ctx.params;
    const key = JSON.stringify([p.place, p.around, p.height, p.size, p.turn, p.count, p.sizeVariety, p.onlyOnTop, p.seed]);
    let hit = cache.get(surface);
    if (!hit || hit.key !== key || hit.picture !== picture) {
      let st = tris.get(surface);
      if (!st) tris.set(surface, (st = surfaceTriangles(surface.parts)));
      const aspect = picture.width / Math.max(1, picture.height);
      const mesh = p.place === 'many'
        ? scatterCards(st, { count: p.count, size: p.size, sizeVariety: p.sizeVariety, onlyOnTop: p.onlyOnTop, seed: p.seed, aspect }, picture)
        : decalMesh(st, { around: p.around, height: p.height, size: p.size, turn: p.turn, aspect }, picture).mesh;
      hit = { picture, key, part: mesh ? { mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } } : null };
      cache.set(surface, hit);
    }
    const model = modelValue(hit.part ? [hit.part] : []);
    const image = ctx.wants('image')
      ? await renderModelParts(ctx, SIM, ctx.canvas, ctx.in.camera ?? null, [...surface.parts, ...model.parts])
      : null;
    return { model, image };
  },
});
