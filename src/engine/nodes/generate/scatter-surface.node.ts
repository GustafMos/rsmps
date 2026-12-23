import { defineNode } from '../../define';
import { meshId, MeshCache } from '../../lib/mesh-ops';
import { frameFor, partsKey, type UpMode } from '../../lib/model-frame';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { MAX_SCATTER_COPIES, maskOnSurface, scatterOnSurface, sprinkleThing, surfaceTriangles, thingsFromModel, type Lie, type ScatterParams, type SurfaceTris, type Thing } from '../../lib/scatter-surface';
import type { ParsedModel } from '../../lib/gen-model';
import type { PictureData } from '../../lib/surface-reach';
import type { ImageValue, ModelValue, ModelPart, NodeGpu, PaletteValue, SurfaceMaskValue } from '../../types';

/**
 * Scatter on Surface: copies of a small 3D thing placed on the surface of another 3D model (sprinkles on icing, pebbles on a rock).
 * Pure CPU maths in lib/scatter-surface.ts. Outputs the copies as ONE merged model (wire it into the same 3D Scene as the surface)
 * and a picture of the surface plus the copies. With "Top is: The model's top" the copies are placed in the surface's own space and
 * turn with it (lib/model-frame.ts), otherwise in world space. Results are cached by (surface meshes and their matrices in that
 * space, thing, palette, settings), so a turning surface does not place them again.
 */
interface Built { model: ParsedModel | null; placed: number; wanted: number }
const cache = new MeshCache<Built>(2); // few: one result can be 2M triangles
const tris = new MeshCache<SurfaceTris>(2);
const things = new WeakMap<ModelValue, Thing[]>();
let sprinkle: Thing | null = null;
const pictures = new WeakMap<ImageValue, Promise<PictureData>>();
const PICTURE_SIDE = 512;

/** A painted mask's picture on the processor, at most 512 a side; read back once per picture. */
function pictureData(gpu: NodeGpu, image: ImageValue): Promise<PictureData> {
  let p = pictures.get(image);
  if (!p) {
    p = (async () => {
      let from = image;
      const long = Math.max(image.width, image.height);
      if (long > PICTURE_SIDE) {
        from = gpu.pass({
          label: 'scatter mask picture',
          size: { width: Math.max(1, Math.round((image.width * PICTURE_SIDE) / long)), height: Math.max(1, Math.round((image.height * PICTURE_SIDE) / long)), unit: 1 },
          textures: { src: image },
          wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
        });
      }
      const data = await gpu.read(from);
      const out = { data: new Uint8Array(data), width: from.width, height: from.height };
      if (from !== image) gpu.recycle(from);
      return out;
    })();
    pictures.set(image, p);
    p.catch(() => pictures.delete(image));
  }
  return p;
}

/** A surface mask with its painted pictures read back, ready to be asked point by point. */
interface Where { mask: SurfaceMaskValue; pictures: (PictureData | undefined)[]; placed: readonly ModelPart[] }

/** What a placement depends on because of the mask: its rules, its pictures and where the parts really stand (size and up). */
const whereKey = (w: Where): string =>
  JSON.stringify([
    w.mask.terms.map(({ picture: _picture, ...t }) => t),
    w.pictures.map((p) => (p ? meshId(p) : 0)),
    w.placed.map((q) => q.matrix.map((v) => Math.round(v * 1e4))),
  ]);

const SIM = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

/** The merged copies on these surface parts (in the parts' space), or null when there is nothing to place. */
function build(surface: readonly ModelPart[], thingIn: readonly ModelValue[], palette: PaletteValue | null, sp: ScatterParams, where: Where | null): Built {
  const on = partsKey(surface);
  const none = { model: null, placed: 0, wanted: 0 };
  if (!on.mesh) return none;
  const mesh = on.mesh;
  const key = `${on.key}|${JSON.stringify(sp)}|${thingIn.map(meshId).join(',')}|${palette ? meshId(palette) : 0}|${where ? whereKey(where) : ''}`;
  return cache.get(mesh, key, () => {
    const st = tris.get(mesh, on.key, () => surfaceTriangles(surface));
    let thing: Thing | Thing[][] | null;
    if (thingIn.length) {
      for (const m of thingIn) if (!things.has(m)) things.set(m, thingsFromModel(m));
      const wires = thingIn.map((m) => things.get(m) ?? []).filter((w) => w.length);
      thing = wires.length ? wires : null;
    } else thing = sprinkle ??= sprinkleThing();
    if (!thing || st.count === 0) return none;
    const mask = where ? maskOnSurface(surface, where.placed, where.mask, where.pictures) : undefined;
    const r = scatterOnSurface(st, thing, palette, sp, mask);
    return { model: r.model, placed: r.placed, wanted: Math.min(sp.count, MAX_SCATTER_COPIES) };
  });
}

