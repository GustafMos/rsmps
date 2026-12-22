import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import type { ModelMaterial } from '../../lib/gen-model';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, type ModelPartParams } from '../../lib/model-value';
import { blendedPositions, clothSignature, getClothRun } from '../../lib/cloth/run';
import { seamFrames } from '../../lib/loop-seam';
import { fabricOf, qualityOf } from '../../lib/cloth/presets';
import { flagFrame, flagLayout, flagMesh, poleMesh, type FlagSpec } from '../../lib/cloth/flag';
import type { ModelPart } from '../../types';
import { neuralClothFrame, neuralClothSignature, neuralEstimate, NEURAL_PROCESS, runNeuralJob, SOLVER_GUIDE, SOLVER_KEYWORDS, SOLVER_LIVE_WARNING, SOLVER_PARAM, wantsNeural } from '../../lib/cloth/neural/node-solver';

/**
 * Flag: a flag on a pole that waves in the wind, simulated as real cloth (lib/cloth). It shows a waving flag as soon as it is added:
 * no wires needed. A picture or video wired into "Flag picture" is printed on the cloth (the picture's shape sets the flag's shape).
 *
 * It is one pure function of its settings and the frame: the cloth is simulated from frame 0 and every frame is kept (lib/cloth/run.ts,
 * like the Physics node), so playing, scrubbing and exporting give the same flag. With Loop on the frames repeat every loop; Loop seam =
 * Blend (the default) eases the end of the loop into its start, Start over (and projects from before the setting) jumps back.
 * The 3D Model output is the flag (and the pole) in a FIXED frame, so a 3D Scene frames it without shaking. A wired picture travels
 * with the model as a Material's Color map on the cloth part (ModelPart.material), which the 3D Scene draws.
 */
const WIND_WORDS = (w: number): string =>
  w <= 0 ? 'Hanging in still air' : w <= 2 ? 'Moving in a light breeze' : w <= 5 ? 'Waving in the wind' : w <= 8 ? 'Waving in a strong wind' : 'Whipping in a gale';

/** The cloth a Flag works out: the same for the picture on screen and for the Cache simulation job, so their signatures agree. */
function flagCloth(p: { wind: number; windDir: number; gusts: number; fabric: string; width: number; pole: boolean; quality: string }, fps: number, aspect: number) {
  const spec: FlagSpec = {
    // the shape is rounded so a video of nearly the same shape does not start the cloth over
    aspect: Math.round(aspect * 100) / 100,
    width: p.width,
    wind: p.wind,
    windDir: p.windDir,
    gusts: p.gusts,
    fabric: fabricOf(p.fabric),
    pole: p.pole,
    quality: qualityOf(p.quality),
    fps,
  };
  const layout = flagLayout(spec);
  const key = (warmup: number) => JSON.stringify([spec.windDir, spec.wind, spec.gusts, spec.pole, warmup]);
  // Neural cloth: a shorter run-up, because every frame of it costs far more (the flag still starts already flying)
  return { spec, layout, key, count: layout.settings.nx * layout.settings.ny };
}

