import { defineNode } from '../../define';
import { depthHeuristicDefaults, renderDepthHeuristic } from '../../lib/depth-heuristic';
import { depthFor, layersOf } from '../../lib/layers';
import { lampsOf, type LightSpec } from '../../lib/lights';
import { relight, RELIGHT_CAMERA, VIDEO_LAMP } from '../../lib/relight';
import type { CameraValue, ImageValue, MaskValue, ModelValue } from '../../types';

/**
 * Relight: new 3D light on a picture or video, using its depth (lib/relight.ts). The lamps are the Light node's, the same ones a 3D Scene
 * takes (they travel on the 3D Model wire). With nothing wired it lights a ball, so it shows what it does when added; with a picture but no
 * Light it uses one warm key light from the upper left.
 */

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** The light used while no Light is wired: VIDEO_LAMP as the lamp the Light node would make of it. */
const KEY_LIGHT: LightSpec = {
  kind: 'point',
  pos: [VIDEO_LAMP.posX, VIDEO_LAMP.posY, VIDEO_LAMP.posZ],
  dir: [0.474, -0.533, 0.701],
  color: [lin(VIDEO_LAMP.color[0]) * VIDEO_LAMP.brightness, lin(VIDEO_LAMP.color[1]) * VIDEO_LAMP.brightness, lin(VIDEO_LAMP.color[2]) * VIDEO_LAMP.brightness],
  reach: VIDEO_LAMP.reach,
  coneCos: [-1, -1],
  size: VIDEO_LAMP.size,
  width: 0.8,
  height: 0.5,
  right: [0.83, 0, -0.56],
  up: [0, 1, 0],
  shadows: true,
};

