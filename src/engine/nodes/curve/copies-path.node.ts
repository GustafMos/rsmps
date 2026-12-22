import { defineNode } from '../../define';
import { fitModel, modelCopyBudget, modelTriangles } from '../../lib/array-3d-mesh';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { copyMatrices, MAX_COPIES, mul4 } from '../../lib/path-copies';
import { framedCamera, VIEW_PARAMS } from '../../lib/path-model-draw';
import type { ModelPart, ModelValue, PathValue } from '../../types';
import { rateClock, rateTurns, rateText } from '../../lib/rate-clock';

/**
 * Copies Along Path: N copies of a wired 3D Model stand along a Path, each turned to face along it. Every copy is the SAME mesh objects with its
 * own matrix (as parts of one 3D Model), so each mesh is uploaded to the GPU once. The picture is drawn with the 3D Scene's renderer.
 */
export default defineNode({
  id: 'copies-path',
  title: 'Copies Along Path',
  category: 'curve',
  description: 'Places copies of a 3D model along a Path, each turned to face along it. Slide them along the path to make a parade, a conveyor or a ring of objects. The 3D Model output goes into a 3D Scene or another 3D node.',
  keywords: ['instances', 'along curve', 'copies', 'clone', 'array', 'duplicate', 'repeat', 'scatter', 'parade', 'conveyor', 'ring', 'fence', 'row', 'path', 'curve', 'follow', 'cloner', 'chain', 'beads', '3d'],
  guide: {
    does: 'Puts many copies of a 3D model along a path, each one turned to face the way the path goes.',
    steps: [
      'Wire a Path into Path (from 3D Path or Draw Path).',
      'Wire a 3D Model into 3D Model: on a 3D Object, turn on its 3D Model output and wire that in. The copies appear.',
      'Set how many copies (Count) and how big (Size). End size makes them grow or shrink along the line.',
      'To make them travel, set Laps per loop to 1 (or more), or wire a number into Slide. Turn off Face along it to keep every copy the way it was.',
    ],
    needs: [
      { input: 'path', hint: 'Wire a path into Path (from 3D Path or Draw Path).' },
      { input: 'model', hint: 'Wire a 3D Model (e.g. from a 3D Object\'s 3D Model output).' },
    ],
    seeAlso: ['path-3d', 'follow-path', 'object-3d', 'array-3d'],
  },
  inputs: {
    path: { type: 'path', label: 'Path', required: true },
    model: { type: 'model', label: '3D Model', required: true },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  defaultPins: ['slide'],
  params: {
    count: { type: 'number', default: 8, min: 1, max: MAX_COPIES, step: 1, integer: true, label: 'Count', hint: 'How many copies.' },
    copySize: { type: 'number', default: 0.8, min: 0.01, max: 20, softMax: 4, step: 0.01, scrubSpan: 2, label: 'Size', hint: 'How big each copy is (its longest side), in scene units. A 3D Path of Size 3 is 3 units wide.' },
    scaleEnd: { type: 'number', default: 1, min: 0.05, max: 10, softMax: 3, step: 0.01, label: 'End size', hint: '1 = all the same size. 0.2 = the last copy is a fifth the size of the first. 2 = twice as big.' },
    align: { type: 'bool', default: true, label: 'Face along it', hint: 'Turns every copy to point the way the path goes. Off: all copies stay as they were.' },
    slide: { type: 'number', default: 0, min: 0, max: 1, step: 0.001, label: 'Slide', hint: 'Moves all the copies along the path (1 = once round, so 0 and 1 look the same). Wire a number to animate it.' },
    laps: { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Laps', aka: ['Laps per loop'], hint: 'How many times the copies travel the whole path: per loop (whole, so it closes exactly) or per second. 0 = they stand still.' },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    if (!wired?.has('model')) return 'Wire a 3D Model (e.g. from a 3D Object\'s 3D Model output)';
    return `${p.count} ${p.count === 1 ? 'copy' : 'copies'}${p.align ? ' · facing along' : ''}${p.laps > 0 ? ` · ${rateText(p, 'laps', (v) => `${v} lap${v === 1 ? '' : 's'} per loop`)}` : p.slide ? ' · slid along' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const path = ctx.in.path as PathValue;
    const model = ctx.in.model as ModelValue;
    const size = ctx.in.size ?? ctx.canvas;
    const parts: ModelPart[] = [];
    if (path.pts.length >= 2 && path.length > 0 && model.parts.length > 0) {
      const slide = p.slide + (p.laps > 0 ? rateTurns(rateClock(ctx.time, p, 'laps')) : 0); // the clock is read only while travelling
      const count = modelCopyBudget(modelTriangles(model), Math.round(p.count)).copies;
      const { matrices } = copyMatrices(path, { count, align: p.align, scale: 1, scaleEnd: p.scaleEnd, slide });
      const { fits } = fitModel(model.parts, p.copySize);
      matrices.forEach((m, k) => {
        model.parts.forEach((part, i) => parts.push({ ...part, name: model.parts.length > 1 && part.name ? `Copy ${k + 1} · ${part.name}` : `Copy ${k + 1}`, matrix: mul4(m, fits[i].matrix) }));
      });
    }
    const camera = ctx.in.camera ?? framedCamera(p, path.pts, p.copySize * Math.max(1, p.scaleEnd), size.width, size.height);
    const image = await renderModelParts(ctx, p, size, camera, parts);
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
