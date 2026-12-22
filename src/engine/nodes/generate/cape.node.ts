import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import type { ModelMaterial } from '../../lib/gen-model';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { blendedPositions, clothSignature, getClothRun, seamInputFrame } from '../../lib/cloth/run';
import { seamFrames } from '../../lib/loop-seam';
import { fabricOf, qualityOf } from '../../lib/cloth/presets';
import { clothGridMesh } from '../../lib/cloth/mesh';
import { capeColliders, capeLayout, capePins, capeStart, capeWind, type CapeSpec } from '../../lib/cloth/cape';
import { bodyOf } from '../../lib/cloth/bodies';
import type { ClothFrame, ClothWind } from '../../lib/cloth/types';
import type { ModelBody, ModelPart, ModelValue } from '../../types';
import { neuralClothFrame, neuralClothSignature, neuralEstimate, NEURAL_PROCESS, runNeuralJob, SOLVER_GUIDE, SOLVER_KEYWORDS, SOLVER_LIVE_WARNING, SOLVER_PARAM, wantsNeural } from '../../lib/cloth/neural/node-solver';

/**
 * Cape: "put a cape on this character". Wire a 3D Character's 3D Model in and the cape hangs from the upper back, follows the body every
 * frame and cannot go through the body, the legs or the arms (it collides with the body capsules the character puts on the wire,
 * `ModelPart.body`). The 3D Model output is the character plus the cape (one wire = the caped character) and the picture shows it
 * straight away. Like Flag it is a pure function of its settings, the wire and the frame: simulated from frame 0, every frame kept
 * (lib/cloth/run.ts), so play, scrub and export agree. With Loop on the frames repeat every loop; Loop seam = Blend (the default) eases the
 * end of the loop into its start, Start over (and projects from before the setting) jumps back.
 * The character at other frames is fetched with `ctx.pull` (only when it moves: a still character needs no extra work).
 */
const WIND_WORDS = (w: number): string =>
  w <= 0 ? 'hanging still' : w <= 2 ? 'moving in a light breeze' : w <= 5 ? 'flapping in the wind' : w <= 8 ? 'streaming in a strong wind' : 'whipping in a gale';

const VIEWS: Record<string, { viewAzimuth: number; viewElevation: number }> = {
  behind: { viewAzimuth: 150, viewElevation: 14 },
  front: { viewAzimuth: 0, viewElevation: 0 },
  side: { viewAzimuth: 90, viewElevation: 0 },
};

/** The key the Neural cape's stored frames carry (the character itself is covered by the process signature). */
/** XPBD frames of run-up before frame 0 (the Fast cloth's own, and the Neural cloth's: it takes over from there). */
const CAPE_WARMUP = 50;
const neuralKey = (p: { wind: number; windDir: number; gusts: number }, warmup: number): string => JSON.stringify(['cape', p.wind, p.windDir, p.gusts, warmup]);
/** Rough point counts of the cape's grid by quality, for the estimate before a character is wired. */
const CAPE_POINTS: Record<string, number> = { phone: 260, normal: 800, high: 1800 };

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const NEEDS_CHARACTER = 'Wire a 3D Character\'s 3D Model in. The cape needs a character to hang on: a 3D Object has no body.';

