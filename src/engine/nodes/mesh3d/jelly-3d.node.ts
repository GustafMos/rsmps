import { defineNode } from '../../define';
import { getJellyRun, JellyRun } from '../../lib/jelly/run';
import { nodeGradients, skinMesh, type JellyFrame, type JellySettings } from '../../lib/jelly/sim';
import { collidersFromModels } from '../../lib/liquid/colliders';
import { drawModelParts, MODEL_TOOL_INPUTS, MODEL_TOOL_OUTPUTS, NEEDS_MODEL, partsOf } from '../../lib/mesh-tool-draw';
import { modelValue } from '../../lib/model-value';
import type { ModelPart, ModelValue } from '../../types';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A part the jelly is made of: it has triangles and is really drawn. The others (liquid, gas, catchers) pass through. */
const soft = (p: ModelPart): boolean => !p.liquid && !p.volume && !p.catcher && !!p.mesh?.indices?.length;

/** A short print of the geometry at frame 0: a model that arrives late (a file, an engine) starts a new run. */
function printOf(parts: readonly ModelPart[]): string {
  return parts.map((p) => {
    const m = p.mesh.positions;
    let h = 0;
    for (let i = 0; i < m.length; i += Math.max(1, Math.floor(m.length / 60))) h += m[i] * (1 + (i % 7));
    return [m.length, p.mesh.indices.length, h.toFixed(4), ...p.matrix.map((v) => v.toFixed(4))].join(',');
  }).join(';');
}

/** The move from frame 0 to now as a 3x4 matrix by rows (now * inverse(start)), null when the part did not move. */
function moveOf(a: number[], b: number[]): number[] | null {
  if (a.every((v, i) => Math.abs(v - b[i]) < 1e-9)) return null;
  const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10] = a;
  const det = m0 * (m5 * m10 - m9 * m6) - m4 * (m1 * m10 - m9 * m2) + m8 * (m1 * m6 - m5 * m2);
  if (Math.abs(det) < 1e-12) return null;
  const inv = [(m5 * m10 - m9 * m6) / det, (m8 * m6 - m4 * m10) / det, (m4 * m9 - m8 * m5) / det, (m9 * m2 - m1 * m10) / det, (m0 * m10 - m8 * m2) / det, (m8 * m1 - m0 * m9) / det, (m1 * m6 - m5 * m2) / det, (m4 * m2 - m0 * m6) / det, (m0 * m5 - m4 * m1) / det];
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    const row = [b[r], b[r + 4], b[r + 8]];
    const c = [0, 1, 2].map((k) => row[0] * inv[k] + row[1] * inv[3 + k] + row[2] * inv[6 + k]);
    out.push(c[0], c[1], c[2], b[12 + r] - (c[0] * a[12] + c[1] * a[13] + c[2] * a[14]));
  }
  return out;
}

/**
 * Jelly 3D: the wired 3D Model, soft. All its parts are one body (lib/jelly/sim.ts, lattice shape matching); each part keeps its mesh
 * topology, uvs, colours, Material and tint. A pure function of settings, wires and frame like Cloth: simulated from frame 0 and every
 * frame kept (lib/jelly/run.ts); with Loop on it starts over at every loop.
 */
