import { defineNode } from '../../define';
import { paintedTerm } from '../../convert-run';
import { PHYS_DEFAULTS } from '../../lib/gen-physical';
import { toParsedModel } from '../../lib/mesh-edit';
import { IDENTITY } from '../../lib/model-frame';
import { renderModelParts } from '../../lib/model-render';
import { buildRecipe } from '../../lib/recipe';
import { maskAnd, MASK_DEFAULTS } from '../../lib/surface-mask';
import type { ImageValue, MaterialValue, ModelPart, SurfaceMaskTerm, SurfaceMaskValue } from '../../types';

/**
 * Wear Mask: marks the worn, dirty or overgrown places of any model by its shape. The value is only the rules (lib/surface-mask.ts);
 * whoever receives it works it out on the model at hand. The picture shows the rules on an example block, or on the model wired into
 * "Show on", which therefore never changes the mask.
 */

type Marks = 'edges' | 'corners' | 'top' | 'low' | 'under';

const WHERE_WORDS: Record<Marks, string> = { edges: 'outer edges', corners: 'inner corners', top: 'facing up', low: 'near the ground', under: 'under ledges' };

/** Rain and ground dirt reach further than a worn edge, so the same Width means more for these two. */
export const widthOf = (where: Marks, width: number): number => (where === 'low' || where === 'under' ? width * 3 : width);

/** A block with a shelf sticking out and a step in front: it has every kind of place the marks look for. */
export const EXAMPLE_RECIPE = [
  'body = box 0.96 0.9 0.76',
  'shelf = box 1.28 0.1 1.08 | at 0 0.14 0',
  'step = box 0.56 0.22 0.36 | at 0 -0.34 -0.56',
  'body | join (shelf) | join (step)',
].join('\n');

let example: Promise<ModelPart> | null = null;
const exampleBlock = (): Promise<ModelPart> =>
  (example ??= buildRecipe(EXAMPLE_RECIPE)
    .then((r): ModelPart => ({ mesh: toParsedModel(r.mesh, { smooth: 0, flat: true }), matrix: IDENTITY, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] } }))
    .catch((e) => {
      example = null;
      throw e;
    }));

const flatMaterial = (grey: number, glow: number): MaterialValue => ({
  kind: 'material',
  model: 'physical',
  phys: { ...PHYS_DEFAULTS },
  flags: { clay: false, triplanar: true, emission: glow > 0, rim: false, sky: true, envAmbient: false },
  base: [grey, grey, grey],
  a: [0.85, 0, 0.2, 1],
  b: [1, 1, 1, glow],
  c: [0, 0, 0, 0],
  d: [0.5, 0, 0, 0],
  e: [3, 0.25, 10, 0],
  f: [3, 0.12, 1, 0],
  skyTop: [0.55, 0.7, 0.95],
  skyHorizon: [0.85, 0.88, 0.92],
  skyBottom: [0.25, 0.22, 0.2],
  maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
});

/** Grey with the marked places in white (a little glow keeps them white on the shaded sides). */
export const previewMaterial = (mask: SurfaceMaskValue): MaterialValue => ({
  ...flatMaterial(0.22, 0),
  layers: [{ material: flatMaterial(0.95, 0.35), mask, heightBlend: 0 }],
});

const SIM = { lightAzimuth: -35, lightElevation: 45, ambient: 0.4, specular: 0.2, gloss: 24, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8, viewAzimuth: 32, viewElevation: 20 };