export default defineNode({
  id: 'cape',
  title: 'Cape',
  category: 'generate',
  description:
    'Puts a cape on a 3D Character. It hangs from the shoulders, follows the body and flutters in the wind, as real cloth that cannot go through the body. Wire a 3D Character\'s 3D Model in; the picture shows the caped character straight away, and the 3D Model output carries it on to a 3D Scene.',
  keywords: ['cape', 'cloak', 'cloth', 'fabric', 'drape', 'superhero', 'hero', 'clothing', 'garment', 'textile', 'wind', 'fluttering', 'character', 'costume', 'mantle', 'physics', 'silk', '3d', ...SOLVER_KEYWORDS],
  guide: {
    does: 'Puts a cape on a 3D Character. The cape hangs from the shoulders, swings when the character moves and flutters in the wind. It is real cloth, so it cannot go through the body, the legs or the arms.',
    steps: [
      'On a 3D Character, press Add a cape. It adds this node and wires the character in for you. (By hand: turn on the 3D Model output of the 3D Character and wire it into Character.) The picture shows the character with its cape: press play and the cape moves.',
      'Wire any picture or video into Cape picture to print it on the cape. Without one the cape is a plain colour. Length is how far down the back it hangs, Width how wide it is, Fabric how light and floppy.',
      'Wind and Wind direction make it flutter (0 = hanging still). Gusts make the wind swell and drop. On a phone set Quality to Phone.',
      'Press Put in a 3D Scene to draw the caped character together with other models. '+SOLVER_GUIDE,
    ],
    needs: [{ input: 'character', hint: 'Wire a 3D Character\'s 3D Model in (turn on its 3D Model output, or press Add a cape on the character).' }],
    seeAlso: ['character-3d', 'scene-3d', 'flag', 'cloth', 'camera'],
  },
  inputs: {
    character: { type: 'model', label: 'Character' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  skippableOutputs: ['image'],
  defaultPins: ['color', 'length', 'wind'],
  params: {
    color: {
      type: 'color',
      default: [0.72, 0.08, 0.14, 1],
      label: 'Cape picture',
      perPixel: true,
      hint: 'Wire any picture or video to show it on the cape. Without one the cape is this plain colour.',
    },
    length: { type: 'number', default: 0.75, min: 0.15, max: 1.1, step: 0.01, label: 'Length', hint: 'How far down the back it hangs. 1 = all the way to the feet.' },
    width: { type: 'number', default: 2.4, min: 0.5, max: 3, step: 0.01, label: 'Width', hint: '1 = as wide as the shoulders. Wider = the cape spreads out and folds at the sides.' },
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
    wind: { type: 'number', default: 1.0, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = still air: the cape hangs straight. A little wind keeps it moving even when the character stands still.' },
    windDir: { type: 'number', default: 15, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', hint: 'Which way the wind comes from, around the character. 0 = from the front (the cape streams out behind), 80 = from its left side (the cape shows beside it from the front), 180 = from behind, -90 = from its right.' },
    gusts: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Gusts', hint: '0 = steady wind. Higher = the wind swells and drops and the cape ripples more.' },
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
    loopSeam: {
      advanced: true,
      type: 'enum',
      default: 'blend',
      absent: 'restart', // projects saved before this setting start over at every loop, as before
      label: 'Loop seam',
      group: 'Quality',
      hint: 'What happens when Loop brings you back to the start. Blend: the last moments ease into how the loop begins, so the cape never jumps. Start over: it jumps back to the start. No effect with Loop off.',
      options: [
        { value: 'blend', label: 'Blend' },
        { value: 'restart', label: 'Start over' },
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
    view: {
      type: 'enum',
      default: 'behind',
      label: 'View from',
      group: 'Built-in camera',
      hint: 'Which side the built-in camera looks from. Behind at an angle shows the whole cape. Ignored when a Camera is wired in.',
      options: [
        { value: 'behind', label: 'Behind at an angle' },
        { value: 'front', label: 'Front' },
        { value: 'side', label: 'Side' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 0.85, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
  },
  process: {
    ...NEURAL_PROCESS,
    signature: (p, inputs) => JSON.stringify(['cape-neural', p.wind, p.windDir, p.gusts, p.fabric, p.width, p.length, p.quality, inputs.character ?? '', inputs.color ?? '']),
    estimate: (p, project) => neuralEstimate(CAPE_POINTS[p.quality as string] ?? CAPE_POINTS.normal, Math.max(1, Math.round(project.duration * project.fps)), qualityOf(p.quality)),
    run: (job) =>
      runNeuralJob(job, job.params.solver, async () => {
        const p = job.params;
        const fps = Math.max(1, job.fps);
        const spec: CapeSpec = { width: p.width, length: p.length, fabric: fabricOf(p.fabric), quality: qualityOf(p.quality), fps };
        // the character at frame j, pulled when asked for (a still character costs a cheap pull each time)
        let last: ModelBody | null = null;
        const bodyAt = async (j: number): Promise<ModelBody> => {
          const pulled = await job.pull('character', { frame: j, quality: 'final' });
          try {
            const b = bodyOf(pulled.value as ModelValue | null) ?? last;
            if (!b) throw new Error(NEEDS_CHARACTER);
            return (last = b);
          } finally {
            pulled.release();
          }
        };
        const body0 = await bodyAt(0);
        const layout = capeLayout(body0, spec);
        let wind: ClothWind | null = null;
        const inputsAt = async (j: number): Promise<ClothFrame> => {
          const b = j === 0 ? body0 : await bodyAt(j);
          if (j === 0) wind = capeWind(b, p.wind, p.windDir, p.gusts);
          return { pins: capePins(b, layout), wind, colliders: capeColliders(b) };
        };
        return { fast: layout.settings, quality: spec.quality, key: neuralKey(p, CAPE_WARMUP), start: () => capeStart(body0, layout), warmup: CAPE_WARMUP, inputsAt };
      }),
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p, info) => (wantsNeural(p.solver) ? (info?.cached ? null : SOLVER_LIVE_WARNING) : p.quality === 'high' ? 'High quality cloth is slow to calculate and may stutter live. Pick Phone or Normal.' : null),
  },
  summary: (p, wired) =>
    wired?.has('character') ? `Cape on the character · ${WIND_WORDS(p.wind)} · ${wired?.has('color') ? 'your picture' : 'plain colour'}${wantsNeural(p.solver) ? ' · Neural' : ''}` : 'Wire a 3D Character in',
  async render(ctx) {
    const lit = applyCameraLight(ctx.params, ctx.in.camera);
    // the built-in camera moves around the character: the light goes with it, so the side we look at is lit
    const v = ctx.in.camera ? null : VIEWS[ctx.params.view as string] ?? VIEWS.behind;
    const p = v ? { ...lit, ...v, lightAzimuth: lit.lightAzimuth - v.viewAzimuth } : lit;
    const size = ctx.in.size ?? ctx.canvas;
    const wired = ctx.in.character && ctx.in.character.kind === 'model' ? ctx.in.character : null;
    if (!wired) {
      return { image: ctx.wants('image') ? await renderModelParts(ctx, p, size, ctx.in.camera, []) : null, model: ctx.wants('model') ? modelValue([]) : null };
    }
    const body = bodyOf(wired);
    if (!body) throw new Error(NEEDS_CHARACTER);

    const fps = Math.max(1, ctx.time.fps);
    const spec: CapeSpec = { width: p.width, length: p.length, fabric: fabricOf(p.fabric), quality: qualityOf(p.quality), fps };
    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const frame = ctx.time.loop ? ((ctx.time.frame % total) + total) % total : ctx.time.frame;
    // the character of simulated frame j: this render's comes in as the input, others are asked for at their own time (only when it moves)
    const moves = ctx.inputVaries('character');
    const bodyAt = async (j: number, fallback: ModelBody): Promise<ModelBody> =>
      j === ctx.time.frame || !moves ? body : bodyOf(await ctx.pull('character', { seconds: j / fps })) ?? fallback;
    // the layout comes from frame 0's body, so the pose of later frames cannot restart the run
    const body0 = await bodyAt(0, body);
    const layout = capeLayout(body0, spec);
    // Neural cloth plays what its Cache simulation stored; it is never worked out here. Until then (and when out of date) the XPBD cloth shows.
    let positions = await neuralClothFrame(ctx, p.solver, neuralClothSignature(layout.settings, spec.quality, neuralKey(p, CAPE_WARMUP)), layout.settings.nx * layout.settings.ny, spec.quality, frame, total);
    if (!positions) {
      let first: ModelBody | null = null;
      // blended over the loop seam, a moving character makes the run depend on how long the blend and the loop are
      const X = ctx.params.loopSeam === 'blend' && ctx.time.loop ? seamFrames(fps, total) : 0;
      const sig = clothSignature(layout.settings, JSON.stringify([p.wind, p.windDir, p.gusts, 50, ...(X && moves ? [X, total] : [])]), ctx.inputSignature('character'));
      const run = getClothRun(sig, { settings: layout.settings, start: () => capeStart(first ?? body0, layout), warmup: CAPE_WARMUP });
      let last = body0;
      const inputsAt = async (k: number): Promise<ClothFrame> => {
        const j = X ? seamInputFrame(k, total, X) : k;
        const b = j === 0 ? body0 : await bodyAt(j, last);
        last = b;
        if (k === 0) {
          first = b;
          run.memo.wind = capeWind(body0, p.wind, p.windDir, p.gusts);
        }
        return { pins: capePins(b, layout), wind: run.memo.wind as ClothWind, colliders: capeColliders(b) };
      };
      positions = await blendedPositions(run, frame, total, X, inputsAt);
    }
    if (!positions) throw new Error('The cape could not be simulated.');

    const pic = ctx.colorMaps?.color ?? null;
    const base = rgba(p.color);
    const material: ModelMaterial = {
      baseColor: pic ? [1, 1, 1, 1] : [base[0], base[1], base[2], 1],
      doubleSided: true,
      alphaMode: 'opaque',
      alphaCutoff: 0.5,
      texture: null,
    };
    const mesh = clothGridMesh(layout.settings.nx, layout.settings.ny, positions, { liveKey: ctx.path, material });
    const cape: ModelPart = { name: 'Cape', mesh, matrix: IDENTITY, shading: 'smooth', tint: { mode: 'model', color: [1, 1, 1, 1] }, material: withPictureColor(null, pic) };
    const parts = [...wired.parts, cape];
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, size, ctx.in.camera, parts) : null;
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