export default defineNode({
  id: 'jelly-3d',
  title: 'Jelly 3D',
  category: 'generate',
  description: 'Makes a 3D Model soft: it falls, squashes, wobbles and comes to rest, keeping its Materials. All the parts of the model move as one thing.',
  keywords: ['3d', 'jelly', 'wobble', 'soft body', 'soft', 'squash', 'bounce', 'jiggle', 'gelatin', 'rubber', 'elastic', 'physics', 'model', 'mesh'],
  guide: {
    does: 'Turns a 3D Model into jelly: it drops, squashes, wobbles and settles. Glass stays glass and metal stays metal.',
    steps: [
      'Wire one or more 3D Models into this node and press play: they drop onto the floor and wobble. Or press "Soft model" on a 3D Object, 3D Modeler or Sculpt 3D to do it in one step.',
      'Raise Softness for a floppier body and Wobble to make it keep shaking longer. Drop height is how far it falls.',
      'Movement "Held at the base" keeps the bottom where the model is; move or spin the model and the rest follows softly. Push gives it a shove at the start.',
      'Wire the 3D Model output into a 3D Scene. Wire other models into Lands on to have it fall onto them.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model in.' }],
    seeAlso: ['scene-3d', 'modeler-3d', 'object-3d', 'sculpt-3d', 'cloth'],
  },
  inputs: {
    model: { ...MODEL_TOOL_INPUTS.model, multi: true, addLabel: '+ add model' },
    things: { type: 'model', multi: true, label: 'Lands on', addLabel: '+ add model' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: MODEL_TOOL_OUTPUTS,
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['action', 'softness', 'wobble'],
  params: {
    action: {
      type: 'enum',
      default: 'drop',
      label: 'Movement',
      options: [
        { value: 'drop', label: 'Drop' },
        { value: 'hold', label: 'Held at the base' },
      ],
      hint: 'Drop: it falls and lands. Held at the base: the bottom stays where the model is and the rest wobbles.',
    },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', hint: '0 = firm rubber, 1 = very floppy.' },
    wobble: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Wobble', hint: 'How long it keeps wobbling.' },
    dropHeight: { type: 'number', default: 0.6, min: 0, max: 5, step: 0.05, label: 'Drop height', hint: 'How far above its own place it starts.', visibleIf: (p) => p.action !== 'hold' },
    kick: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Push', hint: 'A sideways shove at the start, so it moves at once.', visibleIf: (p) => p.action === 'hold' },
    floorOn: { type: 'bool', default: true, label: 'Floor' },
    floorAuto: { type: 'bool', default: true, label: 'Floor at its base', hint: 'The floor is at the lowest point of the model.', visibleIf: (p) => !!p.floorOn },
    floorY: { type: 'number', default: 0, min: -10, max: 10, step: 0.05, label: 'Floor height', visibleIf: (p) => !!p.floorOn && !p.floorAuto },
    gravity: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: 'Gravity', hint: '1 = normal, 0 = floating.' },
    detail: { advanced: true, type: 'number', default: 7, min: 4, max: 12, step: 1, integer: true, label: 'Detail', hint: 'Cells along the longest side. More bends in more places and takes longer.' },
  },
  summary: (p, wired) =>
    wired && !wired.has('model') ? NEEDS_MODEL : p.action === 'hold' ? 'Wobbling, held at the base' : `Dropping from ${p.dropHeight} and wobbling`,
  async render(ctx) {
    const p = ctx.params;
    const fps = Math.max(1, ctx.time.fps);
    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const frame = ctx.time.loop ? ((ctx.time.frame % total) + total) % total : ctx.time.frame;
    const models = (ctx.in.model ?? []) as (ModelValue | null)[];
    const things = (ctx.in.things ?? []) as (ModelValue | null)[];
    const current = models.flatMap(partsOf);

    // the wired models at frame j: this frame's come in as inputs, other frames are asked for (only when they move)
    const at = async (input: 'model' | 'things', now: (ModelValue | null)[], j: number): Promise<(ModelValue | null)[]> => {
      if (j === ctx.time.frame || !ctx.inputVaries(input)) return now;
      return Promise.all(now.map((_, wire) => ctx.pull(input, { seconds: j / fps, wire }) as Promise<ModelValue | null>));
    };
    const first = (await at('model', models, 0)).flatMap(partsOf);
    const body = first.filter(soft);
    if (!body.length) {
      const image = ctx.wants('image') ? await drawModelParts(ctx, current, ctx.in.camera, ctx.in.size ?? ctx.canvas) : null;
      return { model: modelValue(current), image };
    }

    const settings: JellySettings = {
      drop: p.action !== 'hold',
      dropHeight: p.dropHeight,
      kick: p.kick,
      softness: p.softness,
      wobble: p.wobble,
      floor: !p.floorOn ? null : p.floorAuto ? 'auto' : p.floorY,
      gravity: p.gravity,
      detail: p.detail,
      fps,
    };
    const signature = JSON.stringify([settings, ctx.inputSignature('model'), ctx.inputSignature('things'), printOf(body)]);
    const run = getJellyRun(signature, () => new JellyRun(body, settings));
    const inputsAt = async (j: number): Promise<JellyFrame> => {
      const solid = things.length ? collidersFromModels(await at('things', things, j)) : null;
      const parts = settings.drop ? [] : (await at('model', models, j)).flatMap(partsOf).filter(soft);
      return { things: solid, moves: body.map((b, i) => (parts[i] ? moveOf(b.matrix, parts[i].matrix) : null)) };
    };
    const pos = await run.ensure(frame, inputsAt);

    // a fixed box round the whole motion, so a camera that frames the model does not jump
    const L = run.jelly.lattice;
    const size = Math.max(...L.cells) * L.h;
    const lo: [number, number, number] = [Infinity, Infinity, Infinity];
    const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < L.rest.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], L.rest[i]);
      hi[i % 3] = Math.max(hi[i % 3], L.rest[i]);
    }
    for (const c of [0, 2]) {
      lo[c] -= 0.2 * size;
      hi[c] += 0.2 * size;
    }
    if (settings.drop) hi[1] += settings.dropHeight;
    else hi[1] += 0.2 * size;
    if (typeof settings.floor === 'number') lo[1] = Math.min(lo[1], settings.floor);
    else if (settings.floor === null) lo[1] -= 0.5 * size;

    const grad = nodeGradients(L, pos);
    const meshes = run.parts.map((part, i) => skinMesh(part.mesh, run.skins[i], pos, grad, `${ctx.path}:${i}`, { min: lo, max: hi }));
    const nowSoft = current.filter(soft);
    const parts: ModelPart[] = [
      ...meshes.map((mesh, i): ModelPart => ({ ...(nowSoft[i] ?? body[i]), mesh, matrix: IDENTITY, lod: undefined, body: undefined })),
      ...current.filter((q) => !soft(q)),
    ];
    const image = ctx.wants('image') ? await drawModelParts(ctx, parts, ctx.in.camera, ctx.in.size ?? ctx.canvas) : null;
    return { model: modelValue(parts), image };
  },
});
