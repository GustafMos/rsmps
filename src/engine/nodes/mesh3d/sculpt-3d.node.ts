import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import type { ParsedModel } from '../../lib/gen-model';
import { drawModelParts, MODEL_TOOL_INPUTS, MODEL_TOOL_OUTPUTS, NEEDS_MODEL, partsOf } from '../../lib/mesh-tool-draw';
import { meshId } from '../../lib/mesh-ops';
import { modelValue } from '../../lib/model-value';
import {
  frameOf,
  prepareMesh,
  Sculptor,
  spaceOf,
  strokeCopies,
  strokeSig,
  StrokeRun,
  validStrokes,
  worldBox,
  type Frame,
  type SculptSpace,
  type Stroke,
} from '../../lib/sculpt';
import type { CameraValue, ModelPart } from '../../types';

/**
 * Sculpt 3D: digital clay on any 3D Model. The sculpt is a list of strokes in the hidden `strokes` param (see lib/sculpt.ts); this node
 * REPLAYS them on the welded, subdivided input, and keeps the working copy between renders so a stroke that grows point by point (the
 * viewer writes the stroke into the param while the finger moves) only costs the new dabs. The result is cached by input identity,
 * strokes and Detail.
 *
 * The picture is drawn with a built-in camera that is fixed by the INPUT's size (not by the sculpted result), turned by View turn / View tilt,
 * so the shape never jumps while it is being pushed around. The viewer's sculpt layer (viewer/SculptOverlay.tsx) reads `sculptLive` to pick
 * the surface under the finger with exactly the camera used for the drawn picture.
 */

/** What the viewer needs to sculpt on the picture of a node (written by every render, keyed by the node's path). */
export interface SculptLive {
  camera: CameraValue;
  width: number;
  height: number;
  space: SculptSpace;
  parts: { mesh: ParsedModel; matrix: number[] }[];
}
export const sculptLive = new Map<string, SculptLive>();
export const sculptKey = (path: readonly string[], nodeId: string): string => (path.length ? [...path, nodeId].join('/') : nodeId);

/** The built-in camera: fits the input like the other mesh tools, then turns around it by `turn` / `tilt` degrees. */
export function sculptCamera(box: { min: number[]; max: number[] }, turn: number, tilt: number, width: number, height: number): CameraValue {
  const unit = simpleCamera({ ortho: false, fovDeg: 30, frameSize: 1.5, x: 0.5, y: 0.5, width, height });
  const c = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2);
  const R = 0.5 * Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) || 1;
  const d = Math.abs(unit.position[2]) * R;
  const yaw = (turn * Math.PI) / 180;
  const pit = (Math.max(-89, Math.min(89, tilt)) * Math.PI) / 180;
  return {
    ...unit,
    position: [c[0] + Math.sin(yaw) * Math.cos(pit) * d, c[1] + Math.sin(pit) * d, c[2] - Math.cos(yaw) * Math.cos(pit) * d],
    target: [c[0], c[1], c[2]],
    orthoSize: unit.orthoSize * R,
  };
}

interface Entry {
  key: string;
  scs: Sculptor[];
  frames: Frame[];
  applied: { sig: string; n: number }[];
  /** Runs of the last applied stroke, one per part: a stroke that grows is continued, not redone. */
  runs: StrokeRun[] | null;
  outs: ParsedModel[] | null;
}
const entries = new Map<string, Entry>();
const MAX_ENTRIES = 6;

function entryFor(path: string, parts: ModelPart[], detail: number, space: SculptSpace): Entry {
  const key = `${parts.map((q) => `${meshId(q.mesh)}:${q.matrix.join(',')}`).join('|')}|${detail}|${space.diag}|${space.center.join(',')}`;
  let e = entries.get(path);
  if (e && e.key === key) {
    entries.delete(path);
  } else {
    e = { key, scs: parts.map((q) => new Sculptor(prepareMesh(q.mesh, detail))), frames: parts.map((q) => frameOf(q.matrix)), applied: [], runs: null, outs: null };
  }
  entries.set(path, e);
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
  return e;
}

