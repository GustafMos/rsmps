import { defineNode } from '../../define';
import { buildPlant, cutPlant, growPlant, Surface, type BuiltPlant, type GrowSettings, type LookSettings } from '../../lib/climbing-plant';
import { rgba } from '../../lib/gen-common';
import type { ParsedModel } from '../../lib/gen-model';
import { PHYS_DEFAULTS } from '../../lib/gen-physical';
import { toParsedModel } from '../../lib/mesh-edit';
import { meshId, MeshCache } from '../../lib/mesh-ops';
import { frameFor, IDENTITY, partsKey, type UpMode } from '../../lib/model-frame';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { buildRecipe } from '../../lib/recipe';
import { maskOnSurface, surfaceTriangles, thingFromModel, type Thing } from '../../lib/scatter-surface';
import type { PictureData } from '../../lib/surface-reach';
import type { ImageValue, MaterialValue, ModelPart, ModelValue, NodeGpu, SurfaceMaskValue } from '../../types';
import { EXAMPLE_RECIPE } from './wear-mask.node';

/**
 * Climbing Plant: ivy that creeps over another 3D model. The growing is lib/climbing-plant.ts. The plant is grown once per surface and
 * settings (cached); Growth only cuts it. With nothing wired into "Climbs on" it grows on Wear Mask's example block, so it shows at once.
 */

interface Cached {
  built: BuiltPlant;
  /** The last Growth and the meshes made for it (the same objects while nothing changes, so renderers keep what they made). */
  growth: number;
  meshes: { stems: ParsedModel; leaves: ParsedModel } | null;
}
const cache = new MeshCache<Cached>(3);
const surfaces = new MeshCache<Surface>(2);
const things = new WeakMap<ModelValue, Thing | null>();
const pictures = new WeakMap<ImageValue, Promise<PictureData>>();

let example: Promise<ModelPart> | null = null;
const exampleBlock = (): Promise<ModelPart> =>
  (example ??= buildRecipe(EXAMPLE_RECIPE)
    .then((r): ModelPart => ({ mesh: toParsedModel(r.mesh, { smooth: 0, flat: true }), matrix: IDENTITY, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }))
    .catch((e) => {
      example = null;
      throw e;
    }));

/** A painted mask's picture on the processor, at most 512 a side; read back once per picture. */
function pictureData(gpu: NodeGpu, image: ImageValue): Promise<PictureData> {
  let p = pictures.get(image);
  if (!p) {
    p = (async () => {
      let from = image;
      const long = Math.max(image.width, image.height);
      if (long > 512) {
        from = gpu.pass({
          label: 'climbing plant mask picture',
          size: { width: Math.max(1, Math.round((image.width * 512) / long)), height: Math.max(1, Math.round((image.height * 512) / long)), unit: 1 },
          textures: { src: image },
          wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
        });
      }
      const out = { data: new Uint8Array(await gpu.read(from)), width: from.width, height: from.height };
      if (from !== image) gpu.recycle(from);
      return out;
    })();
    pictures.set(image, p);
    p.catch(() => pictures.delete(image));
  }
  return p;
}

