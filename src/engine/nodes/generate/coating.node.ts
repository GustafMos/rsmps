import { defineNode } from '../../define';
import { rgba } from '../../lib/gen-common';
import { applyCameraLight } from '../../lib/gen-3d';
import { coatModel, type CoatingParams, type CoatingResult } from '../../lib/coating';
import { MeshCache } from '../../lib/mesh-ops';
import { frameFor, partsKey, type UpMode } from '../../lib/model-frame';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';
import type { ModelPart } from '../../types';

/**
 * Coating: a thick soft layer over the top of a 3D model with a wavy edge and drips (icing, snow, glaze, chocolate). The geometry is
 * lib/coating.ts (pure CPU). The `model` output is the coat alone, so it can have its own colour or Material; with "Top is: The
 * model's top" it is built in the model's own space and turns with it (lib/model-frame.ts), otherwise in world space. The
 * `image` shows the model and the coat drawn together. Only what is wired in matters.
 */
const DRAW = { lightAzimuth: -35, lightElevation: 40, ambient: 0.35, specular: 0.35, gloss: 32, cel: false, celSteps: 3, cameraType: 'perspective', fov: 30, x: 0.5, y: 0.5, scale: 0.8 };

const meshCache = new WeakMap<CoatingResult, { ck: string; mesh: ParsedModel }>();
const cache = new MeshCache<CoatingResult>(4);

/** The coat on these parts. It depends on the meshes, their matrices and the settings only, not on which ModelValue carries them. */
function coated(parts: readonly ModelPart[], p: CoatingParams): CoatingResult {
  const on = partsKey(parts);
  if (!on.mesh) return coatModel(parts, p);
  return cache.get(on.mesh, `${on.key}|${JSON.stringify(p)}`, () => coatModel(parts, p));
}

const howFarWords = (f: number) => (f <= 0.15 ? 'just the top' : f <= 0.4 ? 'the top third' : f <= 0.62 ? 'the top half' : f <= 0.85 ? 'most of it' : 'all of it');

export default defineNode({
  id: 'coating',
  title: 'Coating',
  category: 'generate',
  description: 'Covers the top of any 3D model with a thick, soft layer that has a wavy edge and drips: icing on a donut, chocolate on a cake, snow on a rock, glaze on a cookie. The layer is its own 3D Model, so it can have its own color or Material.',
  keywords: ['icing', 'frosting', 'glaze', 'coating', 'chocolate', 'snow', 'drip', 'drips', 'cover', 'layer', 'shell', 'donut', 'cake', 'cream', 'syrup'],
  guide: {
    does: 'Covers the top of a 3D model with a thick soft layer that has a wavy edge and drips, like icing on a donut or snow on a rock.',
    steps: [
      'Wire the 3D Model output of a 3D Object or 3D Modeler into 3D Model.',
      'Set Color (or wire a Material to give the layer its own look). How far down, Thickness, Wavy edge and Drips shape it; Seed gives a different random edge. The layer turns with the model; set Top is to Straight up for snow.',
      'Wire this node’s 3D Model output into the same 3D Scene as the model you coated, so the two are drawn together.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in (from a 3D Object or 3D Modeler).' }],
    seeAlso: ['object-3d', 'modeler-3d', 'scene-3d', 'material'],
  },
  inputs: {
    model: { type: 'model', label: '3D Model', required: true },
    material: { type: 'material', label: 'Material' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } },
  previewOutput: 'image',
  params: {
    color: { type: 'color', default: [0.949, 0.608, 0.753, 1], label: 'Color', hint: 'The color of the layer. Ignored when a Material is wired in.' },
    howFar: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'How far down', hint: '0 = just a cap on the very top, 1 = covers everything.' },
    thickness: { type: 'number', default: 0.04, min: 0.005, max: 0.2, step: 0.001, label: 'Thickness', hint: 'How thick the layer is, as a fraction of the model’s size.' },
    wavy: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Wavy edge', hint: '0 = a straight line round the model, 1 = a very wobbly edge.' },
    drips: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Drips', hint: '0 = none. Higher gives more and longer drips hanging below the edge.' },
    seed: { type: 'number', default: 1, min: 0, max: 999, step: 1, integer: true, label: 'Seed', hint: 'A different number gives a different random edge and drips.' },
    up: {
      type: 'enum',
      default: 'model',
      label: 'Top is',
      options: [
        { value: 'model', label: 'The model\u2019s top' },
        { value: 'world', label: 'Straight up' },
      ],
      hint: 'The model\u2019s top turns with the model (icing on a donut). Straight up always faces up in the scene (snow on a rock).',
    },
    roundness: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, advanced: true, label: 'Edge roundness', hint: 'How puffy and round the thick edge is.' },
    detail: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, advanced: true, label: 'Detail', hint: 'How finely the surface is divided first. Higher is smoother but slower.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('model')) return 'Wire a 3D Model in';
    const n = Math.round(Math.min(1, Math.max(0, p.drips)) * 12);
    return `Coating ${howFarWords(p.howFar)} · ${n === 0 ? 'no drips' : n === 1 ? '1 drip' : `${n} drips`}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.model;
    const { frame, local } = frameFor(src.parts, p.up as UpMode);
    const res = coated(local, { howFar: p.howFar, thickness: p.thickness, wavy: p.wavy, drips: p.drips, seed: p.seed, roundness: p.roundness, detail: p.detail });
    const parts: ModelPart[] = [];
    if (res.mesh) {
      const mat = ctx.in.material ?? null;
      const c = mat ? ([1, 1, 1, 1] as [number, number, number, number]) : rgba(p.color); // a wired Material brings its own color
      const ck = `${c.join(',')}`;
      let made = meshCache.get(res);
      if (!made || made.ck !== ck) {
        made = { ck, mesh: { ...res.mesh, materials: [{ ...res.mesh.materials[0], baseColor: c }] } };
        meshCache.set(res, made);
      }
      parts.push({ mesh: made.mesh, matrix: frame, shading: 'smooth', material: mat, tint: mat ? { mode: 'model', color: [1, 1, 1, 1] } : { mode: 'override', color: c } });
    }
    const draw = applyCameraLight({ ...DRAW }, ctx.in.camera);
    const image = await renderModelParts(ctx, draw, ctx.canvas, ctx.in.camera, [...src.parts, ...parts]);
    return { model: modelValue(parts), image };
  },
});
