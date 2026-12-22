import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { framedCamera, VIEW_PARAMS } from '../../lib/path-model-draw';
import { tubeMesh, type TubeProfile } from '../../lib/path-tube';
import type { ModelPart, PathValue } from '../../types';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const PROFILES: { value: TubeProfile; label: string }[] = [
  { value: 'round', label: 'Round tube' },
  { value: 'ribbon', label: 'Flat ribbon' },
  { value: 'square', label: 'Square bar' },
];

/**
 * Tube Along Path: a real 3D mesh (tube, ribbon or square bar) swept along a Path. It is drawn at once with a built-in camera that frames it,
 * and the same mesh leaves as a 3D Model (built only when that output is wired). `grow` builds only the first part of the path, so a wired
 * number draws the tube on.
 */
export default defineNode({
  id: 'tube-path',
  title: 'Tube Along Path',
  category: 'curve',
  description: 'Turns a Path into a real 3D tube, flat ribbon or square bar that follows it. Make it grow along the path to draw it on. The 3D Model output goes into a 3D Scene or another 3D node.',
  keywords: ['tube', 'pipe', 'rope', 'wire', 'cable', 'ribbon', 'sweep', 'extrude along', 'neon', 'tentacle', 'snake', 'rail', 'road', 'track', 'noodle', 'path', 'curve', '3d', 'grow', 'draw on', 'thick line'],
  guide: {
    does: 'Gives a path real thickness: a 3D tube, flat ribbon or square bar that follows the curve. It shows as a picture straight away.',
    steps: [
      'Wire a Path into Path (from 3D Path, or from Draw Path through a 3D Path). The tube appears.',
      'Pick Round tube, Flat ribbon or Square bar, and set Thickness. End thickness below 1 makes it taper like a tentacle or tail.',
      'To draw it on, wire a number that goes from 0 to 1 into How much (an LFO node does it). Without a wire, 1 = all of it.',
      'Optional: wire a Camera to look from somewhere else. To stand it next to other 3D models, wire the 3D Model output into a 3D Scene.',
    ],
    needs: [{ input: 'path', hint: 'Wire a path into Path (from 3D Path or Draw Path).' }],
    seeAlso: ['path-3d', 'draw-path', 'scene-3d', 'copies-path'],
  },
  inputs: {
    path: { type: 'path', label: 'Path', required: true },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  defaultPins: ['grow'],
  params: {
    profile: { type: 'enum', default: 'round', options: PROFILES, label: 'Shape', hint: 'Round tube, a flat ribbon (wide, lying flat on a level path) or a square bar.' },
    radius: { type: 'number', default: 0.12, min: 0.005, max: 5, softMax: 1, step: 0.005, scrubSpan: 1, label: 'Thickness', hint: 'How thick it is (half the width of a round tube), in scene units. A 3D Path of Size 3 is 3 units wide.' },
    taper: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'End thickness', hint: '1 = the same all along. 0 = it narrows to a point. 2 = it swells to twice as thick.' },
    grow: { type: 'number', default: 1, min: 0, max: 1, step: 0.001, label: 'How much of it', hint: '0 = nothing yet, 1 = the whole path. Wire an LFO node (From 0, To 1) to draw it on.' },
    color: { type: 'color', default: [0.2, 0.85, 1, 1], label: 'Color' },
    flat: { type: 'bool', default: false, label: 'Flat color', hint: 'Shows the color as it is, like a neon tube, with no light and shade.' },
    sides: { type: 'number', default: 12, min: 3, max: 48, step: 1, integer: true, advanced: true, label: 'Smoothness', hint: 'Corners round the tube. More = rounder and heavier.', visibleIf: (p) => p.profile === 'round' },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    const what = PROFILES.find((s) => s.value === p.profile)?.label ?? 'Tube';
    return `${what} · thickness ${Math.round(p.radius * 1000) / 1000}${p.grow < 1 ? ` · ${Math.round(p.grow * 100)}% drawn` : ''}${p.taper !== 1 ? ' · tapered' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const path = ctx.in.path as PathValue;
    const size = ctx.in.size ?? ctx.canvas;
    const mesh = tubeMesh(path, { profile: p.profile as TubeProfile, radius: p.radius, sides: p.sides, taper: p.taper, grow: p.grow });
    const c = rgba(p.color);
    const part: ModelPart = { name: 'Tube', mesh, matrix: IDENTITY.slice(), shading: p.flat ? 'unlit' : 'smooth', tint: { mode: 'tint', color: [c[0], c[1], c[2], c[3]] } };
    const parts = mesh.triangleCount > 0 ? [part] : [];
    // the built-in camera looks at the WHOLE path (not the part grown so far), so the picture does not zoom while it draws on
    const camera = ctx.in.camera ?? framedCamera(p, path.pts, p.radius * 2 * Math.max(1, p.taper), size.width, size.height);
    const image = await renderModelParts(ctx, p, size, camera, parts);
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