/** A part's matrix seen from inside `f` (a turn, one scale and a move, as frameFor gives). */
function intoFrame(f: readonly number[], m: readonly number[]): number[] {
  const k = 1 / (f[0] * f[0] + f[1] * f[1] + f[2] * f[2] || 1);
  const out = IDENTITY.slice();
  for (let c = 0; c < 4; c++) {
    const v = c === 3 ? [m[12] - f[12], m[13] - f[13], m[14] - f[14]] : [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
    for (let row = 0; row < 3; row++) out[c * 4 + row] = (f[row * 4] * v[0] + f[row * 4 + 1] * v[1] + f[row * 4 + 2] * v[2]) * k;
  }
  return out;
}

/** A physical material that takes its colour from the mesh. `light` lets a little light through, as a thin leaf does. */
const material = (roughness: number, specular: number, light: number): MaterialValue => ({
  kind: 'material',
  model: 'physical',
  phys: { ...PHYS_DEFAULTS, specularLevel: specular, subsurface: light, subsurfaceRadius: [0.6, 1, 0.15], subsurfaceScale: 0.12 },
  flags: { clay: false, triplanar: true, emission: false, rim: false, sky: true, envAmbient: false },
  base: [1, 1, 1],
  a: [roughness, 0, 0.2, 1],
  b: [1, 1, 1, 0],
  c: [0, 0, 0, 0],
  d: [0.5, 0, 0, 0],
  e: [3, 0.25, 10, 0],
  f: [3, 0.12, 1, 0],
  skyTop: [0.55, 0.7, 0.95],
  skyHorizon: [0.85, 0.88, 0.92],
  skyBottom: [0.25, 0.22, 0.2],
  maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
});
// a little waxy: smooth enough to catch the light in places
const LEAF_MATERIAL = material(0.36, 0.25, 0.12);
const STEM_MATERIAL = material(0.85, 0.25, 0);

const SIM = { lightAzimuth: -35, lightElevation: 45, ambient: 0.4, specular: 0.2, gloss: 24, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8, viewAzimuth: 28, viewElevation: 14 };

export default defineNode({
  id: 'climbing-plant',
  title: 'Climbing Plant',
  category: 'generate',
  description:
    'Ivy that creeps over a 3D model: stems start low, climb, turn round corners and over ledges, branch and carry leaves on both sides. Where takes a Wear Mask or a painted mask and keeps the plant to the white. Wire window glass into Keep off so no leaf reaches through it. Animate Growth to watch it spread. Its 3D Model output is only the plant: wire it into the same 3D Scene as the thing it climbs on.',
  keywords: ['ivy', 'vine', 'creeper', 'climber', 'climbing plant', 'overgrown', 'wall plant', 'foliage', 'leaves', 'grow', 'nature', 'ruin'],
  guide: {
    does: 'Grows ivy over a 3D model. It shows on an example block until you wire your own in.',
    steps: [
      'Add it: ivy grows on an example block. Change Plants, Reach, Leaves or Seed.',
      'Wire your model\'s 3D Model into Climbs on, and both 3D Models into one 3D Scene. Set Reach and Leaf size to fit: they are in scene units.',
      'Animate Growth from 0 to 1 to watch it spread. A Wear Mask in Where keeps it to the white places.',
    ],
    needs: [],
    seeAlso: ['scene-3d', 'wear-mask', 'scatter-surface'],
  },
  inputs: {
    surface: { type: 'model', label: 'Climbs on' },
    where: { type: 'surface', label: 'Where' },
    leaf: { type: 'model', label: 'Own leaf', advanced: true },
    keepOff: { type: 'model', label: 'Keep off', advanced: true, hint: 'Window glass or anything the ivy must not reach through.' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['growth', 'plants', 'reach', 'leafSize'],
  params: {
    growth: { type: 'number', default: 1, min: 0, max: 1, step: 0.005, label: 'Growth', aka: ['grow', 'spread'], hint: '0 = nothing yet, 1 = fully grown. Animate it: the plant spreads without changing shape.' },
    plants: { type: 'number', default: 5, min: 1, max: 40, step: 1, integer: true, label: 'Plants', hint: 'How many start from the ground. They favour the front.' },
    reach: { type: 'number', default: 1.5, min: 0.1, max: 20, softMax: 5, step: 0.05, label: 'Reach', hint: 'How far a stem gets from its root, in scene units.' },
    leaves: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Leaves', hint: 'How thick the leaves are. 0 = bare stems.' },
    leafSize: { type: 'number', default: 0.08, min: 0.01, max: 1, softMax: 0.3, step: 0.005, label: 'Leaf size', hint: 'Size of the large old leaves, in scene units.' },
    wander: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Wander', hint: 'How much the stems twist about instead of climbing straight.' },
    branching: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Branching', hint: 'How often a stem forks.' },
    leafColor: { type: 'color', default: [0.18, 0.34, 0.05, 1], label: 'Leaf color' },
    stemColor: { type: 'color', default: [0.3, 0.22, 0.13, 1], label: 'Stem color' },
    variety: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Color variety', hint: 'How much the leaves differ from one another.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another plant with the same settings.' },
    hang: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Hang', advanced: true, hint: 'Loose shoots that let go at a ledge or stick out and droop.' },
    up: {
      type: 'enum',
      default: 'model',
      label: 'Top is',
      advanced: true,
      options: [
        { value: 'model', label: 'The model\u2019s top' },
        { value: 'world', label: 'Straight up' },
      ],
      hint: 'The model\u2019s top: the plant turns with the model. Straight up: it always climbs up in the scene.',
    },
    maxTriangles: { type: 'number', default: 250_000, min: 10_000, max: 1_000_000, step: 10_000, integer: true, label: 'Triangle limit', advanced: true, hint: 'Leaves are left out to stay under it.' },
  },
  summary: (p, wired) => {
    const what = `${p.plants} ${Number(p.plants) === 1 ? 'plant' : 'plants'}${Number(p.growth) < 1 ? `, ${Math.round(Number(p.growth) * 100)}% grown` : ''}`;
    if (!wired?.has('surface')) return `${what} on an example block`;
    return `${what}${wired.has('where') ? ' where the mask is white' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const wired = (ctx.in.surface as ModelValue | null)?.parts.filter((q) => q.mesh.triangleCount > 0) ?? [];
    const surface: readonly ModelPart[] = wired.length ? wired : [await exampleBlock()];
    const { frame, local } = frameFor(surface, p.up as UpMode);
    const scale = Math.hypot(frame[0], frame[1], frame[2]) || 1;
    const settings: GrowSettings = {
      plants: p.plants, reach: p.reach / scale, leaves: p.leaves, leafSize: p.leafSize / scale,
      wander: p.wander, branching: p.branching, hang: p.hang, seed: p.seed,
    };
    const look: LookSettings = { leafColor: rgba(p.leafColor), stemColor: rgba(p.stemColor), variety: p.variety };
    const leafModel = ctx.in.leaf as ModelValue | null;
    if (leafModel && !things.has(leafModel)) things.set(leafModel, thingFromModel(leafModel));
    const own = leafModel ? (things.get(leafModel) ?? null) : null;
    const mask = ctx.in.where as SurfaceMaskValue | null;
    // Keep off, brought into the plant's own space
    const off = (ctx.in.keepOff as ModelValue | null)?.parts.filter((q) => q.mesh.triangleCount > 0) ?? [];
    const offLocal = off.map((q): ModelPart => ({ ...q, matrix: intoFrame(frame, q.matrix) }));
    const read: (PictureData | undefined)[] = [];
    for (const t of mask?.terms ?? []) read.push(t.picture ? await pictureData(ctx.gpu, t.picture) : undefined);

    let parts: ModelPart[] = [];
    const growth = Math.max(0, Math.min(1, p.growth));
    const on = partsKey(local);
    if (on.mesh && growth > 0) {
      // the mask also depends on where the parts really stand (its widths are in scene units)
      const where = mask?.terms.length
        ? JSON.stringify([mask.terms.map(({ picture: _picture, ...t }) => t), read.map((x) => (x ? meshId(x) : 0)), surface.map((q) => q.matrix.map((v) => Math.round(v * 1e4)))])
        : '';
      const key = `${on.key}|${JSON.stringify([settings, look, p.maxTriangles])}|${own ? meshId(own) : 0}|${where}|${partsKey(offLocal).key}`;
      const entry = cache.get(on.mesh, key, () => {
        const s = surfaces.get(on.mesh!, on.key, () => new Surface(surfaceTriangles(local)));
        const whiteness = mask?.terms.length ? maskOnSurface(local, surface, mask, read) : undefined;
        const keepOff = offLocal.length ? new Surface(surfaceTriangles(offLocal)) : undefined;
        const plant = growPlant(s, settings, whiteness, keepOff);
        return { built: buildPlant(plant, s, settings, look, p.maxTriangles, own, keepOff), growth: -1, meshes: null };
      });
      const { built } = entry;
      if (!entry.meshes || entry.growth !== growth) {
        const cut = cutPlant(built, growth);
        // the same triangles at every Growth, so one GPU buffer is rewritten
        const id = `${ctx.path}:climb:${meshId(built)}`;
        entry.meshes = { stems: { ...cut.stems, liveKey: `${id}:stems` }, leaves: { ...cut.leaves, liveKey: `${id}:leaves` } };
        entry.growth = growth;
      }
      const part = (mesh: ParsedModel, m: MaterialValue, name: string): ModelPart => ({ name, mesh, matrix: frame, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] }, material: m });
      if (entry.meshes.stems.triangleCount) parts.push(part(entry.meshes.stems, STEM_MATERIAL, 'Stems'));
      if (entry.meshes.leaves.triangleCount) parts.push(part(entry.meshes.leaves, LEAF_MATERIAL, 'Leaves'));
      if (!built.rings.length) ctx.note(mask ? 'The mask leaves no place to start. Raise its Strength or Width.' : 'Found no place to start on this model.');
      else if (built.leftOut) ctx.note(`Left out ${built.leftOut.toLocaleString('en-US')} leaves to stay under the Triangle limit. Larger leaves or fewer Plants also help.`);
    }
    const model = modelValue(parts);
    const image = ctx.wants('image') ? await renderModelParts(ctx, SIM, ctx.canvas, ctx.in.camera ?? null, [...surface, ...model.parts]) : null;
    return { model, image };
  },
});
