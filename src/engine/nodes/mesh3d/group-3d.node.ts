import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { spinPhase, spunRotation, type SpinPhase } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { mul4 } from '../../lib/path-copies';
import { VIEW_PARAMS } from '../../lib/path-model-draw';
import { fromMat3, IDENTITY4, middleOf, movePart, partsBox, scaling, translation, turn4 } from '../../lib/place-parts';
import { floatMatrix, hullOf } from '../../lib/water-float';
import type { ModelPart, MotionValue } from '../../types';

export interface GroupParams {
  moveX: number; moveY: number; moveZ: number;
  rotX: number; rotY: number; rotZ: number;
  spinX: number; spinY: number; spinZ: number;
  /** Ticks per turn of the spin (0 = smooth), and how far each tick swings past. */
  spinSteps?: number;
  spinOvershoot?: number;
  objectScale: number;
  pivot: string;
  atX: number; atY: number; atZ: number;
  rollRadius: number;
  rollAxis: string;
  distance: number;
  /** Metres in one unit of the models wired in; 0 = not set. Read only when saving as .glb (lib/model-save.ts). */
  unitMetres?: number;
}

/** The part of a step, at its end, the jump to the next one takes. */
const TICK = 0.25;

/**
 * A spin that ticks: the phase of each axis so that the turning advances in `steps` jumps a turn, each done in the last quarter of its time,
 * swinging past by `overshoot` before it settles. Whole steps a loop still loop.
 */
export function steppedPhase(p: Pick<GroupParams, 'spinX' | 'spinY' | 'spinZ' | 'spinSteps' | 'spinOvershoot'>, phase: SpinPhase): SpinPhase {
  const steps = p.spinSteps ?? 0;
  if (!(steps > 0)) return phase;
  const one = (turns: number, at: number): number => {
    if (!turns) return at;
    const x = Math.abs(turns * at) * steps;
    // a hair forward, so a whole step is never one short of itself by rounding
    const i = Math.floor(x + 1e-6);
    const w = Math.min(1, Math.max(0, (x - i - (1 - TICK)) / TICK));
    const back = 6 * (p.spinOvershoot ?? 0);
    const eased = w > 0 ? 1 + (back + 1) * (w - 1) ** 3 + back * (w - 1) ** 2 : 0;
    return (Math.sign(at) * (i + eased)) / (steps * Math.abs(turns));
  };
  const at = typeof phase === 'number' ? [phase, phase, phase] : phase;
  return [one(p.spinX, at[0]), one(p.spinY, at[1]), one(p.spinZ, at[2])];
}

/**
 * The one transform of a group (column-major 4x4): T(pivot + Move + motion) * motion turn * own turn and spin * Size * roll * T(-pivot).
 * `phase` is the loop position for Spin (see lib/gen-common.ts `spinPhase`).
 *
 * The roll's sign: a wheel going forward turns so its lowest point stands still on the ground. About X that is forward = +z (the way Follow Path
 * faces things), about Z forward = +x.
 */
export function groupMatrix(p: GroupParams, pivot: readonly number[], phase: SpinPhase, motion: MotionValue | null): number[] {
  const R = spunRotation({ ...p, spinAround: 'own' }, steppedPhase(p, phase));
  const deg = p.rollRadius > 0 ? ((p.distance / p.rollRadius) * 180) / Math.PI : 0;
  const roll = p.rollAxis === 'y' ? turn4(0, deg, 0) : p.rollAxis === 'z' ? turn4(0, 0, -deg) : turn4(deg, 0, 0);
  const move = [p.moveX, p.moveY, p.moveZ].map((v, i) => pivot[i] + v + (motion?.pos[i] ?? 0));
  const steps = [
    translation(move),
    motion ? turn4(motion.rot[0], motion.rot[1], motion.rot[2]) : IDENTITY4,
    fromMat3(R),
    scaling(p.objectScale * (motion?.scale ?? 1)),
    deg ? roll : IDENTITY4,
    translation(pivot.map((v) => -v)),
  ];
  return steps.reduce<number[]>((a, b) => mul4(a, b), [...IDENTITY4]);
}

