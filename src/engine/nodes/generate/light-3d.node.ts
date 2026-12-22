import { defineNode } from '../../define';
import type { LightSpec } from '../../lib/lights';
import { rgba, rotationZYX } from '../../lib/gen-common';
import { renderModelPartsFull, type PartsDrawParams } from '../../lib/model-render';
import { lightPart, modelValue } from '../../lib/model-value';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { loopNoise1D } from '../../lib/util-wave';
import type { MaterialValue, ModelPart, MotionValue } from '../../types';

/**
 * Light: a lamp (point, spot, area or sun) for a 3D Scene and for Relight. It travels on the 3D Model wire as a part with no triangles
 * (`ModelPart.light`, lib/lights.ts), so it is wired, moved and grouped like any model. Its own picture is a ball on a floor lit by this lamp
 * alone. The lamp itself is only drawn with "Show lamp": a second part, a glowing ball or panel (`ModelPart.lampBody`).
 */

const srgbToLin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const unit = (v: readonly number[], fallback: [number, number, number]): [number, number, number] => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 1e-6 ? [v[0] / n, v[1] / n, v[2] / n] : fallback;
};
const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A Sun's strength for each step of Brightness. */
export const SUN_PER_BRIGHTNESS = 0.4;

export interface LightParams {
  kind: string; color: readonly number[]; brightness: number; reach: number;
  posX: number; posY: number; posZ: number; aimX: number; aimY: number; aimZ: number;
  cone: number; coneSoftness: number; width: number; height: number; size: number; shadows: boolean; flicker: number; showLamp?: boolean;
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
  const kind = p.kind === 'spot' || p.kind === 'area' || p.kind === 'sun' ? p.kind : 'point';
  // a sun has no falloff: the one Brightness default has to suit it too, so 2.5 = a white face fully lit
  const b = Math.max(0, p.brightness) * strength * (kind === 'sun' ? SUN_PER_BRIGHTNESS : 1);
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
  return lightPart(light, lampMatrix(pos, motion));
}

/** Where a Motion takes the lamp: turned about the lamp's own place, then moved (column-major). */
function lampMatrix(pos: readonly number[], motion: MotionValue | null): number[] {
  if (!motion) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const r = rotationZYX(motion.rot[0], motion.rot[1], motion.rot[2]); // row-major
  const t = [0, 1, 2].map((i) => pos[i] + motion.pos[i] - (r[i * 3] * pos[0] + r[i * 3 + 1] * pos[1] + r[i * 3 + 2] * pos[2]));
  return [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, t[0], t[1], t[2], 1];
}

/** "Show lamp": the lamp seen, a glowing ball (point, spot) or panel (area) of its size and colour. A sun has no body (null). */
export function lampBody(p: LightParams, motion: MotionValue | null, strength: number): ModelPart | null {
  const light = lightModel(p, null, 1).light!;
  if (!p.showLamp || light.kind === 'sun') return null;
  const c = rgba(p.color);
  const glow = Math.min(1, Math.max(0, p.brightness) * strength);
  const rgb: [number, number, number] = [c[0] * glow, c[1] * glow, c[2] * glow];
  const area = light.kind === 'area';
  const mesh = primitiveMesh(area ? 'plane' : 'sphere')!;
  const half = mesh.bounds.max;
  const at = light.pos;
  let place: number[];
  if (area) {
    // the panel lies in the light's own right / up plane, facing where it shines
    const sx = light.width / 2 / half[0];
    const sz = light.height / 2 / half[2];
    place = [...light.right.map((v) => v * sx), 0, ...light.dir.map((v) => v * sx), 0, ...light.up.map((v) => v * sz), 0, ...at, 1];
  } else {
    const s = Math.max(0.04, light.size) / half[1];
    place = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, ...at, 1];
  }
  const move = lampMatrix([p.posX, p.posY, p.posZ], motion);
  const matrix = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) matrix[col * 4 + row] += move[k * 4 + row] * place[col * 4 + k];
  return { name: 'Lamp', mesh, matrix, material: glowMaterial(rgb), tint: { mode: 'override', color: [rgb[0], rgb[1], rgb[2], 1] }, lampBody: true };
}

