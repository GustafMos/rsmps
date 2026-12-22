import { defineNode } from '../../define';
import { pathDirection, pathRide, poseOnPath, type Ease, type OpenMode } from '../../lib/path-follow';
import type { MotionValue, PathValue } from '../../types';
import { isPerSecond, rateClock, rateText } from '../../lib/rate-clock';

/** Rides a Path: gives where something is on it (and which way it faces) as one Motion wire for a 3D Object or 3D Character. */
export default defineNode({
  id: 'follow-path',
  title: 'Follow Path',
  category: 'curve',
  description: 'Makes a 3D object travel along a Path and turn to face the way it is going. Wire a Path in, then wire the Motion out into a 3D Object or 3D Character.',
  keywords: ['path', 'follow', 'along', 'track', 'rail', 'orbit', 'motion path', 'curve', 'spline', 'move along', 'trajectory', 'loop', 'lap', 'patrol', 'fly', 'ride', 'ramp', 'quarter pipe', 'upside down', 'loop the loop'],
  guide: {
    does: 'Moves something along a Path, over and over, and turns it to face where it is heading. The result is a Motion wire.',
    steps: [
      'Wire a Path into Path (from Draw Path or 3D Path).',
      'Wire the Motion output into the Motion socket of a 3D Object or 3D Character. It now rides the path.',
      'Laps is how many times it goes round per loop. Turn off Face forward to keep it upright and not turning.',
      'On a path with two ends it goes there and back (or choose "Once"). "Starts at" slides where on the path it begins. Ease changes the speed: Gravity speeds up downhill. For wheels, wire Distance into a Group 3D. On a ramp that goes vertical, set Up to Path.',
    ],
    seeAlso: ['path-3d', 'draw-path', 'path-camera', 'group-3d'],
  },
  inputs: { path: { type: 'path', label: 'Path', required: true } },
  outputs: {
    motion: { type: 'motion', label: 'Motion' },
    position: { type: 'vector', label: 'Position', visibleIf: () => false },
    progress: { type: 'number', label: 'How far along (0 to 1)', visibleIf: () => false },
    distance: { type: 'number', label: 'Distance', visibleIf: () => false },
  },
  params: {
    laps: { type: 'number', default: 1, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Laps', aka: ['Laps per loop'], hint: 'Trips per loop (whole, so the loop closes exactly) or per second. On a path with two ends, one trip is there and back.' },
    mode: {
      aka: ['There and back', 'Once, then jump back'],
      type: 'enum',
      default: 'bounce',
      options: [
        { value: 'bounce', label: 'Ping-pong' },
        { value: 'once', label: 'Once' },
      ],
      label: 'At the ends',
      hint: 'Closed loops just keep going round. An open path can go there and back, or run once from start to end.',
    },
    start: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Starts at', hint: 'Where on the path it begins: 0 = the start, 1 = the end.' },
    // absent = off: a saved Once ride stops one frame short of the end, as it always did
    arrive: { type: 'bool', default: true, absent: false, label: 'Reach the end', advanced: true, hint: 'The last frame of the loop stands exactly on the end of the path.', visibleIf: (p) => p.mode === 'once' },
    ease: {
      type: 'enum',
      default: 'linear',
      label: 'Ease',
      options: [
        { value: 'linear', label: 'Linear' },
        { value: 'in', label: 'Ease in' },
        { value: 'out', label: 'Ease out' },
        { value: 'inout', label: 'Ease in out' },
        { value: 'gravity', label: 'Gravity' },
      ],
      hint: 'How the speed changes over a trip. Gravity speeds up going down and slows going up, by the height of the path.',
    },
    friction: { type: 'number', default: 0, min: 0, max: 0.95, step: 0.01, label: 'Friction', advanced: true, hint: 'With Gravity and Once: it loses speed the further it has rolled.', visibleIf: (p) => p.ease === 'gravity' && p.mode === 'once' },
    face: { type: 'bool', default: true, label: 'Face forward', hint: 'Turns the object to point along the path (also up and down on climbs).' },
    up: {
      type: 'enum',
      default: 'world',
      label: 'Up',
      options: [
        { value: 'world', label: 'World' },
        { value: 'path', label: 'Path' },
      ],
      hint: 'Which way is up for the thing riding. World keeps it upright. Path carries its up along the curve: a board stays on a ramp, also where it goes straight up or down.',
      visibleIf: (p) => p.face === true,
    },
    wheelbase: { type: 'number', default: 0, min: 0, max: 1e6, softMax: 3, step: 0.01, label: 'Wheelbase', hint: 'For vehicles: the distance between the two axles. Each follows the path on its own, so the body pitches smoothly over bumps and ramps. 0 = off.', visibleIf: (p) => p.face === true },
    bank: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Lean into turns', hint: '0 = stays level, 1 = leans like a bike on a bend.', advanced: true, visibleIf: (p) => p.face === true },
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    return `${p.laps > 0 ? rateText(p, 'laps', (v) => `${v} lap${v === 1 ? '' : 's'} per loop`) : 'standing still'}${p.face ? ' · faces ahead' : ''}${p.bank > 0 ? ' · leans' : ''}${p.ease === 'gravity' ? ' · gravity' : ''}`;
  },
  render(ctx) {
    const path = ctx.in.path as PathValue | null;
    if (!path || path.pts.length === 0) return { motion: { kind: 'motion', pos: [0, 0, 0], rot: [0, 0, 0] } satisfies MotionValue, position: [0, 0, 0], progress: 0, distance: 0 };
    const p = ctx.params;
    const c = rateClock(ctx.time, p, 'laps');
    let phase = c.phase;
    // Once, per loop: the last frame (not the frame after it) is the end
    if (p.arrive && p.mode === 'once' && !path.closed && !isPerSecond(p, 'laps')) {
      const frames = ctx.time.loopFrames;
      if (frames > 1) phase = Math.min(1, (phase * frames) / (frames - 1));
    }
    const o = { closed: path.closed, laps: c.cycles, start: p.start, mode: p.mode as OpenMode, runOn: isPerSecond(p, 'laps') };
    const { t, travel } = pathRide(path, phase, o, p.ease as Ease, !p.face, p.friction);
    const pose = poseOnPath(path, t, p.face, p.bank, pathDirection(phase, o), p.up as 'world' | 'path', p.wheelbase);
    const motion: MotionValue = { kind: 'motion', pos: pose.pos, rot: pose.rot };
    return { motion, position: pose.pos, progress: t, distance: travel * path.length };
  },
});