export default defineNode({
  id: 'relight',
  title: 'Relight',
  category: 'composite',
  description:
    'Lights a video or photo again, from any direction, using its depth: soft directional light, shadows, shine and a glow in the air. Wire your picture and a depth map (Live Depth or AI Depth), then wire Light nodes to place the lamps.',
  keywords: ['lighting', 'relight', 'light', 'shadows', 'key light', 'rim light', 'neon', 'glow', 'mood', 'day to night', 'depth'],
  guide: {
    does: 'Puts new light on a video or photo, with shadows, as if lamps stood in the scene.',
    steps: [
      'Right-click your video or picture and pick "Relight this". Or wire it into Image and a depth map into Depth.',
      'Drag the lamp on the picture, and use the handle beside it to take it behind the subject. Three-point light (Do more) adds a classic set.',
      'Turn Original light down for a night look, and Light in the air up to see beams.',
    ],
    needs: [{ input: 'image', hint: 'The video or photo to light.' }],
    seeAlso: ['light-3d', 'depth-live', 'depth-ai'],
  },
  inputs: {
    image: { type: 'image', label: 'Image' },
    depth: { type: 'image', label: 'Depth' },
    lights: { type: 'model', multi: true, label: 'Lights', addLabel: '+ add light' },
    mask: { type: 'mask', label: 'Only here' },
    camera: { type: 'camera', label: 'Camera', visibleIf: (p) => p.useCamera === true },
  },
  outputs: { image: { type: 'image', label: 'Image' }, light: { type: 'image', label: 'Light pass' } },
  optionalOutputs: ['light'],
  previewOutput: 'image',
  params: {
    keep: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Original light', hint: 'How much of the picture’s own light stays. 0 is dark except for your lamps.' },
    haze: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.01, label: 'Light in the air', hint: 'Glow around each lamp, as in haze or smoke. Things in front of a lamp hide it.' },
    shadows: { type: 'bool', default: true, label: 'Shadows' },
    shininess: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Shininess', hint: 'Highlights on the surfaces, as on skin or wet things.' },
    relief: { advanced: true, type: 'number', default: 2, min: 0.1, max: 8, softMax: 5, step: 0.05, label: 'Depth amount', group: 'Shape', hint: 'How deep the depth map is in 3D. More gives stronger shading and longer shadows. Not used with the depth a 3D Scene sends along (Output AOVs): that one is exact.' },
    smooth: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Smoothness', group: 'Shape', hint: 'Evens out a grainy or stepped depth map without crossing its edges.' },
    detail: { advanced: true, type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Surface detail', group: 'Shape', hint: 'Takes fine relief from the brightness of the picture.' },
    round: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Round edges', group: 'Shape', hint: 'Rounds off the outlines of near things, so a lamp behind them draws a rim of light.' },
    thickness: { advanced: true, type: 'number', default: 0.8, min: 0.05, max: 4, softMax: 2, step: 0.05, label: 'Shadow thickness', group: 'Shape', hint: 'How thick things are taken to be when they cast shadows.', visibleIf: (p) => p.shadows !== false },
    useCamera: { advanced: true, type: 'bool', default: false, label: 'Use a camera', group: 'View', hint: 'Show a socket where you wire a 3D Camera that matches the one your picture was made with.' },
  },
  summary: (p, wired) => {
    if (!wired) return 'Relight';
    if (!wired.has('image')) return 'Wire a picture into Image';
    if (!wired.has('lights')) return 'Wire a Light in to aim it';
    return `Original light ${Math.round(p.keep * 100)}%`;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const picture = ctx.in.image as ImageValue | null;
    const mask = ctx.in.mask as MaskValue | null;
    let depth = depthFor(ctx.in.depth as ImageValue | null, picture);
    // the picture's own depth layer (3D Scene, Output AOVs) is an exact render: +-2 units about the camera's target, along the ray
    const exact = !ctx.in.depth && !!picture && !!layersOf(picture).depth;
    let guessed: ImageValue | null = null;
    if (!depth && picture) {
      // the instant guess. A live source would have to be read back for its subject on every frame, so it goes without.
      const params = depthHeuristicDefaults();
      if (ctx.inputIsLive('image')) params.subject = 0;
      // the sharpness and haze cues leave soft blobs, which new light shows up as dents (in skies above all): position and subject only
      params.focus = 0;
      params.haze = 0;
      const guess = await renderDepthHeuristic(
        {
          gpu,
          nodeId: ctx.nodeId,
          item: ctx.item,
          inputSignature: (i) => ctx.inputSignature(i as 'image'),
          inputVaries: (i) => ctx.inputVaries(i as 'image'),
          pull: (i, at) => ctx.pull(i as 'image', at),
          wants: () => false,
          in: { image: picture },
        },
        params,
      );
      depth = guessed = guess.depth;
      ctx.note('Depth is a guess: wire Live Depth or AI Depth into Depth');
    }
    const wired = ((ctx.in.lights as (ModelValue | null)[] | null) ?? []).filter((m): m is ModelValue => !!m);
    let lamps: LightSpec[] = [KEY_LIGHT];
    if (wired.length) {
      lamps = lampsOf(wired.flatMap((m) => m.parts));
      if (!lamps.length) ctx.note('No light in what is wired to Lights');
    }
    let camera = (p.useCamera ? (ctx.in.camera as CameraValue | null) : null) ?? RELIGHT_CAMERA;
    if (camera.projection !== 'perspective' && camera.projection !== 'orthographic') {
      ctx.note('This lens is treated as a normal (perspective) one');
      camera = { ...camera, projection: 'perspective' };
    }
    // a guessed depth has soft blobs (skies above all): smoothed more, and taken half as deep
    const rough = !!guessed || (depth as ImageValue | null)?.quickGuess === true;
    const { width, height, unit } = picture ?? depth ?? ctx.canvas;
    const out = relight(gpu, {
      picture,
      depth,
      mask,
      size: { width, height, unit: picture || depth ? (unit ?? 1) : ctx.unitFor(width, height) },
      camera,
      lamps,
      final: ctx.quality === 'final',
      relief: exact ? 4 : rough ? p.relief / 2 : p.relief,
      ray: exact,
      smooth: rough ? Math.max(1, p.smooth * 2) : p.smooth,
      detail: p.detail,
      round: p.round,
      thickness: p.thickness,
      shadows: p.shadows,
      keep: p.keep,
      haze: p.haze,
      shininess: p.shininess,
      wantPass: ctx.wants('light'),
    });
    if (guessed) gpu.recycle(guessed);
    return { image: out.image, light: out.light };
  },
});
