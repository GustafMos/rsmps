import { STRETCH_PARAMS } from '../../lib/gen-3d';
import { defineNode } from '../../define';
import { partNames, splitModel } from '../../lib/model-value';
import type { ModelValue } from '../../types';

/**
 * Model Part: takes ONE part out of a 3D Model wire. `part` is that part (moved, turned and sized by the settings about its own middle),
 * `rest` is every other part, untouched. Wire both into a 3D Scene and the picture is the same as the whole model; then the settings move
 * only that part. It reads only the model wired into it.
 */
export default defineNode({
  id: 'model-part',
  title: 'Model Part',
  category: 'generate',
  description: 'Pulls one part out of a 3D model (one wheel of a car, one arm of a robot) so you can move, turn or resize just that part. The Part output is the part, the Rest output is everything else. Wire both into a 3D Scene and nothing changes until you move the part.',
  keywords: ['part', 'pop out', 'pull out', 'separate', 'split', 'piece', 'mesh', 'wheel', 'detach', 'extract', 'one part', 'move one piece', 'explode', '3d'],
  guide: {
    does: 'Takes one part out of a 3D model so you can move, turn or resize only that part. The rest of the model stays as it was.',
    steps: [
      'Easiest: double-click a 3D Scene to open the 3D workspace, find the model in the list and press Pop out next to a part. This adds this node and wires it for you.',
      'By hand: wire a 3D Model into 3D Model, set Part to the number of the part, then wire both the Part and the Rest output into a 3D Scene.',
      'Use Move, Turn and Size here (or the handles in the 3D workspace) to change only that part.',
      'To undo the split, press Merge back in the 3D workspace: the original wire comes back.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in (the 3D Model output of a 3D Object, 3D Character or 3D Modeler).' }],
    seeAlso: ['scene-3d', 'object-3d', 'model-3d'],
  },
  inputs: { model: { type: 'model', label: '3D Model', required: true } },
  outputs: { part: { type: 'model', label: 'Part' }, rest: { type: 'model', label: 'Rest' } },
  params: {
    part: { type: 'number', default: 1, min: 1, max: 9999, softMax: 32, step: 1, integer: true, label: 'Part', namesFrom: { input: 'model', list: (v) => (v && (v as ModelValue).kind === 'model' ? partNames(v as ModelValue) : []) }, hint: 'Which part to pull out: pick it from the list of the model\'s parts, or type its number (1 is the first). A number past the last part picks the last one.' },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Move this part', hint: 'Scene units. Moves only this part, from where it is in the model.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', group: 'Move this part' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', group: 'Move this part' },
    rotX: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn X', group: 'Turn this part', hint: 'Turns the part about its own middle.' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn Y', group: 'Turn this part' },
    rotZ: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn Z', group: 'Turn this part' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, softMax: 4, step: 0.01, scrubSpan: 2, label: 'Size', group: 'Size this part', hint: '1 = as it is. 2 = twice as big, about its own middle.' },
    stretchX: { ...STRETCH_PARAMS.stretchX, group: 'Size this part' },
    stretchY: { ...STRETCH_PARAMS.stretchY, group: 'Size this part' },
    stretchZ: { ...STRETCH_PARAMS.stretchZ, group: 'Size this part' },
  },
  summary: (p, wired) => (wired?.has('model') ? `Part ${Math.max(1, Math.round(p.part))} pulled out · the rest comes out of Rest` : 'Wire a 3D Model in'),
  render(ctx) {
    const m = ctx.in.model as ModelValue | undefined;
    if (!m || m.kind !== 'model') return { part: { kind: 'model', parts: [] }, rest: { kind: 'model', parts: [] } };
    const r = splitModel(m, ctx.params.part, ctx.params);
    return { part: r.part, rest: r.rest };
  },
});
