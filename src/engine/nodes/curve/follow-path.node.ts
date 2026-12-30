import { defineNode } from '../../define';
import { bodyPoseAt, parseMoves, ridePoseAt, type RideParams } from '../../lib/ride';
import type { MotionValue, PathValue } from '../../types';
import { rateText } from '../../lib/rate-clock';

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
      'Laps is how many times it goes round per loop. Turn off Face forward to keep it upright and not turning. For a car or a board on springs, wire Body motion into the body and Motion into the wheels (Suspension, under Advanced settings, sets how soft).',
      'On a path with two ends it goes there and back (or choose "Once"). "Starts at" slides where on the path it begins. Ease changes the speed: Gravity speeds up downhill. For wheels, wire Distance into a Group 3D. On a ramp that goes vertical, set Up to Path.',
    ],
    seeAlso: ['path-3d', 'draw-path', 'path-camera', 'group-3d'],
  },
  inputs: { path: { type: 'path', label: 'Path', required: true } },
  outputs: {
    motion: { type: 'motion', label: 'Motion' },
    body: { type: 'motion', label: 'Body motion' },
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
    timing: {
      type: 'enum',
      default: 'fit',
      label: 'Timing',
      options: [
        { value: 'fit', label: 'Fit the loop' },
        { value: 'real', label: 'Real gravity' },
      ],
      hint: 'Fit the loop: the whole trip takes the loop. Real gravity: it rolls as fast as a real thing would (set Units per metre), with Once or a closed path.',
      visibleIf: (p) => p.ease === 'gravity',
    },
    speed: { type: 'number', default: 1, min: 0, max: 100, softMax: 2, step: 0.01, label: 'Speed', hint: '1 = real speed, 0.4 = slow motion.', visibleIf: (p) => p.ease === 'gravity' && p.timing === 'real' },
    perMetre: { type: 'number', default: 1, min: 1e-4, max: 1e5, softMax: 100, step: 0.01, label: 'Units per metre', hint: 'How long a metre is in the path\'s numbers: 1 for scene units as metres, 100 when you work in centimetres.', visibleIf: (p) => (p.ease === 'gravity' && p.timing === 'real') || (p.suspension as number) > 0 && p.__advanced === true },
    push: { type: 'number', default: 0, min: 0, max: 1e6, softMax: 10, step: 0.01, label: 'Start speed', hint: 'Path units per second it sets off with. 0 = a small push.', visibleIf: (p) => p.ease === 'gravity' && p.timing === 'real' },
    wait: { type: 'number', default: 0, min: 0, max: 3600, softMax: 10, step: 0.01, unit: 's', label: 'Wait', advanced: true, hint: 'Seconds it stands still before it goes.' },
    stopAt: { type: 'number', moment: true, default: 0, min: 0, max: 3600, softMax: 10, step: 0.01, unit: 's', label: 'Stop by', advanced: true, hint: 'It coasts to a stop and stands from this second on. 0 = off.' },
    coast: { type: 'number', default: 0.35, min: 0, max: 0.9, step: 0.01, label: 'Slow down over', advanced: true, hint: 'With Stop by: the last part of the trip it slows down over (0.35 = the last third).', visibleIf: (p) => (p.stopAt as number) > 0 && p.ease !== 'gravity' },
    suspension: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Suspension', advanced: true, hint: 'For the Body motion output: how softly the body hangs on its springs. It dips, pitches and leans as the path tips and the speed changes.' },
    poses: {
      type: 'string',
      kind: 'code',
      default: '',
      label: 'Extra moves',
      advanced: true,
      editorTitle: 'Extra moves',
      hint: 'Turns added on the way, one per line: when pitch roll yaw lift. "when" is 0 to 1 of the loop, or seconds like 1.5s. A manual: 0.3 0, 0.45 18, 0.7 18, 0.85 0.',
      problem: (text) => {
        const keys = parseMoves(text);
        return typeof keys === 'string' ? keys : null;
      },
    },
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
    wheelRadius: { type: 'number', default: 0, min: 0, max: 1e6, softMax: 1, step: 0.001, label: 'Wheel radius', aka: ['wheels', 'axle height'], hint: 'With a wheelbase: the path is then the ground the wheels touch, on curves and ramps too. Build the thing with the bottom of its wheels at height 0. 0 = off.', visibleIf: (p) => p.face === true && (p.wheelbase as number) > 0 },
    bank: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Lean into turns', hint: '0 = stays level, 1 = leans like a bike on a bend.', advanced: true, visibleIf: (p) => p.face === true },
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    return `${p.laps > 0 ? rateText(p, 'laps', (v) => `${v} lap${v === 1 ? '' : 's'} per loop`) : 'standing still'}${p.face ? ' · faces ahead' : ''}${p.bank > 0 ? ' · leans' : ''}${p.ease === 'gravity' ? ' · gravity' : ''}`;
  },
  render(ctx) {
    const path = ctx.in.path as PathValue | null;
    const still = { kind: 'motion', pos: [0, 0, 0], rot: [0, 0, 0] } satisfies MotionValue;
    if (!path || path.pts.length === 0) return { motion: still, body: still, position: [0, 0, 0], progress: 0, distance: 0 };
    const p = ctx.params as unknown as RideParams;
    const pose = ridePoseAt(path, p, ctx.time);
    const motion: MotionValue = { kind: 'motion', pos: pose.pos, rot: pose.rot, dist: pose.travel * path.length };
    const soft = ctx.wants('body') ? bodyPoseAt(path, p, ctx.time) : null;
    const body: MotionValue = soft ? { kind: 'motion', pos: soft.pos, rot: soft.rot } : motion;
    return { motion, body, position: pose.pos, progress: pose.t, distance: pose.travel * path.length };
  },
});