const axis = (label: string, hint?: string) => ({ type: 'number' as const, default: 0, min: -1e7, max: 1e7, softMin: -10, softMax: 10, step: 0.01, scrubSpan: 8, label, ...(hint ? { hint } : {}) });
const turn = (label: string) => ({ type: 'number' as const, default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg' as const, label, group: 'Rotation' });
const spin = (label: string) => ({ type: 'number' as const, default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles' as const, label, group: 'Rotation', advanced: true, hint: 'Turns per loop (whole, so it loops exactly) or per second.' });

/** Group 3D: several 3D Models moved, turned, sized and rolled as ONE thing. The same mesh objects, each with its new matrix; groups nest. */
export default defineNode({
  id: 'group-3d',
  title: 'Group 3D',
  category: 'generate',
  description: 'Joins 3D Models into one thing: move, turn, size or spin them together, ride them along a path, float them on water, or roll them like a wheel. Groups can go inside groups.',
  keywords: ['3d', 'group', 'parent', 'combine models', 'join', 'assembly', 'move together', 'pivot', 'wheel', 'roll', 'car', 'rig', 'hierarchy', 'transform', 'null', 'float', 'boat', 'bob', 'buoy', 'water'],
  guide: {
    does: 'Makes several 3D Models behave as one: one Move, Rotate and Size for all of them. A group can go into another group.',
    steps: [
      'Wire two or more 3D Models into Models (from a 3D Modeler, 3D Object or another Group 3D). They now move together.',
      'Set Move, Rotate and Size; Pivot chooses the point they turn around. A boat: model its waterline at height 0 and wire a Water Surface\'s Water into Water.',
      'To drive it, wire Follow Path\'s Motion into Motion. For wheels: group each wheel on its own, set Pivot to Middle, set Roll radius to the wheel\'s radius and wire Follow Path\'s Distance into Distance.',
      'Wire the 3D Model output into a 3D Scene.',
    ],
    needs: [{ input: 'models', hint: 'Wire 3D Models into Models.' }],
    seeAlso: ['model-array', 'follow-path', 'scene-3d', 'modeler-3d'],
  },
  inputs: {
    models: { type: 'model', label: 'Models', multi: true, addLabel: '+ add model' },
    motion: { type: 'motion', label: 'Motion' },
    camera: { type: 'camera', label: 'Camera' },
    water: { type: 'water', label: 'Water' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  skippableOutputs: ['image'],
  params: {
    moveX: { ...axis('Move X', 'Scene units.'), group: 'Object' },
    moveY: { ...axis('Move Y', 'Up is positive.'), group: 'Object' },
    moveZ: { ...axis('Move Z', 'Away from the camera is positive.'), group: 'Object' },
    objectScale: { type: 'number', default: 1, min: 1e-7, max: 1e6, softMin: 0.01, softMax: 20, step: 0.01, scrubSpan: 4, label: 'Size', group: 'Object', hint: '1 is the size the models have, 2 is twice as big.' },
    rotX: turn('Rotate X'),
    rotY: turn('Rotate Y'),
    rotZ: turn('Rotate Z'),
    spinX: spin('Spin X'),
    spinY: spin('Spin Y'),
    spinZ: spin('Spin Z'),
    spinSteps: { type: 'number', default: 0, min: 0, max: 3600, softMax: 60, step: 1, integer: true, label: 'Steps', group: 'Rotation', advanced: true, aka: ['tick', 'clock hand', 'jumps'], hint: 'The spin moves in jumps, this many a turn (60 for a clock hand). 0 = smooth.', visibleIf: (p) => !!(p.spinX || p.spinY || p.spinZ) },
    spinOvershoot: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Step overshoot', group: 'Rotation', advanced: true, aka: ['bounce', 'springy tick'], hint: 'Each jump swings a little past its mark and settles.', visibleIf: (p) => (p.spinSteps as number) > 0 && !!(p.spinX || p.spinY || p.spinZ) },
    pivot: {
      type: 'enum',
      default: 'origin',
      label: 'Pivot',
      group: 'Object',
      options: [
        { value: 'origin', label: 'Origin' },
        { value: 'middle', label: 'Middle' },
        { value: 'custom', label: 'Custom' },
      ],
      hint: 'The point everything turns and grows around. Origin is the scene\'s 0, 0, 0; Middle is the middle of the group, of everything wired in (a wheel\'s axle).',
    },
    atX: { ...axis('Pivot X'), group: 'Object', visibleIf: (p) => p.pivot === 'custom' },
    atY: { ...axis('Pivot Y'), group: 'Object', visibleIf: (p) => p.pivot === 'custom' },
    atZ: { ...axis('Pivot Z'), group: 'Object', visibleIf: (p) => p.pivot === 'custom' },
    rollRadius: { type: 'number', default: 0, min: 0, max: 1e6, softMax: 5, step: 0.001, scrubSpan: 2, label: 'Roll radius', group: 'Roll', hint: 'For wheels: the wheel\'s radius. The group turns by Distance / radius. 0 = off.' },
    distance: { type: 'number', default: 0, min: -1e8, max: 1e8, softMin: -20, softMax: 20, step: 0.01, label: 'Distance', group: 'Roll', hint: 'How far it has rolled, in scene units. Wire Follow Path\'s Distance here.', visibleIf: (p) => (p.rollRadius as number) > 0 },
    rollAxis: {
      type: 'enum',
      default: 'x',
      label: 'Roll axis',
      group: 'Roll',
      options: [
        { value: 'x', label: 'X' },
        { value: 'y', label: 'Y' },
        { value: 'z', label: 'Z' },
      ],
      hint: 'The axle. X rolls forward toward +Z (the way Follow Path faces), Z rolls forward toward +X.',
      visibleIf: (p) => (p.rollRadius as number) > 0,
    },
    rocking: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Rocking', group: 'Water', advanced: true, hint: 'With Water wired: how much it tips with the slope of the waves. 0 = only goes up and down. Big hulls already tip less than small things.' },
    speckle: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Speckle', group: 'Surface', aka: ['grain', 'noise', 'dirt', 'pixel texture', 'retro texture'], hint: 'Small square patches of darker and lighter color on the surfaces, the same size on everything in the group. For ground and walls that look too flat.' },
    speckleSize: { type: 'number', default: 0.02, min: 0.0001, max: 1e4, softMin: 0.005, softMax: 0.2, step: 0.001, label: 'Speckle size', group: 'Surface', hint: 'How wide one patch is, in scene units.', visibleIf: (p) => (p.speckle as number) > 0 },
    unitMetres: { type: 'number', default: 0, min: 0, max: 1000, softMax: 1, step: 0.001, scrubSpan: 1, label: 'Unit in metres', group: 'Object', advanced: true, aka: ['real size', 'metric', 'units'], hint: 'How many metres one unit is for the models wired in: 0.01 if they are built in centimetres. Only used when saving as .glb; the picture does not change. 0 = not set.' },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    if (!wired?.has('models')) return 'Wire 3D Models into Models';
    const bits = [p.objectScale !== 1 ? `size ${p.objectScale}` : '', p.rollRadius > 0 ? (wired.has('distance') ? 'rolls' : 'wire Distance to roll') : '', wired.has('motion') ? 'follows a motion' : '', wired.has('water') ? 'floats' : ''].filter(Boolean);
    return bits.length ? `one thing · ${bits.join(' · ')}` : 'one thing';
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const parts: ModelPart[] = (ctx.in.models ?? []).flatMap((m) => (m && m.kind === 'model' ? m.parts : []));
    const pivot = p.pivot === 'middle' ? middleOf(parts) : p.pivot === 'custom' ? [p.atX, p.atY, p.atZ] : [0, 0, 0];
    const spinning = p.spinX !== 0 || p.spinY !== 0 || p.spinZ !== 0;
    const motion = ctx.in.motion && ctx.in.motion.kind === 'motion' ? ctx.in.motion : null;
    const matrix = groupMatrix(p, pivot, spinning ? spinPhase(ctx.time, p) : 0, motion);
    let moved = parts.map((q) => movePart(q, matrix));
    const water = ctx.in.water && ctx.in.water.kind === 'water' ? ctx.in.water : null;
    const box = water ? partsBox(moved) : null;
    if (water && box) {
      const ride = floatMatrix(water, hullOf(box), p.rocking);
      moved = moved.map((q) => movePart(q, ride));
    }
    if (p.speckle > 0) moved = moved.map((q) => ({ ...q, speckle: { amount: p.speckle as number, size: p.speckleSize as number } }));
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, ctx.in.size ?? ctx.canvas, ctx.in.camera, moved) : null;
    return { image, model: modelValue(moved) };
  },
});
