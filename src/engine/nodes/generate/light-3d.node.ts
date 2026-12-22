import { defineNode } from '../../define';
import type { LightSpec } from '../../lib/lights';
import { rgba, rotationZYX } from '../../lib/gen-common';
import { renderModelPartsFull, type PartsDrawParams } from '../../lib/model-render';
import { lightPart, modelValue } from '../../lib/model-value';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { loopNoise1D } from '../../lib/util-wave';
import type { ModelPart, MotionValue } from '../../types';

/**
 * 3D Light: a lamp for a 3D Scene (point, spot or area). It travels on the 3D Model wire as a part with no triangles (`ModelPart.light`,
 * lib/lights.ts), so it is wired, moved and grouped like any model. Its own picture is a ball on a floor lit by this lamp alone.
 * The lamp itself is not drawn: put a glowing bulb there to see it (anything closer than Size does not block its light).
 */

const srgbToLin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const unit = (v: readonly number[], fallback: [number, number, number]): [number, number, number] => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 1e-6 ? [v[0] / n, v[1] / n, v[2] / n] : fallback;
};
const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export interface LightParams {
  kind: string; color: readonly number[]; brightness: number; reach: number;
  posX: number; posY: number; posZ: number; aimX: number; aimY: number; aimZ: number;
  cone: number; coneSoftness: number; width: number; height: number; size: number; shadows: boolean; flicker: number;
}

/** How bright a flickering lamp is at this point of the loop (1 = as set). The same numbers every time, and it comes round. */
export function flickerAt(amount: number, phase: number, loopSeconds: number): number {
  if (!(amount > 0)) return 1;
  // about six wobbles a second, on a circle through the noise so the end meets the start
  const radius = Math.max(1, loopSeconds * 1.5);
  return 1 - Math.min(1, amount) * (0.7 * loopNoise1D(phase, radius, 3) + 0.3 * loopNoise1D(phase, radius * 2.7, 11));
}

/** The lamp as a part: the light in its own space (place and aim from the settings), moved and turned about itself by a Motion. */
export function lightModel(p: LightParams, motion: MotionValue | null, strength: number): ModelPart {
  const pos: [number, number, number] = [p.posX, p.posY, p.posZ];
  const dir = unit([p.aimX - p.posX, p.aimY - p.posY, p.aimZ - p.posZ], [0, -1, 0]);
  // the area light's "width" lies level where it can
  const right = unit(cross(dir, [0, 1, 0]), [1, 0, 0]);
  const up = cross(right, dir);
  const c = rgba(p.color);
  const kind = p.kind === 'spot' || p.kind === 'area' ? p.kind : 'point';
  const b = Math.max(0, p.brightness) * strength;
  const outer = (Math.min(170, Math.max(1, p.cone)) * Math.PI) / 360;
  const light: LightSpec = {
    kind,
    pos,
    dir,
    color: [srgbToLin(c[0]) * b, srgbToLin(c[1]) * b, srgbToLin(c[2]) * b],
    reach: Math.max(0.01, p.reach),
    coneCos: [Math.cos(outer * (1 - Math.min(1, Math.max(0, p.coneSoftness)))), Math.cos(outer)],
    size: kind === 'area' ? Math.max(p.width, p.height) / 2 : Math.max(0, p.size),
    width: Math.max(0.01, p.width),
    height: Math.max(0.01, p.height),
    right,
    up,
    shadows: p.shadows !== false,
  };
  let matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (motion) {
    const r = rotationZYX(motion.rot[0], motion.rot[1], motion.rot[2]); // row-major
    // turned about the lamp's own place, then moved
    const t = [0, 1, 2].map((i) => pos[i] + motion.pos[i] - (r[i * 3] * pos[0] + r[i * 3 + 1] * pos[1] + r[i * 3 + 2] * pos[2]));
    matrix = [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, t[0], t[1], t[2], 1];
  }
  return lightPart(light, matrix);
}

// the preview's stage: a ball resting on a floor
const BALL = 0.35;
const stage = (): ModelPart[] => {
  const ball = primitiveMesh('sphere')!;
  const floor = primitiveMesh('plane')!;
  const s = BALL / ball.bounds.max[1];
  const f = 1.6 / floor.bounds.max[0];
  const tint = (c: number): ModelPart['tint'] => ({ mode: 'override', color: [c, c, c, 1] });
  return [
    { mesh: floor, matrix: [f, 0, 0, 0, 0, f, 0, 0, 0, 0, f, 0, 0, -BALL - floor.bounds.max[1] * f, 0, 1], tint: tint(0.75) },
    { mesh: ball, matrix: [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1], tint: tint(0.85) },
  ];
};

const PREVIEW: PartsDrawParams = {
  lightAzimuth: 0, lightElevation: 45, ambient: 0.04, sun: 0, specular: 0.35, gloss: 32, cel: false, celSteps: 3,
  cameraType: 'perspective', fov: 30, x: 0.5, y: 0.52, scale: 1.5, viewAzimuth: 0, viewElevation: 28,
};

const spot = (p: Record<string, unknown>) => p.kind === 'spot';
const area = (p: Record<string, unknown>) => p.kind === 'area';
const aimed = (p: Record<string, unknown>) => p.kind === 'spot' || p.kind === 'area';