/** Brings the working copy to exactly the given strokes: only what changed since last time is done, a full replay when strokes were removed or changed. */
function sync(e: Entry, strokes: Stroke[], space: SculptSpace): boolean {
  let keep = 0;
  let extend = false;
  for (let j = 0; j < e.applied.length && j < strokes.length; j++) {
    const a = e.applied[j];
    const st = strokes[j];
    if (strokeSig(st) !== a.sig) break;
    if (st.p.length === a.n) { keep = j + 1; continue; }
    if (j === e.applied.length - 1 && st.p.length > a.n && e.runs) { keep = j; extend = true; }
    break;
  }
  if (keep === e.applied.length && !extend && strokes.length === e.applied.length) return false;
  if (!extend && keep < e.applied.length) {
    e.scs = e.scs.map((s) => new Sculptor(s.source));
    e.applied = [];
    e.runs = null;
    keep = 0;
  }
  const step = (j: number, from: number): void => {
    const st = strokes[j];
    const n = Math.floor(st.p.length / 3);
    if (from === 0) e.runs = e.scs.map((sc, i) => new StrokeRun(sc, st, strokeCopies(st, space, e.frames[i])));
    else e.runs!.forEach((r, i) => r.extend(strokeCopies(st, space, e.frames[i])));
    for (let d = from; d < n; d++) for (const r of e.runs!) r.dab(d);
    e.applied[j] = { sig: strokeSig(st), n: n * 3 };
  };
  let j = keep;
  if (extend) { step(j, e.applied[j].n / 3); j++; }
  for (; j < strokes.length; j++) step(j, 0);
  e.applied.length = strokes.length;
  e.outs = null;
  return true;
}