export default defineNode({
  id: 'flag',
  title: 'Flag',
  category: 'generate',
  description:
    'A flag on a pole that waves in the wind, as real cloth. It waves the moment you add it. Wire any picture or video into Flag picture to print it on the flag. Give the 3D Model output to a 3D Scene to stand it next to other models.',
  keywords: ['flag', 'cloth', 'fabric', 'banner', 'wind', 'wave', 'waving', 'cloth simulation', 'textile', 'sail', 'curtain', 'pennant', 'flutter', 'pole', 'physics', 'silk', '3d', ...SOLVER_KEYWORDS],
  guide: {
    does: 'Shows a flag on a pole waving in the wind, and prints any picture or video on it. It uses real cloth, so it folds and ripples like fabric.',
    steps: [
      'Add Flag: a flag waves straight away. There is nothing to wire.',
      'Wire a picture or a video into Flag picture to put it on the flag. The flag takes the picture\'s shape, so nothing is stretched.',
      'Turn Wind up or down (0 = still air, the flag hangs down) and set Wind direction to choose which way it blows. Fabric changes how light and floppy the cloth is.',
      'Press Put in a 3D Scene to stand the flag next to other 3D models (it adds the scene and wires it for you). On a phone, set Quality to Phone. Every time you play or export, the flag moves the same way. '+SOLVER_GUIDE,
    ],
    seeAlso: ['scene-3d', 'camera', 'object-3d'],
  },
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  skippableOutputs: ['image'],
  defaultPins: ['color', 'wind'],
  params: {
    color: {
      type: 'color',
      default: [0.86, 0.17, 0.2, 1],
      label: 'Flag picture',
      perPixel: true,
      hint: 'Wire any picture or video to show it on the flag. Without one the flag is this plain colour.',
    },
    wind: { type: 'number', default: 4, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = still air: the flag hangs down. 10 = a gale.' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', hint: '0 = the flag streams to the right of its pole. 90 = away from you, -90 = toward you, 180 = to the left.' },
    gusts: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Gusts', hint: '0 = steady wind. Higher = the wind swells and drops and the flag ripples more.' },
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
    width: { type: 'number', default: 1.5, min: 0.3, max: 6, step: 0.05, label: 'Width', hint: 'How wide the flag is, in metres. The height follows the picture\'s shape.' },
    loopSeam: {
      advanced: true,
      type: 'enum',
      default: 'blend',
      absent: 'restart', // projects saved before this setting start over at every loop, as before
      label: 'Loop seam',
      group: 'Quality',
      hint: 'What happens when Loop brings you back to the start. Blend: the last moments ease into how the loop begins, so the flag never jumps. Start over: it jumps back to the start. No effect with Loop off.',
      options: [
        { value: 'blend', label: 'Blend' },
        { value: 'restart', label: 'Start over' },
      ],
    },
    pole: { type: 'bool', default: true, label: 'Pole', hint: 'Show the flagpole. Off: just the cloth.' },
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
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Place', hint: 'Scene units.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', group: 'Place', hint: 'Up is positive.' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Size', group: 'Place' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'Place', hint: 'Turn the whole flag and pole around.' },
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
    scale: { type: 'number', default: 1.2, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
  },
  process: {
    ...NEURAL_PROCESS,
    signature: (p, inputs) => JSON.stringify(['flag-neural', p.wind, p.windDir, p.gusts, p.fabric, p.width, p.pole, p.quality, inputs.color ?? '']),
    estimate: (p, project) => {
      const c = flagCloth(p, Math.max(1, project.fps), 1.5);
      return neuralEstimate(c.count, Math.max(1, Math.round(project.duration * project.fps)), c.spec.quality);
    },
    run: (job) =>
      runNeuralJob(job, job.params.solver, async () => {
        // the flag takes the shape of the picture printed on it (frame 0), as on screen
        const pic = await job.pull('color', { frame: 0, quality: 'final' });
        const v = pic.value as { kind?: string; width?: number; height?: number } | null;
        const aspect = v && v.kind === 'image' && v.height && v.width ? v.width / v.height : 1.5;
        pic.release();
        const c = flagCloth(job.params, Math.max(1, job.fps), aspect);
        return { fast: c.layout.settings, quality: c.spec.quality, key: c.key(c.layout.warmup), start: c.layout.start, warmup: c.layout.warmup, inputsAt: () => flagFrame(c.layout) };
      }),
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p, info) => (wantsNeural(p.solver) ? (info?.cached ? null : SOLVER_LIVE_WARNING) : p.quality === 'high' ? 'High quality cloth is slow to calculate and may stutter live. Pick Phone or Normal.' : null),
  },
  summary: (p, wired) => `${WIND_WORDS(p.wind)} · ${wired?.has('color') ? 'your picture' : 'plain colour'}${wantsNeural(p.solver) ? ' · Neural' : ''}`,
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const pic = ctx.colorMaps?.color ?? null;
    const fps = Math.max(1, ctx.time.fps);
    const c = flagCloth(p, fps, pic && pic.height > 0 ? pic.width / pic.height : 1.5);
    const { spec, layout } = c;

    // the cloth: from frame 0, one step per frame, every frame kept; a looping project shows the same frames each loop
    const total = Math.max(1, Math.round(ctx.time.loopSeconds * fps));
    const frame = ctx.time.loop ? ((ctx.time.frame % total) + total) % total : ctx.time.frame;
    // Neural cloth plays what its Cache simulation stored; it is never worked out here. Until then (and when out of date) the XPBD cloth shows.
    let positions = await neuralClothFrame(ctx, p.solver, neuralClothSignature(layout.settings, spec.quality, c.key(c.layout.warmup)), c.count, spec.quality, frame, total);
    if (!positions) {
      const run = getClothRun(clothSignature(layout.settings, c.key(layout.warmup)), { settings: layout.settings, start: layout.start, warmup: layout.warmup });
      // the wind does not depend on the frame, so the run is the same run blended or not: only which of its frames show differs
      const X = ctx.params.loopSeam === 'blend' && ctx.time.loop ? seamFrames(fps, total) : 0;
      positions = await blendedPositions(run, frame, total, X, () => flagFrame(layout));
    }
    if (!positions) throw new Error('The flag could not be simulated.');

    const base = rgba(p.color);
    const material: ModelMaterial = {
      baseColor: pic ? [1, 1, 1, 1] : [base[0], base[1], base[2], 1],
      doubleSided: true,
      alphaMode: 'opaque',
      alphaCutoff: 0.5,
      texture: null,
    };
    const place: ModelPartParams & { autoFit: false } = {
      autoFit: false,
      posX: p.posX, posY: p.posY, posZ: p.posZ,
      objectScale: p.objectScale,
      rotX: 0, rotY: p.rotY, rotZ: 0,
      spinX: 0, spinY: 0, spinZ: 0,
      shading: 'smooth',
      colorMode: 'model',
    };
    const cloth: ModelPart = { name: 'Flag', ...modelPart(flagMesh(layout, positions, ctx.path, material), place, ctx.time), material: withPictureColor(null, pic) };
    const parts: ModelPart[] = [cloth];
    if (p.pole) parts.push({ name: 'Pole', ...modelPart(poleMesh(layout), place, ctx.time) });

    const image = ctx.wants('image') ? await renderModelParts(ctx, p, size, ctx.in.camera, parts) : null;
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
