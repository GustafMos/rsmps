import { defineNode } from '../../define';
import { meshId, MeshCache } from '../../lib/mesh-ops';
import { frameFor, partsKey, type UpMode } from '../../lib/model-frame';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { MAX_SCATTER_COPIES, scatterOnSurface, sprinkleThing, surfaceTriangles, thingsFromModel, type Lie, type ScatterParams, type SurfaceTris, type Thing } from '../../lib/scatter-surface';
import type { ParsedModel } from '../../lib/gen-model';
import type { ModelValue, ModelPart, PaletteValue } from '../../types';

/**
 * Scatter on Surface: copies of a small 3D thing placed on the surface of another 3D model (sprinkles on icing, pebbles on a rock).
 * Pure CPU maths in lib/scatter-surface.ts. Outputs the copies as ONE merged model (wire it into the same 3D Scene as the surface)
 * and a picture of the surface plus the copies. With "Top is: The model's top" the copies are placed in the surface's own space and
 * turn with it (lib/model-frame.ts), otherwise in world space. Results are cached by (surface meshes and their matrices in that
 * space, thing, palette, settings), so a turning surface does not place them again.
 */
const cache = new MeshCache<ParsedModel | null>(2); // few: one result can be 2M triangles
const tris = new MeshCache<SurfaceTris>(2);
const things = new WeakMap<ModelValue, Thing[]>();
let sprinkle: Thing | null = null;

const SIM = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

/** The merged copies on these surface parts (in the parts' space), or null when there is nothing to place. */
function build(surface: readonly ModelPart[], thingIn: readonly ModelValue[], palette: PaletteValue | null, sp: ScatterParams): ParsedModel | null {
  const on = partsKey(surface);
  if (!on.mesh) return null;
  const mesh = on.mesh;
  const key = `${on.key}|${JSON.stringify(sp)}|${thingIn.map(meshId).join(',')}|${palette ? meshId(palette) : 0}`;
  return cache.get(mesh, key, () => {
    const st = tris.get(mesh, on.key, () => surfaceTriangles(surface));
    let thing: Thing | Thing[][] | null;
    if (thingIn.length) {
      for (const m of thingIn) if (!things.has(m)) things.set(m, thingsFromModel(m));
      const wires = thingIn.map((m) => things.get(m) ?? []).filter((w) => w.length);
      thing = wires.length ? wires : null;
    } else thing = sprinkle ??= sprinkleThing();
    return thing && st.count > 0 ? scatterOnSurface(st, thing, palette, sp).model : null;
  });
}

export default defineNode({
  id: 'scatter-surface',
  title: 'Scatter on Surface',
  category: 'generate',
  description: 'Puts many copies of a small 3D object onto the surface of a 3D model: sprinkles on icing, pebbles on a rock, flowers on a hill. Wire several objects to mix them, or a Tree with Variants for different trees. Without your own object it scatters tiny colorful sprinkles.',
  keywords: ['scatter', 'sprinkles', 'surface', 'instances', 'distribute', 'populate', 'copies', 'grass', 'pebbles', 'donut'],
  guide: {
    does: 'Covers the surface of a 3D model with many small copies of a thing, like sprinkles on a donut.',
    steps: [
      'Wire the 3D Model output of your model (for example a 3D Object) into Surface.',
      'Optional: wire your own small 3D object into Things to scatter. Without one you get colorful sprinkles. Wire a Palette into Colors to pick the colors.',
      'Wire several things to mix them (for example trees and rocks): each copy picks one at random. A Tree with Variants gives a different tree on each copy.',
      'Change How many, Size, Lie flat / Stand up, and Only on top (1 = only the upward facing parts). Seed gives a different random layout. The copies turn with the surface; Top is, under advanced, can keep the top facing straight up. Wire this node\'s 3D Model output into the same 3D Scene as the surface, so both are drawn together.',
    ],
    needs: [{ input: 'surface', hint: 'Wire a 3D Model in (for example a 3D Object\'s 3D Model output).' }],
    seeAlso: ['object-3d', 'array-3d', 'scene-3d'],
  },
  inputs: {
    surface: { type: 'model', required: true, label: 'Surface' },
    thing: { type: 'model', label: 'Things to scatter', multi: true, addLabel: '+ add thing' },
    colors: { type: 'palette', label: 'Colors' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['count', 'size', 'lie', 'onlyOnTop'],
  params: {
    count: { type: 'number', default: 400, min: 1, max: MAX_SCATTER_COPIES, step: 1, integer: true, scrubSpan: 2000, label: 'How many' },
    size: { type: 'number', default: 1, min: 0.1, max: 5, step: 0.05, label: 'Size', hint: '1 = each copy is about a 25th of the surface\'s size.' },
    sizeVariety: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Size variety' },
    lie: {
      type: 'enum',
      default: 'flat',
      label: 'How they sit',
      options: [
        { value: 'flat', label: 'Lie flat' },
        { value: 'stand', label: 'Stand up' },
        { value: 'any', label: 'Any way' },
      ],
    },
    onlyOnTop: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Only on top', hint: '0 = everywhere. 1 = only where the surface faces straight up.' },
    spacing: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Spacing', hint: 'Keeps copies apart so they do not overlap. If there is no room, fewer are placed.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
    sink: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Sink in', advanced: true, hint: 'Pushes copies into the surface (positive) or lifts them off it (negative).' },
    turnVariety: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Turn variety', advanced: true, hint: 'How much each copy tilts away from sitting neatly.' },
    up: {
      type: 'enum',
      default: 'model',
      label: 'Top is',
      advanced: true,
      options: [
        { value: 'model', label: 'The model\u2019s top' },
        { value: 'world', label: 'Straight up' },
      ],
      hint: 'The model\u2019s top turns with the model (icing on a donut). Straight up always faces up in the scene (snow on a rock).',
    },
  },
  summary: (p, wired) => {
    if (!wired?.has('surface')) return 'Wire a 3D Model into Surface';
    const mine = wired.has('thing') ? 'copies' : 'sprinkles';
    return `${Number(p.count).toLocaleString('en-US')} ${mine} on the surface`;
  },
  async render(ctx) {
    const surface: ModelValue = ctx.in.surface;
    const p = ctx.params;
    const sp: ScatterParams = { count: p.count, size: p.size, sizeVariety: p.sizeVariety, lie: p.lie as Lie, onlyOnTop: p.onlyOnTop, spacing: p.spacing, seed: p.seed, sink: p.sink, turnVariety: p.turnVariety };
    const { frame, local } = frameFor(surface.parts, p.up as UpMode);
    const copies = build(local, (ctx.in.thing ?? []).filter((m) => m && m.kind === 'model'), ctx.in.colors ?? null, sp);
    const model = modelValue(copies ? [{ mesh: copies, matrix: frame, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] : []);
    const image = ctx.wants('image')
      ? await renderModelParts(ctx, SIM, ctx.canvas, ctx.in.camera ?? null, [...surface.parts, ...model.parts])
      : null;
    return { model, image };
  },
});
