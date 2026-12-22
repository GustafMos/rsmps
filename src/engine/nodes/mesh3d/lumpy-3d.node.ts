import { defineNode } from '../../define';
import { wholeCycles } from '../../lib/loop-snap';
import { drawModelParts, MODEL_TOOL_INPUTS, MODEL_TOOL_OUTPUTS, NEEDS_MODEL, partsOf } from '../../lib/mesh-tool-draw';
import { lumpModel, meshId, MeshCache } from '../../lib/mesh-ops';
import { modelValue } from '../../lib/model-value';
import type { ParsedModel } from '../../lib/gen-model';
import type { ModelPart } from '../../types';
import { rateClock } from '../../lib/rate-clock';

const cache = new MeshCache<ParsedModel>(4);

/**
 * Noise Deform 3D: pushes the surface of a real 3D Model in and out with 3D noise, like hand-made clay. The noise is read in the model's own
 * space at welded points (same spot = same push), so seams never open; normals are recomputed. Animate = whole cycles per loop (it loops
 * exactly); an animated result is handed to the renderer as a "live" mesh so one GPU buffer is rewritten instead of a new one per frame.
 * Needs enough triangles to show small lumps: put Smooth 3D before it.
 */
export default defineNode({
  id: 'lumpy-3d',
  title: 'Noise Deform 3D',
  category: 'generate',
  description: 'Makes a 3D Model lumpy and uneven, like hand-made clay or a potato. For 3D Models; for Solids use Displace 3D.',
  keywords: ['3d', 'lumpy', 'noise', 'displace', 'organic', 'hand-made', 'handmade', 'wobble', 'irregular', 'deform', 'clay', 'model', 'mesh', 'Lumpy 3D'],
  guide: {
    does: 'Pushes the surface of a 3D Model in and out in a random, natural way, so a perfect shape looks hand-made.',
    steps: [
      'Wire a 3D Model into this node. It works best on a model with many triangles: put Smooth 3D before it.',
      'Raise Amount to make the lumps stronger. Lump size changes how wide they are.',
      'Press the dice (change Seed) for a different pattern.',
      'Set Animate above 0 to make the lumps move. It loops exactly.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in.' }],
    seeAlso: ['smooth-3d', 'modeler-3d', 'object-3d', 'bumpy-3d'],
  },
  inputs: MODEL_TOOL_INPUTS,
  outputs: MODEL_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    amount: { type: 'number', default: 0.12, min: -0.5, max: 0.5, step: 0.005, label: 'Amount', hint: 'How far the surface moves, compared to the size of the model. 0 = untouched.' },
    size: { type: 'number', default: 0.35, min: 0.02, max: 2, step: 0.01, label: 'Lump size', hint: 'How wide a lump is, compared to the size of the model. Small = many fine lumps.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it for a different pattern of lumps.' },
    loops: { type: 'number', default: 0, min: -8, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Animate', hint: 'How many times the lumps change and come back, per loop or per second. 0 = still.' },
    detail: { type: 'number', default: 2, min: 1, max: 5, step: 1, integer: true, advanced: true, label: 'Detail', hint: 'Layers of finer lumps on top of the big ones.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('model')) return NEEDS_MODEL;
    const a = Math.abs(p.amount);
    const how = a === 0 ? 'No lumps (Amount is 0)' : a < 0.05 ? 'Gentle lumps' : a < 0.15 ? 'Lumpy' : 'Very lumpy';
    return `${how}${p.loops !== 0 && a !== 0 ? ' · moving' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    // the clock is only read when the lumps move, so a still result stays cached
    const c = p.loops !== 0 ? rateClock(ctx.time, p, 'loops') : null;
    const theta = c ? Math.PI * 2 * c.phase * wholeCycles(c.cycles, c.loop) : 0;
    const parts: ModelPart[] = partsOf(ctx.in.model).map((part) => {
      const key = `${p.amount}|${p.size}|${p.seed}|${p.detail}|${theta}`;
      const made = cache.get(part.mesh, key, () => lumpModel(part.mesh, { amount: p.amount, size: p.size, seed: p.seed, octaves: p.detail, theta }));
      const mesh: ParsedModel = p.loops !== 0 && p.amount !== 0 && made !== part.mesh ? (made.liveKey ? made : { ...made, liveKey: `lumpy|${ctx.path}|${meshId(part.mesh)}` }) : made;
      return { ...part, mesh, lod: undefined };
    });
    return (async () => ({ model: modelValue(parts), image: ctx.wants('image') ? await drawModelParts(ctx, parts) : null }))();
  },
});
