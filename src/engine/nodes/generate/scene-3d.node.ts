import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { renderModelParts } from '../../lib/model-render';
import type { ModelPart } from '../../types';

/**
 * 3D Scene: draws every model wired into `models` (the 3D Model output of 3D Object, 3D Character and 3D Modeler) in ONE picture
 * with one shared depth buffer, so they hide behind each other correctly. It only knows what is wired into it: each part carries
 * its own place (see lib/model-value.ts), the camera and the light come from this node (or a wired Camera). Without a Camera the
 * built-in one frames all parts, so a first scene is in view without touching a setting.
 * LIMITS: no depth output yet; Material, wireframe and Deform of the source nodes are not carried by the wire.
 */
export default defineNode({
  id: 'scene-3d',
  title: '3D Scene',
  category: 'generate',
  description: 'Puts several 3D models in one picture so they hide behind each other correctly. Wire the 3D Model output of 3D Objects, 3D Characters and 3D Modelers into it.',
  keywords: ['scene', '3d', 'models', 'combine', 'together', 'group', 'world', 'stage', 'character', 'cube', 'depth', 'occlusion', 'merge'],
  guide: {
    does: 'Draws several 3D models together, in one picture, as real 3D: a model in front hides the one behind it.',
    steps: [
      'On a 3D Object, 3D Character, 3D Modeler, Flag, Cape or Cloth, press Put in a 3D Scene. It adds this node and wires the model in for you. (By hand: turn on the 3D Model output of that node and wire it into 3D Models.)',
      'Add more models with + add model, or press Put in a 3D Scene on another node. Each keeps its own place, size and turn: move it on its own node.',
      'Wire a Camera into Camera to look from somewhere else. Without one, the picture frames all the models for you.',
      'Set the light here. It lights every model in the scene the same.',
    ],
    needs: [{ input: 'models', hint: 'Wire the 3D Model output of a 3D Object, 3D Character or 3D Modeler in.' }],
    seeAlso: ['object-3d', 'character-3d', 'modeler-3d', 'camera'],
  },
  inputs: {
    models: { type: 'model', multi: true, label: '3D Models', addLabel: '+ add model' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', hint: 'Position in the frame (built-in camera only).', group: 'Built-in camera' },
    scale: { type: 'number', default: 0.8, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', hint: 'How much of the frame all the models fill together. Ignored when a Camera is wired in.' },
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
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', hint: 'Higher = camera closer, stronger perspective.', visibleIf: (p) => p.cameraType === 'perspective' },
    ...LIGHT_PARAMS,
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
  },
  summary: (p, wired) => (wired?.has('models') ? `Drawing the wired models together${p.groundShadow ? ' · ground shadow' : ''}` : 'Wire 3D Models in'),
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const parts: ModelPart[] = (ctx.in.models ?? []).flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
    return { image: await renderModelParts(ctx, p, size, ctx.in.camera, parts) };
  },
});