export default defineNode({
  id: 'sculpt-3d',
  title: 'Sculpt 3D',
  category: 'generate',
  description: 'Sculpt a 3D Model like digital clay: push, pull, inflate, smooth and pinch it by dragging on the picture. Works with a finger, a mouse or a pen.',
  keywords: ['sculpt', 'clay', 'brush', 'digital sculpting', 'organic', 'shape', 'mould', 'mold', 'push', 'pull', 'inflate', 'smooth', 'dig', 'grab', '3d', 'model', 'mesh'],
  guide: {
    does: 'Lets you shape a 3D Model like clay by dragging on the picture. Every stroke is saved, so you can undo it or carry on later.',
    steps: [
      'Wire a 3D Model in (for example a 3D Object set to Sphere) and select this node. The picture is the clay.',
      'Drag on the picture to sculpt. Pick a Brush: Draw raises, Dig lowers, Inflate puffs up, Grab drags a piece along, Smooth evens out, Flatten levels, Pinch makes a crease, Clay builds up. Brush size and Strength change how big and how strong.',
      'To turn the clay around, press Move view on the picture (on a phone, one finger then turns it; two fingers always zoom). Press Sculpt to go back to shaping. Hold Shift on a keyboard to push the opposite way.',
      'Mirror makes the left and right (or front and back) halves match. Detail adds points so a plain cube or sphere has enough to push around. Undo stroke takes back the last stroke; Clear all starts the clay again.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in.' }],
    seeAlso: ['smooth-3d', 'lumpy-3d', 'modeler-3d', 'object-3d'],
  },
  // The camera is optional and stays off the node face until it is wired (Orbit view, or a 3D Camera): with none, the built-in View turn / View tilt camera is used
  inputs: { ...MODEL_TOOL_INPUTS, camera: { type: 'camera', label: 'Camera', visibleIf: () => false, hint: 'A 3D Camera to look at the clay through. Leave it empty to use View turn / View tilt.' } },
  outputs: MODEL_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['brush', 'size', 'strength'],
  params: {
    strokes: { type: 'json', default: [], label: 'Strokes', visibleIf: () => false },
    brush: {
      type: 'enum',
      default: 'draw',
      label: 'Brush',
      options: [
        { value: 'draw', label: 'Draw (raise)' },
        { value: 'clay', label: 'Clay (build up)' },
        { value: 'inflate', label: 'Inflate (puff up)' },
        { value: 'grab', label: 'Grab (drag a piece)' },
        { value: 'smooth', label: 'Smooth' },
        { value: 'flatten', label: 'Flatten' },
        { value: 'pinch', label: 'Pinch (crease)' },
        { value: 'dig', label: 'Dig (lower)' },
      ],
      hint: 'What the brush does where you drag. The next stroke uses it; earlier strokes keep theirs.',
    },
    size: { type: 'number', default: 0.12, min: 0.02, max: 0.5, step: 0.005, label: 'Brush size', hint: 'How wide the brush is, compared with the size of the model.' },
    strength: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Strength', hint: 'How much each stroke does. Low = gentle, build it up slowly.' },
    mirror: {
      type: 'enum',
      default: 'off',
      label: 'Mirror',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'x', label: 'Left-right' },
        { value: 'z', label: 'Front-back' },
      ],
      hint: 'Every stroke is also made on the other side, so both halves match.',
    },
    detail: { type: 'number', default: 2, min: 0, max: 3, step: 1, integer: true, label: 'Detail', hint: 'How many times the model is cut into finer triangles before sculpting. More = finer shapes but slower. Changing it keeps your strokes.' },
    falloff: {
      type: 'enum',
      default: 'soft',
      label: 'Brush edge',
      advanced: true,
      options: [
        { value: 'soft', label: 'Soft' },
        { value: 'hard', label: 'Hard' },
      ],
      hint: 'Soft fades out gently at the rim; hard works almost fully up to the rim.',
    },
    viewTurn: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Turn view', advanced: true, hint: 'Turns the picture around the clay. The Move view button on the picture changes it by dragging.' },
    viewTilt: { type: 'number', default: 15, min: -89, max: 89, step: 1, unit: 'deg', label: 'Tilt view', advanced: true, hint: 'Looks from above (up) or below (down).' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('model')) return NEEDS_MODEL;
    const n = validStrokes(p.strokes).length;
    if (n === 0) return 'Drag on the picture to sculpt';
    return `${n} ${n === 1 ? 'stroke' : 'strokes'} · ${String(p.brush)} brush`;
  },
  render(ctx) {
    const p = ctx.params;
    const parts = partsOf(ctx.in.model);
    const strokes = validStrokes(p.strokes);
    const detail = Math.min(3, Math.max(0, Math.round(p.detail)));
    const box = worldBox(parts.map((q) => ({ bounds: q.mesh.bounds, matrix: q.matrix })));
    const space = spaceOf(box);
    // a wired camera wins; the camera actually used is what sculptLive publishes, so brush picking matches the picture
    const camera = ctx.in.camera ?? sculptCamera(box, p.viewTurn, p.viewTilt, ctx.canvas.width, ctx.canvas.height);
    let out: ModelPart[] = [];
    if (parts.length) {
      const e = entryFor(ctx.path, parts, detail, space);
      sync(e, strokes, space);
      if (!e.outs) e.outs = e.scs.map((sc, i) => sc.toModel(`sculpt|${ctx.path}|${i}|${detail}|${meshId(parts[i].mesh)}`));
      const outs = e.outs;
      out = parts.map((q, i) => ({ ...q, mesh: outs[i] }));
      sculptLive.set(ctx.path, { camera, width: ctx.canvas.width, height: ctx.canvas.height, space, parts: out.map((q) => ({ mesh: q.mesh, matrix: q.matrix })) });
    } else sculptLive.delete(ctx.path);
    return (async () => ({ model: modelValue(out), image: ctx.wants('image') ? await drawModelParts(ctx, out, camera) : null }))();
  },
});