/** The Material node's Emissive look in one colour. */
function glowMaterial(rgb: [number, number, number]): MaterialValue {
  return {
    kind: 'material',
    model: 'emissive',
    flags: { clay: false, triplanar: false, emission: true, rim: false, sky: false, envAmbient: false },
    base: [1, 1, 1],
    a: [0.5, 0, 0, 1],
    b: [rgb[0], rgb[1], rgb[2], 1],
    c: [0, 0, 0, 0],
    d: [0.5, 0, 0, 0],
    e: [3, 0.25, 10, 0],
    f: [3, 0.12, 1, 0],
    skyTop: [0, 0, 0],
    skyHorizon: [0, 0, 0],
    skyBottom: [0, 0, 0],
    maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
  };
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
const aimed = (p: Record<string, unknown>) => p.kind === 'spot' || p.kind === 'area' || p.kind === 'sun';
const notSun = (p: Record<string, unknown>) => p.kind !== 'sun';

export default defineNode({
  id: 'light-3d',
  title: 'Light',
  category: 'generate',
  description: 'A lamp you place in 3D: a point light (a bulb), a spot (a desk lamp or a torch), an area light (a window or a softbox) or a sun, with its own color and soft shadows. Wire it into a 3D Scene or a Relight: the same lamp lights 3D models and real video.',
  keywords: ['3d light', 'sun', 'key light', 'rim light', 'fill light', 'neon', 'relight', 'light', 'lamp', 'bulb', 'spotlight', 'spot', 'point light', 'area light', 'window', 'softbox', 'torch', 'lantern', 'street lamp', 'night', 'glow', 'shadow', 'candle', 'flicker'],
  guide: {
    does: 'A lamp that lights the models of a 3D Scene, or your video through Relight. Its own picture shows a ball on a floor lit by this lamp only.',
    steps: [
      'Wire it into a 3D Scene, a Relight or a Depth Smoke (3D Model output). On those, Add a light does it for you; on a video, right-click and pick Relight this.',
      'Drag the lamp on the picture; the upright handle beside it takes it nearer or behind the subject (behind = a rim of light). Pick Light (Point, Spot, Area or Sun), Color and Brightness here.',
      'For a night look, turn Sunlight and Ambient light down on the 3D Scene. Tick Show lamp to see the lamp itself.',
      'Wire a Motion into Motion to swing or carry the lamp; Flicker makes it waver like a candle.',
    ],
    seeAlso: ['scene-3d', 'relight', 'smoke-from-depth', 'material', 'fog-3d'],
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
        { value: 'sun', label: 'Sun' },
      ],
      hint: 'Point shines all round (a bulb). Spot shines in a cone (a desk lamp, a torch). Area is a glowing rectangle that lights what is in front of it (a window, a softbox). Sun is parallel light from Position toward Aim: only the direction counts, not the distance. The sun of a 3D Scene stays on: its Sunlight setting turns it to 0.',
    },
    color: { type: 'color', default: [1, 0.9, 0.76, 1], label: 'Color' },
    brightness: { type: 'number', default: 2.5, min: 0, max: 50, step: 0.05, label: 'Brightness', hint: 'Light falls off with distance: a lamp twice as far away needs about four times as much. A Sun has no falloff: 2.5 lights a white face fully.' },
    reach: { type: 'number', default: 8, min: 0.1, max: 100, step: 0.1, label: 'Reach', hint: 'No light beyond this distance. It fades smoothly to nothing there.', visibleIf: notSun },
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
    size: { type: 'number', default: 0.08, min: 0, max: 2, step: 0.005, label: 'Size', hint: 'How big the glowing part is: bigger gives softer shadows. Nothing closer than this blocks the light, so a bulb model may sit around it. For a Sun it is how soft its shadows are.', visibleIf: (p) => p.kind !== 'area' },
    shadows: { type: 'bool', default: true, label: 'Shadows', hint: 'The normal picture draws the shadows of up to 4 lamps (the brightest); Raytraced draws all.' },
    showLamp: { type: 'bool', default: false, label: 'Show lamp', hint: 'The lamp itself in the 3D Scene: a glowing ball, or a panel for an area light. It does not block its own light. Relight does not draw it.', visibleIf: notSun },
    flicker: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Flicker', advanced: true, hint: 'Wavers the brightness like a candle or a bad tube. The same every time, and it loops.' },
  },
  summary: (p, wired) => {
    const what = p.kind === 'spot' ? 'Spot' : p.kind === 'area' ? 'Area light' : p.kind === 'sun' ? 'Sun' : 'Point light';
    return p.brightness > 0 ? `${what} · wire it into a 3D Scene or a Relight${wired?.has('motion') ? ' · moved by Motion' : ''}` : `${what} is off: raise Brightness`;
  },
  async render(ctx) {
    const p = ctx.params;
    const strength = p.flicker > 0 ? flickerAt(p.flicker, ctx.time.phase, ctx.time.loopSeconds) : 1;
    const part = lightModel(p, ctx.in.motion ?? null, strength);
    const body = lampBody(p, ctx.in.motion ?? null, strength);
    const parts = body ? [part, body] : [part];
    const model = modelValue(parts);
    if (!ctx.wants('image')) return { model, image: null };
    // a wired Camera looks at the stage; else a view from the front and a little above
    const r = await renderModelPartsFull(ctx, PREVIEW, ctx.canvas, ctx.in.camera ?? null, [...stage(), ...parts]);
    return { model, image: r.image };
  },
});

