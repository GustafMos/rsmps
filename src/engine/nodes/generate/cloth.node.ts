import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import type { ModelMaterial } from '../../lib/gen-model';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, namedPart } from '../../lib/model-value';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { clothSignature, getClothRun } from '../../lib/cloth/run';
import { fabricOf, qualityOf } from '../../lib/cloth/presets';
import { clothGridMesh } from '../../lib/cloth/mesh';
import { obstaclesOf, type Obstacles } from '../../lib/cloth/bodies';
import { drapeColliders, drapeSettings, drapeStart, drapeWind, holdOf, SHAPES, type DrapeSpec, type DrapeStart } from '../../lib/cloth/drape';
import type { ClothCollider, ClothFrame, ClothWind } from '../../lib/cloth/types';
import type { ModelPart, ModelValue, TimeInfo } from '../../types';
import { neuralClothFrame, neuralClothSignature, neuralEstimate, NEURAL_PROCESS, runNeuralJob, SOLVER_GUIDE, SOLVER_KEYWORDS, SOLVER_LIVE_WARNING, SOLVER_PARAM, wantsNeural } from '../../lib/cloth/neural/node-solver';

/**
 * Cloth: a square sheet that falls and drapes over things: a tablecloth, a ghost sheet, a curtain. It shows something as soon as it is
 * added (a sheet falling over a ball: "Shape underneath", the node's own content, used only while nothing is wired). Wire the 3D Model
 * of anything into "Drape over" and the sheet falls on that instead. Like Flag and Cape it is a pure function of its settings, the wires
 * and the frame: simulated from frame 0, every frame kept (lib/cloth/run.ts). With Loop on it starts over at every loop.
 *
 * What the sheet touches: a 3D Character's body (its capsules, ModelPart.body); a clearly round part (a 3D Object Sphere) as a sphere;
 * any other part as a box fitted to its bounds under its placement (so a turned or scaled object is right); and the ground, a flat floor
 * at the lowest point of those things. Only the models wired into "Drape over" count: nothing else in the scene is touched.
 */
const WIND_WORDS = (w: number): string => (w <= 0 ? 'still air' : w <= 3 ? 'a light breeze' : w <= 6 ? 'wind' : 'a strong wind');
const HOLD_WORDS: Record<string, string> = { none: 'falling freely', corners: 'hanging from its top corners', edge: 'hanging from its top edge', four: 'held at its four corners' };
const SHAPE_WORDS: Record<string, string> = { ball: 'a ball', box: 'a box', none: 'the ground' };

/** The node's own content while nothing is wired: a ball or a box standing on the ground (y = 0). The same for the picture and for the Cache simulation job. */
function ownContent(shape: string, time: Pick<TimeInfo, 'phase'>) {
  const own: ModelPart[] = [];
  let ownColliders: ClothCollider[] = [];
  let ownBox: Obstacles = { colliders: [], min: [-0.1, 0, -0.1], max: [0.1, 0, 0.1] };
  if (shape === 'ball' || shape === 'box') {
    const mesh = primitiveMesh(shape === 'ball' ? 'sphere' : 'cube');
    if (mesh) {
      const s = SHAPES[shape];
      const c = shape === 'ball' ? SHAPES.ball.centre : SHAPES.box.centre;
      // the primitives are 0.95 (sphere) and 0.55 (cube) from the centre: scaled to the size of the shape
      const scale = shape === 'ball' ? SHAPES.ball.radius / 0.95 : SHAPES.box.half[0] / 0.55;
      own.push(namedPart(modelPart(mesh, { autoFit: false, posX: c[0], posY: c[1], posZ: c[2], objectScale: scale, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, shading: 'smooth', colorMode: 'override', baseColor: [0.36, 0.55, 0.88, 1] }, time), shape === 'ball' ? 'Ball' : 'Box'));
      ownColliders = 'radius' in s ? [{ kind: 'sphere', center: [...SHAPES.ball.centre], radius: SHAPES.ball.radius }] : [{ kind: 'box', center: [...SHAPES.box.centre], half: [...SHAPES.box.half] }];
      ownBox = obstaclesOf(own, 0);
    }
  }
  return { own, ownColliders, ownBox };
}

