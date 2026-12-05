import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, type ModelPartParams } from '../../lib/model-value';
import { cachedRockMesh, rockKindOf, type RockColor, type RockShape } from '../../lib/environment/rock-gen';
import type { ModelPart } from '../../types';

/**
 * Rock: a procedural rock or stone (lib/environment/rock-gen.ts). It draws itself as soon as it is added, framed and lit on a transparent
 * background, like the Flag. A picture wired into "Rock color" is wrapped round the stone (box-projected, so no stretching on the sides).
 * The 3D Model output holds one rock per Variant (seeds Seed .. Seed + Variants - 1, each part tagged `variant`), all standing on y = 0 at the
 * origin, for a node that scatters copies. The node's own picture shows the variants side by side.
 */
const KIND_NAMES: Record<string, string> = { boulder: 'boulder', pebble: 'pebble', slab: 'flat slab', standing: 'standing stone', shard: 'sharp shard' };

const ground = { ...GROUND_PARAMS, groundShadow: { ...GROUND_PARAMS.groundShadow, default: true } };

export default defineNode({
  id: 'rock',
  title: 'Rock',
  category: 'environment',
  description:
    'A rock or stone, made for you: a boulder, pebble, flat slab, standing stone or sharp shard. It looks right the moment you add it. Wire a picture into Rock color to wrap it on the stone. Give the 3D Model output to a 3D Scene, or to a node that scatters copies.',
  keywords: ['rock', 'stone', 'boulder', 'pebble', 'slab', 'standing stone', 'menhir', 'crystal', 'shard', 'cliff', 'environment', 'nature', 'moss', 'landscape', 'terrain', 'scatter', '3d'],
  guide: {
    does: 'Makes a rock for you and draws it on a see-through background. Pick a Kind, change the Seed to get a different stone of the same kind.',
    steps: [
      'Add Rock: a grey boulder shows straight away. There is nothing to wire.',
      'Pick a Kind (Boulder, Pebble, Flat slab, Standing stone, Sharp shard) and try other Seeds until you like the shape.',
      'Roughness bumps the surface. Sharp edges turns a smooth, worn stone into one with many flat cut faces.',
      'Moss grows green on the top of the stone. Wire a picture of rock into Rock color to cover the stone with it.',
      'Set Variants to 5 to make five different rocks in one 3D Model: wire it to a 3D Scene or a scatter node and every copy picks one of them.',
    ],
    seeAlso: ['scene-3d', 'camera', 'object-3d'],
  },
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['image', 'model'],
  defaultPins: ['kind', 'seed'],
  params: {
    kind: {
      type: 'enum',
      default: 'boulder',
      label: 'Kind',
      hint: 'The sort of stone. It sets the proportions; the other settings fine-tune it.',
      options: [
        { value: 'boulder', label: 'Boulder' },
        { value: 'pebble', label: 'Pebble' },
        { value: 'slab', label: 'Flat slab' },
        { value: 'standing', label: 'Standing stone' },
        { value: 'shard', label: 'Sharp shard' },
      ],
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives another stone of the same kind.' },
    rockSize: { type: 'number', default: 1, min: 0.05, max: 20, step: 0.05, scrubSpan: 4, label: 'Size', hint: 'How long the longest side of the rock is, in metres.' },
    roughness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Roughness', hint: '0 = smooth like a river stone. 1 = very bumpy.' },
    sharp: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Sharp edges', hint: '0 = smooth and worn. 1 = many flat, sharp-edged cut faces.' },
    color: {
      type: 'color',
      default: [0.5, 0.49, 0.47, 1],
      label: 'Rock color',
      perPixel: true,
      hint: 'Wire a picture of rock into this to cover the stone with it. Without one the rock is this plain colour.',
    },
    moss: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Moss', hint: '0 = bare rock. Higher grows green moss on the top of the stone.' },
    variants: { type: 'number', default: 1, min: 1, max: 12, step: 1, integer: true, label: 'Variants', hint: 'How many different rocks to make. The 3D Model output holds all of them; a scatter node picks one for each copy.' },
    mossColor: { type: 'color', default: [0.3, 0.4, 0.16, 1], label: 'Moss color', advanced: true, group: 'Look' },
    variation: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Color variation', advanced: true, group: 'Look', hint: 'Patchy light and dark areas on the stone.' },
    flatShaded: { type: 'bool', default: false, label: 'Flat faces', advanced: true, group: 'Look', hint: 'Show every little face with its own flat shade, like a low-poly stone.' },
    detail: {
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      advanced: true,
      group: 'Look',
      hint: 'More detail = a rounder, finer surface but more triangles. Use Low on a phone.',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    stretchX: { type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Stretch wide', advanced: true, group: 'Shape', hint: 'Makes the rock wider or thinner than its kind.' },
    stretchY: { type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Stretch tall', advanced: true, group: 'Shape' },
    stretchZ: { type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Stretch deep', advanced: true, group: 'Shape' },
    ...LIGHT_PARAMS,
    ...LIGHT_FROM_CAMERA_PARAM,
    ...ground,
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      group: 'Built-in camera',
      advanced: true,
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', advanced: true, visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', advanced: true, hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', group: 'Built-in camera', advanced: true },
    scale: { type: 'number', default: 1, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', advanced: true, hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
    viewAzimuth: { type: 'number', default: -25, min: -180, max: 180, step: 1, unit: 'deg', label: 'View turn', group: 'Built-in camera', advanced: true, hint: 'Walk around the rock. Ignored when a Camera is wired in.' },
    viewElevation: { type: 'number', default: 18, min: -80, max: 85, step: 1, unit: 'deg', label: 'View height', group: 'Built-in camera', advanced: true, hint: 'Look from higher up or lower down. Ignored when a Camera is wired in.' },
  },
  summary: (p, wired) => {
    const n = Math.max(1, Math.round(p.variants));
    return `${n > 1 ? `${n} ` : 'A '}${KIND_NAMES[p.kind] ?? 'rock'}${n > 1 ? 's' : ''} · ${wired?.has('color') ? 'your picture' : 'plain colour'}${p.moss > 0 ? ' · mossy' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const size = ctx.in.size ?? ctx.canvas;
    const pic = ctx.colorMaps?.color ?? null;
    const n = Math.min(12, Math.max(1, Math.round(p.variants)));
    const base: Omit<RockShape, 'seed'> = {
      kind: rockKindOf(p.kind),
      size: p.rockSize,
      roughness: p.roughness,
      sharp: p.sharp,
      detail: p.detail === 'low' || p.detail === 'high' ? p.detail : 'normal',
      stretch: [p.stretchX, p.stretchY, p.stretchZ],
      flat: p.flatShaded,
    };
    const place: ModelPartParams & { autoFit: false } = {
      autoFit: false, posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, shading: 'smooth', colorMode: 'model',
    };
    const material = withPictureColor(null, pic);
    const parts: ModelPart[] = [];
    for (let i = 0; i < n; i++) {
      const seed = Math.round(p.seed) + i;
      const color: RockColor = { color: p.color, pictured: !!pic, moss: p.moss, mossColor: p.mossColor, variation: p.variation, seed };
      const part = modelPart(cachedRockMesh({ ...base, seed }, color), place, ctx.time);
      parts.push({ ...part, variant: i, ...(material ? { material } : {}) });
    }
    // the node's own picture: all the rocks side by side (the 3D Model keeps every rock at the origin)
    const gap = p.rockSize * 1.1;
    const cols = n <= 3 ? n : Math.ceil(n / 2);
    const drawn = parts.map((q, i) => {
      if (n === 1) return q;
      const col = i % cols, row = Math.floor(i / cols);
      const rows = Math.ceil(n / cols);
      const seed = Math.round(p.seed) + i;
      const color: RockColor = { color: p.color, pictured: !!pic, moss: p.moss, mossColor: p.mossColor, variation: p.variation, seed };
      const shifted = modelPart(cachedRockMesh({ ...base, seed }, color), { ...place, posX: (col - (cols - 1) / 2) * gap, posZ: (row - (rows - 1) / 2) * gap }, ctx.time);
      return { ...shifted, ...(material ? { material } : {}) };
    });
    const image = !ctx.wants('image') ? null : await renderModelParts(ctx, p, size, ctx.in.camera, drawn);
    return { image, model: ctx.wants('model') ? modelValue(parts) : null };
  },
});
