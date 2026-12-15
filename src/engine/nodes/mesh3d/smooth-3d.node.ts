import { defineNode } from '../../define';
import { drawModelParts, MODEL_TOOL_INPUTS, MODEL_TOOL_OUTPUTS, NEEDS_MODEL, partsOf } from '../../lib/mesh-tool-draw';
import { MAX_SMOOTH_TRIANGLES, MeshCache, subdivideModel, type SmoothResult } from '../../lib/mesh-ops';
import { modelValue } from '../../lib/model-value';
import type { ModelPart } from '../../types';

/** Results by input mesh and settings: a still graph never rebuilds a mesh. */
const cache = new MeshCache<SmoothResult>();

/**
 * Smooth 3D: rounds off a real 3D Model by cutting every triangle into 4 (Loop subdivision) and letting the points settle.
 * Points that sit in the same spot are treated as one (welded), so the surface never cracks at a seam; open borders stay put.
 * Each part keeps its own matrix, uv, colour and per-material groups. Rigs / animations are dropped (the shape no longer matches them).
 * LIMIT: stops before 1,500,000 triangles per part.
 */
export default defineNode({
  id: 'smooth-3d',
  title: 'Smooth 3D',
  category: 'generate',
  description: 'Rounds off a 3D Model and gives it more detail, so blocky shapes look soft. For 3D Models; for Solids use Bevel 3D. Stops at 1.5 million triangles.',
  keywords: ['3d', 'smooth', 'subdivide', 'subdivision', 'soften', 'round', 'smoother', 'high poly', 'detail', 'model', 'mesh'],
  guide: {
    does: 'Rounds off a 3D Model: it cuts every triangle into four and softens the shape, so blocky meshes look smooth.',
    steps: [
      'Wire a 3D Model into this node (the 3D Model output of a 3D Object, 3D Modeler or a loaded file).',
      'Raise Smoothness to round it more. Each step makes four times as many triangles; it stops at 1.5 million.',
      'Set Shading to Flat if you want the little facets to show.',
      'Wire the 3D Model output on, for example into Noise Deform 3D or a 3D Scene.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in.' }],
    seeAlso: ['lumpy-3d', 'modeler-3d', 'object-3d', 'scene-3d'],
  },
  inputs: MODEL_TOOL_INPUTS,
  outputs: MODEL_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    levels: { type: 'number', default: 1, min: 1, max: 3, step: 1, integer: true, label: 'Smoothness', hint: 'How many times it is smoothed. Each step makes 4 times as many triangles.' },
    shading: {
      type: 'enum',
      default: 'smooth',
      label: 'Shading',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'flat', label: 'Flat' },
      ],
      hint: 'Smooth hides the facets; Flat shows each little triangle.',
    },
  },
  summary: (p, wired) =>
    wired && !wired.has('model')
      ? NEEDS_MODEL
      : `Smoothing ${p.levels} ${p.levels === 1 ? 'step' : 'steps'} · ${4 ** p.levels}x the triangles (up to ${MAX_SMOOTH_TRIANGLES.toLocaleString('en-US')})`,
  async render(ctx) {
    const parts: ModelPart[] = partsOf(ctx.in.model).map((part) => {
      const r = cache.get(part.mesh, String(ctx.params.levels), () => subdivideModel(part.mesh, ctx.params.levels));
      return { ...part, mesh: r.model, lod: undefined, shading: ctx.params.shading === 'flat' ? 'flat' : 'smooth' };
    });
    const image = ctx.wants('image') ? await drawModelParts(ctx, parts) : null;
    return { model: modelValue(parts), image };
  },
});