/** The key the Neural sheet's stored frames carry (the models under it are covered by the process signature). */
const neuralKey = (hold: unknown, p: { drop: number; wind: number; windDir: number }, shape: string): string => JSON.stringify(['cloth', hold, p.drop, p.wind, p.windDir, shape]);
/** Rough point counts of the sheet's grid by quality, for the estimate. */
const CLOTH_POINTS: Record<string, number> = { phone: 400, normal: 1296, high: 3600 };

export default defineNode({
  id: 'cloth',
  title: 'Cloth',
  category: 'generate',
  description:
    'A square sheet of cloth that falls and drapes over things: a tablecloth, a ghost sheet, a curtain. It falls over a ball the moment you add it. Wire 3D Models into Drape over to drop it on those instead.',
  keywords: ['cloth', 'fabric', 'drape', 'tablecloth', 'sheet', 'curtain', 'ghost', 'blanket', 'towel', 'flag', 'wind', 'textile', 'hammock', 'tent', 'cover', 'cape', 'physics', 'silk', '3d', ...SOLVER_KEYWORDS],
  guide: {
    does: 'Drops a square sheet of cloth that falls and drapes over things: a tablecloth, a sheet over a ghost, a curtain from a rod. It is real cloth, so it folds and cannot go through what it lies on.',
    steps: [
      'Add Cloth: a sheet falls over a ball straight away. There is nothing to wire. Press play to watch it fall.',
      'To drop it on your own things, wire their 3D Model into Drape over (a 3D Object, a 3D Character or a 3D Modeler: turn on its 3D Model output). The ball goes away and the sheet falls on what you wired.',
      'Wire any picture or video into Cloth picture to print it on the sheet. Size is the width of the sheet. Drop height is how high above the thing it starts. Fabric changes how light and floppy it is.',
      'Hold by: None lets it fall freely, Top edge or Top corners hangs it like a curtain, Four corners holds it like a tent or a hammock. Wind blows it a little. Press Put in a 3D Scene to draw it with other models. On a phone set Quality to Phone. '+SOLVER_GUIDE,
    ],
    needs: [{ input: 'models', hint: 'Optional: wire the 3D Model of a 3D Object, 3D Character or 3D Modeler to drop the cloth on it. Without one the cloth falls over its own ball.' }],
    seeAlso: ['cape', 'flag', 'scene-3d', 'object-3d', 'character-3d'],
  },
  inputs: {
    models: { type: 'model', multi: true, label: 'Drape over', addLabel: '+ add model' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  skippableOutputs: ['image'],
  defaultPins: ['color', 'shape', 'hold'],
  params: {
    color: {
      type: 'color',
      default: [0.96, 0.9, 0.62, 1],
      label: 'Cloth picture',
      perPixel: true,
      hint: 'Wire any picture or video to show it on the cloth. Without one the cloth is this plain colour.',
    },
    shape: {
      type: 'enum',
      default: 'ball',
      label: 'Shape underneath',
      hideWhenWired: 'models',
      hint: 'What the cloth falls on while nothing is wired into Drape over. Wire a 3D Model there and this goes away.',
      options: [
        { value: 'ball', label: 'Ball' },
        { value: 'box', label: 'Box' },
        { value: 'none', label: 'The ground' },
      ],
    },
    sheetSize: { type: 'number', default: 2, min: 0.5, max: 8, step: 0.05, label: 'Size', hint: 'How wide the square sheet is. The ball is 1 wide, a 3D Object is about 2 wide.' },
    hold: {
      type: 'enum',
      default: 'none',
      label: 'Hold by',
      hint: 'None: it falls freely. Top edge or Top corners: it hangs like a curtain. Four corners: it is held like a tent or a hammock.',
      options: [
        { value: 'none', label: 'None' },
        { value: 'corners', label: 'Top corners' },
        { value: 'edge', label: 'Top edge' },
        { value: 'four', label: 'Four corners' },
      ],
    },
    drop: { type: 'number', default: 0.4, min: 0, max: 5, step: 0.05, label: 'Drop height', hint: 'How high above the highest thing the cloth starts. More = it falls for longer.' },
    fabric: {
      type: 'enum',
      default: 'cotton',
      label: 'Fabric',
      hint: 'How light and floppy the cloth is.',
      options: [
        { value: 'silk', label: 'Silk' },
        { value: 'cotton', label: 'Cotton' },
        { value: 'canvas', label: 'Canvas' },
        { value: 'heavy', label: 'Heavy' },
      ],
    },
    wind: { type: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = still air. Blows the cloth as it falls and hangs.' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', hint: '0 = blows to the right, 90 = away from you, -90 = toward you, 180 = to the left.' },
    quality: {
      type: 'enum',
      default: 'normal',
      label: 'Quality',
      hint: 'Phone is fastest; High looks smoothest.',
      options: [
        { value: 'phone', label: 'Phone' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    ...LIGHT_PARAMS,
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
    solver: SOLVER_PARAM,
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 0.9, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
  },
  process: {
    ...NEURAL_PROCESS,
    signature: (p, inputs) => JSON.stringify(['cloth-neural', p.sheetSize, p.hold, p.drop, p.fabric, p.wind, p.windDir, p.quality, p.shape, inputs.models ?? '']),
    estimate: (p, project) => neuralEstimate(CLOTH_POINTS[p.quality as string] ?? CLOTH_POINTS.normal, Math.max(1, Math.round(project.duration * project.fps)), qualityOf(p.quality)),
    run: (job) =>
      runNeuralJob(job, job.params.solver, async () => {
        const p = job.params;
        const fps = Math.max(1, job.fps);
        const hold = holdOf(p.hold);
        const spec: DrapeSpec = { size: p.sheetSize, hold, drop: p.drop, fabric: fabricOf(p.fabric), quality: qualityOf(p.quality), fps };
        const fast = drapeSettings(spec);
        // the models under the sheet at frame j: every wire is pulled (a still model costs a cheap pull each time)
        const partsAt = async (j: number): Promise<ModelPart[]> => {
          const out: ModelPart[] = [];
          for (let w = 0; w < 32; w++) {
            const pulled = await job.pull('models', { frame: j, wire: w, quality: 'final' });
            try {
              const m = pulled.value as ModelValue | null;
              if (!m) break;
              if (m.kind === 'model') out.push(...m.parts);
            } finally {
              pulled.release();
            }
          }
          return out;
        };
        const first = await partsAt(0);
        const wired = first.length > 0;
        const { ownColliders, ownBox } = ownContent(wired ? 'none' : p.shape, { phase: 0 });
        let f0: DrapeStart | null = null;
        let wind: ClothWind | null = null;
        const inputsAt = async (j: number): Promise<ClothFrame> => {
          const ob = wired ? obstaclesOf(j === 0 ? first : await partsAt(j)) : { ...ownBox, colliders: ownColliders };
          if (j === 0) {
            f0 = drapeStart(fast, spec, ob);
            wind = drapeWind(p.wind, p.windDir);
          }
          return { pins: f0!.pinTargets, wind, colliders: drapeColliders(ob.colliders, f0!.ground) };
        };
        return { fast, quality: spec.quality, key: neuralKey(hold, p, wired ? '' : p.shape), start: () => f0!.start, warmup: 0, inputsAt };
      }),
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p, info) => (wantsNeural(p.solver) ? (info?.cached ? null : SOLVER_LIVE_WARNING) : p.quality === 'high' ? 'High quality cloth is slow to calculate and may stutter live. Pick Phone or Normal.' : null),
  },
  summary: (p, wired) => {
    const under = wired?.has('models') ? 'the wired models' : SHAPE_WORDS[p.shape] ?? 'a ball';
    return `Cloth ${HOLD_WORDS[p.hold] ?? HOLD_WORDS.none} over ${under} · ${WIND_WORDS(p.wind)}${wired?.has('color') ? ' · your picture' : ''}${wantsNeural(p.solver) ? ' · Neural' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const fps = Math.max(1, ctx.time.fps);
    const wires = (ctx.in.models ?? []) as (ModelValue | null)[];
    const wired = wires.length > 0;
    const hold = holdOf(p.hold);
    const spec: DrapeSpec = { size: p.sheetSize, hold, drop: p.drop, fabric: fabricOf(p.fabric), quality: qualityOf(p.quality), fps };
    const settings = drapeSettings(spec);

    // the node's own content while nothing is wired: a ball or a box standing on the ground (y = 0)
    const { own, ownColliders, ownBox } = ownContent(wired ? 'none' : p.shape, ctx.time);

    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const frame = ctx.time.loop ? ((ctx.time.frame % total) + total) % total : ctx.time.frame;

    // the things under the cloth in simulated frame j: this frame's come in as inputs, other frames are asked for at their own time (only when they move)
    const moves = wired && ctx.inputVaries('models');
    const partsAt = async (j: number): Promise<ModelPart[]> => {
      if (j === ctx.time.frame || !moves) return wires.flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
      const at = await Promise.all(wires.map((_, w) => ctx.pull('models', { seconds: j / fps, wire: w })));
      return at.flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
    };
    // Neural cloth plays what its Cache simulation stored; it is never worked out here. Until then (and when out of date) the XPBD cloth shows.
    let positions = await neuralClothFrame(ctx, p.solver, neuralClothSignature(settings, spec.quality, neuralKey(hold, p, wired ? '' : p.shape)), settings.nx * settings.ny, spec.quality, frame, total);
    let f0: DrapeStart;
    if (positions) {
      f0 = drapeStart(settings, spec, wired ? obstaclesOf(await partsAt(0)) : ownBox);
    } else {
      const sig = clothSignature(settings, JSON.stringify([hold, p.drop, p.wind, p.windDir, wired ? '' : p.shape]), ctx.inputSignature('models'));
      let first: DrapeStart | null = null;
      let under: Obstacles = ownBox;
      const run = getClothRun(sig, { settings, start: () => (first ??= drapeStart(settings, spec, under)).start, warmup: 0 });
      const inputsAt = async (j: number): Promise<ClothFrame> => {
        const ob = wired ? obstaclesOf(await partsAt(j)) : { ...ownBox, colliders: ownColliders };
        if (j === 0) {
          under = ob;
          const f = drapeStart(settings, spec, ob);
          run.memo.first = f;
          run.memo.wind = drapeWind(p.wind, p.windDir);
          first = f;
        }
        const f0 = run.memo.first as DrapeStart;
        return { pins: f0.pinTargets, wind: run.memo.wind as ClothWind, colliders: drapeColliders(ob.colliders, f0.ground) };
      };
      positions = run.positions(await run.ensure(frame, inputsAt));
      f0 = run.memo.first as DrapeStart;
    }
    if (!positions) throw new Error('The cloth could not be simulated.');

    const pic = ctx.colorMaps?.color ?? null;
    const base = rgba(p.color);
    const material: ModelMaterial = {
      baseColor: pic ? [1, 1, 1, 1] : [base[0], base[1], base[2], 1],
      doubleSided: true,
      alphaMode: 'opaque',
      alphaCutoff: 0.5,
      texture: null,
    };
    // a fixed box (the sheet's first pose and the things it falls on) so a scene's camera does not move while the cloth settles
    const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    const startBox = f0.start;
    for (let k = 0; k < startBox.length; k++) {
      const c = k % 3;
      lo[c] = Math.min(lo[c], startBox[k]);
      hi[c] = Math.max(hi[c], startBox[k]);
    }
    const ref = wired ? obstaclesOf(await partsAt(frame)) : ownBox;
    for (let c = 0; c < 3; c++) {
      lo[c] = Math.min(lo[c], ref.min[c]);
      hi[c] = Math.max(hi[c], ref.max[c]);
    }
    lo[1] = Math.min(lo[1], f0.ground);
    const mesh = clothGridMesh(settings.nx, settings.ny, positions, { liveKey: ctx.path, material, bounds: { min: lo, max: hi } });
    const cloth: ModelPart = { name: 'Cloth', mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] }, material: withPictureColor(null, pic) };
    const parts = [...own, ...wires.flatMap((m) => (m && m.kind === 'model' ? m.parts : [])), cloth];
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, size, ctx.in.camera, parts) : null;
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