export default defineNode({
  id: 'scatter-surface',
  title: 'Scatter on Surface',
  category: 'generate',
  description: 'Puts many copies of a small 3D object onto the surface of a 3D model: sprinkles on icing, pebbles on a rock, flowers on a hill. Wire several objects to mix them, or a Tree with Variants for different trees. Without your own object it scatters tiny colorful sprinkles. Where takes a Wear Mask or a painted mask: copies grow only where it is white.',
  keywords: ['scatter', 'sprinkles', 'surface', 'instances', 'distribute', 'populate', 'copies', 'grass', 'pebbles', 'donut', 'moss', 'ivy', 'mushrooms', 'barnacles'],
  guide: {
    does: 'Covers the surface of a 3D model with many small copies of a thing, like sprinkles on a donut.',
    steps: [
      'Wire the 3D Model output of your model (for example a 3D Object) into Surface.',
      'Optional: wire your own 3D object (or several, mixed at random) into Things to scatter. A Palette in Colors picks the colors.',
      'Optional: wire a Wear Mask or a painted mask into Where: copies grow only where it is white (moss in corners, barnacles near the ground).',
      'Change How many, Size, Lie flat / Stand up, and Only on top (1 = only the upward facing parts). Seed gives a different random layout. The copies turn with the surface; Top is, under advanced, can keep the top facing straight up. Wire this node\'s 3D Model output into the same 3D Scene as the surface, so both are drawn together.',
    ],
    needs: [{ input: 'surface', hint: 'Wire a 3D Model in (for example a 3D Object\'s 3D Model output).' }],
    seeAlso: ['object-3d', 'array-3d', 'scene-3d'],
  },
  inputs: {
    surface: { type: 'model', required: true, label: 'Surface' },
    thing: { type: 'model', label: 'Things to scatter', multi: true, addLabel: '+ add thing' },
    colors: { type: 'palette', label: 'Colors' },
    where: { type: 'surface', label: 'Where' },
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
    return `${Number(p.count).toLocaleString('en-US')} ${mine} ${wired.has('where') ? 'where the mask is white' : 'on the surface'}`;
  },
  async render(ctx) {
    const surface: ModelValue = ctx.in.surface;
    const p = ctx.params;
    const sp: ScatterParams = { count: p.count, size: p.size, sizeVariety: p.sizeVariety, lie: p.lie as Lie, onlyOnTop: p.onlyOnTop, spacing: p.spacing, seed: p.seed, sink: p.sink, turnVariety: p.turnVariety };
    const { frame, local } = frameFor(surface.parts, p.up as UpMode);
    const mask = ctx.in.where as SurfaceMaskValue | null;
    let where: Where | null = null;
    if (mask?.terms.length) {
      const read = [];
      for (const t of mask.terms) read.push(t.picture ? await pictureData(ctx.gpu, t.picture) : undefined);
      where = { mask, pictures: read, placed: surface.parts };
    }
    const built = build(local, (ctx.in.thing ?? []).filter((m) => m && m.kind === 'model'), ctx.in.colors ?? null, sp, where);
    const copies = built.model;
    if (where && built.placed < built.wanted * 0.8) {
      ctx.note(built.placed ? `Only ${built.placed.toLocaleString('en-US')} of ${built.wanted.toLocaleString('en-US')} copies fit where the mask is white. Raise its Strength or Width.` : 'The mask leaves no room for copies. Raise its Strength or Width.');
    }
    const model = modelValue(copies ? [{ mesh: copies, matrix: frame, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }] : []);
    const image = ctx.wants('image')
      ? await renderModelParts(ctx, SIM, ctx.canvas, ctx.in.camera ?? null, [...surface.parts, ...model.parts])
      : null;
    return { model, image };
  },
});
