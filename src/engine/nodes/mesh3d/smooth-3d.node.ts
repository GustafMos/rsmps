import { defineNode } from '../../define';
import { drawModelParts, MODEL_TOOL_INPUTS, MODEL_TOOL_OUTPUTS, NEEDS_MODEL, partsOf } from '../../lib/mesh-tool-draw';
import { MAX_SMOOTH_TRIANGLES, MeshCache, subdivideModel, type SmoothResult } from '../../lib/mesh-ops';
import { catmullClarkModel } from '../../lib/subdivide-model';
import { modelValue } from '../../lib/model-value';
import type { ModelPart } from '../../types';

/** Results by input mesh and settings: a still graph never rebuilds a mesh. */
const cache = new MeshCache<SmoothResult>();

/**
 * Subdivision (the subdivision surface modifier): Catmull-Clark with creases (lib/subdivide-model.ts), or Loop on the triangles
 * (lib/mesh-ops.ts, what this node did before it had a Method: old projects keep it). Points that sit in the same spot are treated
 * as one (welded), so the surface never cracks at a seam; open borders stay put. Each part keeps its own matrix, uv, colour and
 * per-material groups. Rigs / animations are dropped (the shape no longer matches them). LIMIT: stops before 1,500,000 triangles
 * per part.
 */
export default defineNode({
  id: 'smooth-3d',
  title: 'Subdivision',
  category: 'generate',
  description: 'The subdivision surface modifier: makes a 3D Model round and dense, so low poly shapes look smooth, while edges over the Crease angle stay crisp. For 3D Models; for Solids use Bevel 3D. Stops at 1.5 million triangles.',
  keywords: ['Smooth 3D', 'subd', 'subdivision surface', 'subdivision', 'subdivide', 'smooth', 'modifier', 'subsurf', 'catmull clark', 'crease', 'low poly', 'high poly', 'soften', 'round', 'smoother', 'detail', '3d', 'model', 'mesh'],
  guide: {
    does: 'Rounds off a 3D Model like a subdivision modifier: every face is split and the surface settles into a smooth shape. Sharp edges can stay crisp.',
    steps: [
      'Wire a 3D Model into this node (the 3D Model output of a 3D Object, 3D Modeler or a loaded file).',
      'Raise Levels to round it more. Each level makes four times as many faces; Render levels can go higher for the final picture.',
      'Lower Crease angle to keep more edges crisp, or set it to 180 to round everything.',
      'Wire the 3D Model output on, for example into a 3D Scene.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in.' }],
    seeAlso: ['modeler-3d', 'lumpy-3d', 'object-3d', 'scene-3d'],
  },
  inputs: MODEL_TOOL_INPUTS,
  outputs: MODEL_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    levels: { type: 'number', default: 2, absent: 1, min: 0, max: 4, step: 1, integer: true, label: 'Levels', hint: 'How many times the faces are split while you work. Each level makes 4 times as many.' },
    renderLevels: {
      type: 'enum',
      default: 'same',
      label: 'Render levels',
      options: [{ value: 'same', label: 'Same' }, ...['0', '1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }))],
      hint: 'Levels used for the exported picture or video. Same = as Levels.',
    },
    method: {
      type: 'enum',
      default: 'catmull',
      absent: 'loop',
      label: 'Method',
      options: [
        { value: 'catmull', label: 'Catmull-Clark' },
        { value: 'loop', label: 'Loop' },
      ],
      hint: 'Catmull-Clark is the usual choice and can keep edges crisp. Loop works on the triangles as they are.',
    },
    creaseAngle: { type: 'number', default: 40, absent: 180, min: 0, max: 180, step: 1, unit: 'deg', label: 'Crease angle', hint: 'Edges sharper than this stay crisp. 180 rounds everything.', visibleIf: (p) => p.method !== 'loop' },
    sharpness: { type: 'number', default: 5, min: 0, max: 5, step: 0.1, label: 'Crease sharpness', hint: 'How many levels the creased edges stay sharp for. Lower gives a softer, rounder rim.', visibleIf: (p) => p.method !== 'loop' },
    shading: {
      type: 'enum',
      default: 'smooth',
      label: 'Shading',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'flat', label: 'Flat' },
      ],
      hint: 'Smooth hides the facets; Flat shows each little face.',
    },
  },
  heavy: {
    liveWarning: (p) => (p.levels >= 4 ? 'Four levels make very many triangles and may stutter live. Lower Levels; Render levels can stay high.' : null),
  },
  summary: (p, wired) =>
    wired && !wired.has('model')
      ? NEEDS_MODEL
      : `${p.method === 'loop' ? 'Loop' : 'Catmull-Clark'} · ${p.levels} ${p.levels === 1 ? 'level' : 'levels'}${p.renderLevels === 'same' ? '' : ` (render ${p.renderLevels})`} · ${4 ** p.levels}x the faces`,
  async render(ctx) {
    const p = ctx.params;
    const levels = ctx.quality === 'final' && p.renderLevels !== 'same' ? Number(p.renderLevels) : p.levels;
    const key = `${p.method}|${levels}|${p.creaseAngle}|${p.sharpness}`;
    let stopped = 0;
    const parts: ModelPart[] = partsOf(ctx.in.model).map((part) => {
      if (levels < 1) return { ...part, shading: p.shading === 'flat' ? 'flat' : 'smooth' };
      const r = cache.get(part.mesh, key, () =>
        p.method === 'loop'
          ? subdivideModel(part.mesh, levels)
          : catmullClarkModel(part.mesh, { levels, angle: p.creaseAngle, sharp: p.sharpness, maxTriangles: MAX_SMOOTH_TRIANGLES }),
      );
      if (r.capped) stopped = r.steps;
      return { ...part, mesh: r.model, lod: undefined, shading: p.shading === 'flat' ? 'flat' : 'smooth' };
    });
    if (stopped || (levels > 0 && parts.some((x) => x.mesh.triangleCount > MAX_SMOOTH_TRIANGLES))) ctx.note(`Stopped at ${stopped} of ${levels} levels: more would pass ${MAX_SMOOTH_TRIANGLES.toLocaleString('en-US')} triangles`);
    const image = ctx.wants('image') ? await drawModelParts(ctx, parts) : null;
    return { model: modelValue(parts), image };
  },
});
