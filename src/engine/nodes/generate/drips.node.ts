import { defineNode } from '../../define';
import { dripParts, dripTimes, type DripSettings, type Fall } from '../../lib/drips';
import { applyCameraLight } from '../../lib/gen-3d';
import { rotationZYX } from '../../lib/gen-common';
import { groundOf, type Ground } from '../../lib/ground-of';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { pastMotion } from '../../lib/past-motion';
import { VIEW_PARAMS } from '../../lib/path-model-draw';
import type { ModelValue, MotionValue, Vec3 } from '../../types';

/**
 * Drip Trail: drops that fall from a moving point now and then, land on the wired surface and leave stains that stay (lib/drips.ts).
 * Computed from the time alone: the node asks its Motion where the point was at each moment a drop let go.
 */

const grounds = new WeakMap<ModelValue, Ground>();
/** With nothing wired, a still point a metre up. */
const REST: MotionValue = { kind: 'motion', pos: [0, 1, 0], rot: [0, 0, 0] };

export default defineNode({
  id: 'drips',
  title: 'Drip Trail',
  category: 'generate',
  description:
    'Drops that fall from a point now and then and leave marks where they land: a trail behind something that moves, a growing pool under something still. For paint, water, oil or blood. Wire a Motion for the point and a ground model to land on.',
  keywords: ['drip', 'dripping', 'drops', 'trail', 'blood', 'bleeding', 'wound', 'paint', 'splatter', 'splash', 'stain', 'puddle', 'pool', 'leak', 'oil', 'water', 'marks'],
  guide: {
    does: 'Drops fall from a point and stay where they land, as small stains or a growing pool.',
    steps: [
      'Add it: drops already fall from a still point and make a pool. Wire a Motion into Motion (a Follow Path, or the Bone motion of a 3D Character) and they leave a trail behind it.',
      'Wire a ground model (a terrain or a shape) into Surface so the stains lie on it, then wire 3D Model into a 3D Scene together with the ground.',
      'Every sets how often, Drop size and Stain size how big, Spread the little splashes, Start and Stop when it runs. Rate at end lets it drip faster as time goes.',
    ],
    seeAlso: ['character-3d', 'follow-path', 'scene-3d', 'footprints'],
  },
  inputs: {
    motion: { type: 'motion', label: 'Motion', hint: 'The point the drops fall from.' },
    surface: { type: 'model', label: 'Surface', hint: 'What the drops land on. Without one they land on the Floor height.' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  skippableOutputs: ['image'],
  defaultPins: ['every', 'color'],
  params: {
    every: { type: 'number', default: 0.5, min: 0.03, max: 20, softMax: 3, step: 0.01, unit: 's', label: 'Every', hint: 'About how long from one drop to the next.' },
    irregular: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Irregular', hint: '0 = like a clock. 1 = sometimes two close together, sometimes a pause.' },
    rateStart: { type: 'number', default: 1, min: 0.05, max: 20, softMax: 4, step: 0.05, label: 'Rate at start', advanced: true, hint: 'How many times as often it drips at the start.' },
    rateEnd: { type: 'number', default: 1, min: 0.05, max: 20, softMax: 4, step: 0.05, label: 'Rate at end', advanced: true, hint: 'How many times as often it drips at Stop (or after 20 seconds).' },
    drop: { type: 'number', default: 0.03, min: 0.002, max: 2, softMax: 0.2, step: 0.001, label: 'Drop size', hint: 'Width of a falling drop in scene units.' },
    stain: { type: 'number', default: 0.1, min: 0.005, max: 5, softMax: 0.6, step: 0.005, label: 'Stain size', hint: 'Width of the mark a drop leaves.' },
    spread: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Spread', hint: 'Little splashes round each mark.' },
    soak: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Soak', hint: 'The mark grows and darkens a little after it lands.' },
    pool: { type: 'number', default: 0.7, min: 0.02, max: 10, softMax: 2, step: 0.01, label: 'Pool limit', hint: 'Widest a pool gets when the point stands still.' },
    color: { type: 'color', default: [0.3, 0.01, 0.01, 1], label: 'Color' },
    start: { type: 'number', moment: true, default: 0, min: 0, max: 36000, softMax: 60, step: 0.1, unit: 's', label: 'Start', hint: 'When the first drop lets go.' },
    stop: { type: 'number', moment: true, default: 0, min: 0, max: 36000, softMax: 60, step: 0.1, unit: 's', label: 'Stop', hint: 'No new drops after this. 0 = never stops.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true },
    forward: { type: 'number', default: 0, min: -5, max: 5, softMin: -0.5, softMax: 0.5, step: 0.01, label: 'From ahead', advanced: true, group: 'Where', hint: 'Moves the dripping point ahead of the Motion, along the way it is turned.' },
    side: { type: 'number', default: 0, min: -5, max: 5, softMin: -0.5, softMax: 0.5, step: 0.01, label: 'From the side', advanced: true, group: 'Where' },
    up: { type: 'number', default: 0, min: -5, max: 5, softMin: -0.5, softMax: 0.5, step: 0.01, label: 'From above', advanced: true, group: 'Where' },
    gravity: { type: 'number', default: 9.8, min: 0.5, max: 200, softMax: 20, step: 0.1, label: 'Gravity', advanced: true, group: 'Where' },
    floor: { type: 'number', default: 0, min: -100, max: 100, softMin: -5, softMax: 5, step: 0.01, label: 'Floor height', advanced: true, group: 'Where', hint: 'Where drops land with no Surface wired, or off it.' },
    ...VIEW_PARAMS,
  },
  summary: (_p, wired) => (wired?.has('motion') ? `Drips along the Motion${wired.has('surface') ? ' onto the surface' : ' onto the floor: wire a Surface'}` : 'Drips from a still point: wire a Motion'),
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const settings = p as unknown as DripSettings;
    const motion = ctx.in.motion ?? null;
    const now = ctx.time.seconds;
    const falls: Fall[] = [];
    const times = dripTimes(settings, now);
    const was = motion ? pastMotion(ctx, 'motion') : null;
    for (let k = 0; k < times.length; k++) {
      const m = was ? ((await was(times[k])) ?? motion!) : REST;
      let at: Vec3 = m.pos;
      if (p.forward || p.side || p.up) {
        const R = rotationZYX(m.rot[0], m.rot[1], m.rot[2]);
        at = [0, 1, 2].map((r) => m.pos[r] + R[r * 3] * p.side + R[r * 3 + 1] * p.up + R[r * 3 + 2] * p.forward) as Vec3;
      }
      falls.push({ k, t: times[k], from: at });
    }
    const surface = ctx.in.surface ?? null;
    let ground: Ground | null = null;
    if (surface) {
      ground = grounds.get(surface) ?? null;
      if (!ground) grounds.set(surface, (ground = groundOf(surface.parts)));
    }
    const parts = dripParts(settings, falls, ground, now);
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, ctx.in.size ?? ctx.canvas, ctx.in.camera, [...(surface?.parts ?? []), ...parts]) : null;
    return { image, model: modelValue(parts) };
  },
});