export default defineNode({
  id: 'wear-mask',
  title: 'Wear Mask',
  category: 'generate',
  description:
    'Marks the places of a 3D model where wear, dirt or growth would be, worked out from its shape: outer edges, inner corners, faces that look up, near the ground or under ledges. It fits any model its material is put on. The picture shows it in white on an example block, or on the model wired into Show on; that wire only changes the picture, never the mask.',
  keywords: ['worn edges', 'edge wear', 'dirt', 'grime', 'cavity', 'curvature', 'pointiness', 'ambient occlusion mask', 'weathering', 'moss', 'snow', 'rust', 'dust', 'streaks', 'shape mask', 'geometry mask'],
  guide: {
    does: 'Finds the worn, dirty or mossy places of a 3D model from its shape. The picture shows them in white.',
    steps: [
      'Pick what to mark with Marks, then set Width, Strength and Breakup.',
      'Wire Surface mask into Where on a Mix Material: material B shows only in the white places.',
      'Or wire it into Where on a Scatter on Surface: copies grow only there.',
      'Show on takes a 3D Model to preview on. It changes only the picture here, not the mask.',
    ],
    needs: [],
    seeAlso: ['mix-material', 'scatter-surface', 'material'],
  },
  inputs: {
    within: { type: 'surface', label: 'Only within' },
    painted: { type: 'mask', label: 'Painted mask', advanced: true },
    model: { type: 'model', label: 'Show on' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { mask: { type: 'surface', label: 'Surface mask' }, image: { type: 'image', label: 'Image' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['where', 'width', 'strength', 'breakup'],
  params: {
    where: {
      type: 'enum',
      default: 'edges',
      label: 'Marks',
      options: [
        { value: 'edges', label: 'Outer edges' },
        { value: 'corners', label: 'Inner corners' },
        { value: 'top', label: 'Facing up' },
        { value: 'low', label: 'Near the ground' },
        { value: 'under', label: 'Under ledges' },
      ],
    },
    width: { type: 'number', default: 0.08, min: 0.005, max: 5, softMax: 0.5, step: 0.005, label: 'Width', hint: 'How far the marks reach from an edge or corner, in scene units. From the ground and under ledges they reach three times as far.', visibleIf: (p) => p.where !== 'top' },
    strength: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Strength', hint: 'How much of that reach is covered. 0 = nothing.' },
    breakup: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Breakup', aka: ['roughness', 'ragged'], hint: 'How ragged and patchy the border is.' },
    streaks: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Streaks', aka: ['drips', 'runs'], hint: 'Draws the raggedness out up and down, like runs of rain. Under ledges, from 0.5 up: separate thin runs that fade out downward.', visibleIf: (p) => p.where === 'low' || p.where === 'under' },
    breakupSize: { type: 'number', default: 0.08, min: 0.005, max: 2, softMax: 0.5, step: 0.005, label: 'Breakup size', advanced: true, hint: 'Size of the patches and ragged bits, in scene units.' },
    softness: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Softness', advanced: true, hint: 'How soft the border is.' },
    invert: { type: 'bool', default: false, label: 'Invert', advanced: true, hint: 'Marks everything except these places.' },
    seed: { type: 'number', default: 1, min: 0, max: 996, step: 1, integer: true, label: 'Seed', advanced: true, hint: 'Another pattern of breakup.' },
    up: {
      type: 'enum',
      default: 'model',
      label: 'Top is',
      advanced: true,
      options: [
        { value: 'model', label: 'The model\u2019s top' },
        { value: 'world', label: 'Straight up' },
      ],
      hint: 'The model\u2019s top turns with the model. Straight up always faces up in the scene (snow).',
      visibleIf: (p) => p.where === 'top' || p.where === 'low' || p.where === 'under',
    },
    near: { type: 'bool', default: true, label: 'Other objects too', advanced: true, hint: 'Dirt also gathers where another object in the same 3D Scene touches this one.', visibleIf: (p) => p.where === 'corners' || p.where === 'under' },
  },
  summary: (p) => {
    const where = p.where as Marks;
    const size = where === 'top' ? '' : `, ${Number(widthOf(where, Number(p.width)).toFixed(3))} wide`;
    return `${WHERE_WORDS[where]}${size}${p.invert ? ', inverted' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const where = p.where as Marks;
    const own: SurfaceMaskTerm = {
      ...MASK_DEFAULTS,
      where,
      width: widthOf(where, p.width),
      strength: p.strength,
      breakup: p.breakup,
      breakupSize: p.breakupSize,
      streaks: where === 'low' || where === 'under' ? p.streaks : 0,
      softness: p.softness,
      seed: p.seed,
      invert: p.invert,
      up: p.up as SurfaceMaskTerm['up'],
      ...((where === 'corners' || where === 'under') && p.near ? { near: true } : {}),
    };
    let mask: SurfaceMaskValue = { kind: 'surfaceMask', terms: [own] };
    const painted = ctx.in.painted;
    if (painted) mask = maskAnd(mask, { kind: 'surfaceMask', terms: [paintedTerm({ ...painted, kind: 'image' } as ImageValue)] });
    const within = ctx.in.within as SurfaceMaskValue | null;
    if (within) mask = maskAnd(mask, within);
    let image: ImageValue | null = null;
    if (ctx.wants('image')) {
      const wired = ctx.in.model?.parts.filter((q) => q.mesh.triangleCount > 0) ?? [];
      const shown = wired.length ? wired : [await exampleBlock()];
      const material = previewMaterial(mask);
      // what hangs under a ledge is seen from lower down
      image = await renderModelParts(ctx, where === 'under' ? { ...SIM, viewElevation: 4 } : SIM, ctx.canvas, ctx.in.camera ?? null, shown.map((q) => ({ ...q, material })));
    }
    return { mask, image };
  },
});
