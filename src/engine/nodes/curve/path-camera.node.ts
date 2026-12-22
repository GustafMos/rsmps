import { defineNode } from '../../define';
import { pathPointAt, pathTangentAt } from '../../lib/path';
import { pathDirection, pathProgress, type OpenMode } from '../../lib/path-follow';
import { FOCUS_INPUT, FOCUS_OUTPUT, focusDistance } from '../../lib/gen-camera';
import type { CameraValue, MotionValue, PathValue, Vec3 } from '../../types';
import { isPerSecond, rateClock, rateText } from '../../lib/rate-clock';

/** The point the camera looks at: a little further along the path, or (open path, at its end) straight ahead. */
export function lookAhead(path: PathValue, t: number, pos: Vec3, dir: 1 | -1 = 1): Vec3 {
  const ahead = Math.min(0.25, 2.5 / Math.max(path.length, 1e-6));
  const tt = t + dir * ahead;
  let at = pathPointAt(path, path.closed ? tt : Math.min(1, Math.max(0, tt)));
  if (Math.hypot(at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]) < 0.05) {
    const d = pathTangentAt(path, t);
    at = [pos[0] + d[0] * dir, pos[1] + d[1] * dir, pos[2] + d[2] * dir];
  }
  return at;
}

/** A camera that rides a Path: wire it into a 3D Object's Camera to fly through a scene. */
export default defineNode({
  id: 'path-camera',
  title: 'Path Camera',
  category: 'curve',
  description: 'A camera that flies along a Path, looking ahead or at a point you choose. Wire it into the Camera of your 3D objects to fly through them.',
  keywords: ['camera path', 'fly through', 'flythrough', 'dolly', 'track', 'rail', 'orbit', 'path', 'curve', 'spline', 'follow', 'along', 'camera', 'tour', 'move camera', 'camera move'],
  guide: {
    does: 'A virtual camera that travels along a Path. Wire its Camera output into a 3D Object, and that object is seen from the moving camera.',
    steps: [
      'Wire a Path into Path (a 3D Path with Circle gives a camera that orbits). Laps is how many times it goes round per loop; Height lifts the camera above the path.',
      'Wire the Camera output into the Camera socket of each 3D Object you want to see from it.',
      'Choose where it looks: ahead along the path, or at a point (set Look at to the middle of your objects).',
      'To keep the camera on a moving object, wire the same Motion that moves it into Look at, or press "Point the camera at this" on the object.',
    ],
    seeAlso: ['path-3d', 'follow-path', 'camera'],
  },
  inputs: { path: { type: 'path', label: 'Path', required: true }, lookAt: { type: 'motion', label: 'Look at' }, focusOn: FOCUS_INPUT },
  outputs: { camera: { type: 'camera', label: 'Camera' }, focusDistance: FOCUS_OUTPUT },
  params: {
    look: {
      type: 'enum',
      default: 'ahead',
      options: [
        { value: 'ahead', label: 'Ahead along the path' },
        { value: 'point', label: 'At a point' },
      ],
      label: 'Looks',
    },
    lookX: { type: 'number', default: 0, min: -60, max: 60, step: 0.05, label: 'Look-at X', visibleIf: (p) => p.look === 'point' },
    lookY: { type: 'number', default: 0, min: -60, max: 60, step: 0.05, label: 'Look-at Y', visibleIf: (p) => p.look === 'point' },
    lookZ: { type: 'number', default: 0, min: -60, max: 60, step: 0.05, label: 'Look-at Z', visibleIf: (p) => p.look === 'point' },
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
    },
    start: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Starts at', hint: 'Where on the path it begins: 0 = the start, 1 = the end.' },
    height: { type: 'number', default: 0, min: -20, max: 20, step: 0.05, label: 'Lift above path', hint: 'Lifts the camera up from the path.' },
    fov: { type: 'number', default: 55, min: 5, max: 140, step: 1, unit: 'deg', label: 'Wide view', hint: 'How wide the lens sees. Bigger = wider.' },
    roll: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Tilt the horizon', advanced: true },
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    return `${p.laps > 0 ? rateText(p, 'laps', (v) => `${v} lap${v === 1 ? '' : 's'} per loop`) : 'standing still'} · looks ${wired.has('lookAt') ? 'at a wired object' : p.look === 'point' ? 'at a point' : 'ahead'}`;
  },
  render(ctx) {
    const path = ctx.in.path as PathValue | null;
    const p = ctx.params;
    let position: Vec3 = [0, p.height, -4.5];
    let target: Vec3 = [0, 0, 0];
    if (path && path.pts.length > 0) {
      const c = rateClock(ctx.time, p, 'laps');
      const phase = c.phase;
      const o = { closed: path.closed, laps: c.cycles, start: p.start, mode: p.mode as OpenMode, runOn: isPerSecond(p, 'laps') };
      const t = pathProgress(phase, o);
      const at = pathPointAt(path, t);
      position = [at[0], at[1] + p.height, at[2]];
      const look = ctx.in.lookAt as MotionValue | null | undefined;
      if (look) target = [look.pos[0], look.pos[1], look.pos[2]];
      else if (p.look === 'point') target = [p.lookX, p.lookY, p.lookZ];
      else {
        const f = lookAhead(path, t, at, pathDirection(phase, o)); // looks level with the camera: the height lifts both
        target = [f[0], f[1] + p.height, f[2]];
      }
    }
    const camera: CameraValue = { kind: 'camera', projection: 'perspective', fov: p.fov, orthoSize: 2.8, position, target, roll: p.roll, shift: [0, 0] };
    const focus = ctx.in.focusOn as MotionValue | null | undefined;
    return { camera, focusDistance: focusDistance(camera, focus ? focus.pos : target) };
  },
});