export default defineNode({
  id: 'light-3d',
  title: '3D Light',
  category: 'generate',
  description: 'A lamp for a 3D Scene: a point light (a bulb), a spot (a desk lamp or a torch) or an area light (a window or a softbox), with its own color and soft shadows. Wire its 3D Model output into a 3D Scene.',
  keywords: ['light', 'lamp', 'bulb', 'spotlight', 'spot', 'point light', 'area light', 'window', 'softbox', 'torch', 'lantern', 'street lamp', 'night', 'glow', 'shadow', 'candle', 'flicker'],
  guide: {
    does: 'A lamp that lights the models of a 3D Scene. Its own picture shows a ball on a floor lit by this lamp only.',
    steps: [
      'Wire the 3D Model output into the 3D Models of a 3D Scene (or press Add a light on the 3D Scene: it does that for you).',
      'Pick Light (Point, Spot or Area), Color and Brightness, and place it with Position. Spot and Area look at the Aim point.',
      'For a night look, turn Sunlight and Ambient light down on the 3D Scene. The lamp itself is not drawn: put a small glowing ball there if it should be seen.',
      'Wire a Motion into Motion to swing or carry the lamp; Flicker makes it waver like a candle.',
    ],
    seeAlso: ['scene-3d', 'material', 'fog-3d'],
  },
  inputs: {
    motion: { type: 'motion', label: 'Motion' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { model: { type: 'model', label: '3D Model' }, image: { type: 'image', label: 'Image' } },
  previewOutput: 'image',
  params: {
    kind: {
      type: 'enum',
      default: 'point',
      label: 'Light',
      options: [
        { value: 'point', label: 'Point' },
        { value: 'spot', label: 'Spot' },
        { value: 'area', label: 'Area' },
      ],
      hint: 'Point shines all round (a bulb). Spot shines in a cone (a desk lamp, a torch). Area is a glowing rectangle that lights what is in front of it (a window, a softbox).',
    },
    color: { type: 'color', default: [1, 0.9, 0.76, 1], label: 'Color' },
    brightness: { type: 'number', default: 2.5, min: 0, max: 50, step: 0.05, label: 'Brightness', hint: 'Light falls off with distance: a lamp twice as far away needs about four times as much.' },
    reach: { type: 'number', default: 8, min: 0.1, max: 100, step: 0.1, label: 'Reach', hint: 'No light beyond this distance. It fades smoothly to nothing there.' },
    posX: { type: 'number', default: -0.7, min: -20, max: 20, step: 0.01, label: 'Position X', group: 'Place' },
    posY: { type: 'number', default: 0.9, min: -20, max: 20, step: 0.01, label: 'Position Y', group: 'Place' },
    posZ: { type: 'number', default: -0.6, min: -20, max: 20, step: 0.01, label: 'Position Z', group: 'Place', hint: 'Less than 0 is toward the built-in camera of the 3D Scene.' },
    aimX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, label: 'Aim X', group: 'Place', visibleIf: aimed },
    aimY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, label: 'Aim Y', group: 'Place', visibleIf: aimed },
    aimZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, label: 'Aim Z', group: 'Place', visibleIf: aimed, hint: 'The point the light looks at.' },
    cone: { type: 'number', default: 60, min: 1, max: 170, step: 1, unit: 'deg', label: 'Cone', hint: 'How wide the spot opens.', visibleIf: spot },
    coneSoftness: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Cone softness', hint: '0 = a hard edge, 1 = fades all the way from the middle.', visibleIf: spot },
    width: { type: 'number', default: 0.8, min: 0.01, max: 20, step: 0.01, label: 'Width', visibleIf: area },
    height: { type: 'number', default: 0.5, min: 0.01, max: 20, step: 0.01, label: 'Height', visibleIf: area },
    size: { type: 'number', default: 0.08, min: 0, max: 2, step: 0.005, label: 'Size', hint: 'How big the glowing part is: bigger gives softer shadows. Nothing closer than this blocks the light, so a bulb model may sit around it.', visibleIf: (p) => p.kind !== 'area' },
    shadows: { type: 'bool', default: true, label: 'Shadows', hint: 'The normal picture draws the shadows of up to 4 lamps (the brightest); Raytraced draws all.' },
    flicker: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Flicker', advanced: true, hint: 'Wavers the brightness like a candle or a bad tube. The same every time, and it loops.' },
  },
  summary: (p, wired) => {
    const what = p.kind === 'spot' ? 'Spot' : p.kind === 'area' ? 'Area light' : 'Point light';
    return p.brightness > 0 ? `${what} · wire 3D Model into a 3D Scene${wired?.has('motion') ? ' · moved by Motion' : ''}` : `${what} is off: raise Brightness`;
  },
  async render(ctx) {
    const p = ctx.params;
    const strength = p.flicker > 0 ? flickerAt(p.flicker, ctx.time.phase, ctx.time.loopSeconds) : 1;
    const part = lightModel(p, ctx.in.motion ?? null, strength);
    const model = modelValue([part]);
    if (!ctx.wants('image')) return { model, image: null };
    // a wired Camera looks at the stage; else a view from the front and a little above
    const r = await renderModelPartsFull(ctx, PREVIEW, ctx.canvas, ctx.in.camera ?? null, [...stage(), part]);
    return { model, image: r.image };
  },
});

