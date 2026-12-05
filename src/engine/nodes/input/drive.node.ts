import { defineNode } from '../../define';
import { nearestOnTrack, startPose, wallDistance } from '../../lib/track';
import { stepLaps, type LapState } from './lap-counter.node';
import type { MotionValue, TrackValue } from '../../types';

/**
 * Drive: car handling on a flat floor, optionally on a Race Track (grass slows, a soft wall around the road). Keeps its own pose and speed between frames (`keepsState`), so it only makes sense while the
 * Game page plays (or the player runs on); scrubbing back or Stop starts the car at its start again.
 * Axes: heading 0 drives away from the default camera (+z); a positive heading turns toward +x, which is the right of the screen.
 * Degrees everywhere, like the 3D nodes' rotation.
 */
export interface CarState {
  x: number;
  z: number;
  /** Degrees, kept in (-180, 180]. */
  heading: number;
  vx: number;
  vz: number;
  /** Where on the road the car was last frame (a Race Track is wired): a hint that keeps a figure eight's crossing from confusing it. */
  seg?: number;
  /** Lap progress, kept only when "Stop after laps" is on. */
  lap?: LapState;
}

export interface DriveSettings {
  steer: number;
  gas: number;
  topSpeed: number;
  acceleration: number;
  turning: number;
  grip: number;
  braking: number;
  reverseSpeed: number;
  /** 0..1: how much the grass off the road slows the car (only with a track). */
  offRoadSlow?: number;
  /** 0..1: at 1 the car brakes to a halt and ignores gas and steer. */
  stop?: number;
}

/** Wraps degrees into (-180, 180]. */
export function wrapDeg(d: number): number {
  const m = ((((d + 180) % 360) + 360) % 360) - 180; // [-180, 180)
  return m === -180 ? 180 : m;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const MAX_DT = 0.1;

/** One step of `dt` seconds (capped at 0.1). Pure. */
export function stepCar(c: CarState, s: DriveSettings, rawDt: number, track?: TrackValue | null): CarState {
  const dt = clamp(rawDt, 0, MAX_DT);
  const stop = clamp(s.stop ?? 0, 0, 1);
  const steer = clamp(s.steer, -1, 1) * (1 - stop);
  const gas = clamp(s.gas, -1, 1) * (1 - stop);
  const top = Math.max(0.01, s.topSpeed);
  let h = (c.heading * Math.PI) / 180;
  let fx = Math.sin(h);
  let fz = Math.cos(h);
  // speed along the way the car faces, and the sideways slide
  let vf = c.vx * fx + c.vz * fz;
  let sx = c.vx - vf * fx;
  let sz = c.vz - vf * fz;
  if (stop > 0) {
    // the brake: speed along the nose and the sideways slide both go to zero
    const b = s.braking * stop * dt;
    vf = vf > 0 ? Math.max(0, vf - b) : Math.min(0, vf + b);
    const k = Math.max(0, 1 - Math.min(1, 6 * stop * dt));
    sx *= k;
    sz *= k;
  }
  if (gas > 0) vf = Math.min(top, vf + gas * s.acceleration * dt);
  else if (gas < 0) vf = vf > 0 ? Math.max(0, vf - -gas * s.braking * dt) : Math.max(-Math.abs(s.reverseSpeed), vf - -gas * s.acceleration * dt);
  else {
    const drag = s.acceleration * 0.5 * dt; // coasting
    vf = vf > 0 ? Math.max(0, vf - drag) : Math.min(0, vf + drag);
  }
  vf = clamp(vf, -Math.abs(s.reverseSpeed), top);
  // grass: the top speed drops, and a car that is faster than that sheds the difference quickly
  const before = track ? nearestOnTrack(track, c.x, c.z, c.seg) : null;
  if (before && before.dist > track!.width / 2) {
    const grassTop = top * (1 - 0.8 * clamp(s.offRoadSlow ?? 0.6, 0, 1));
    if (vf > grassTop) vf -= (vf - grassTop) * Math.min(1, 4 * dt);
  }
  // turning needs speed: none when standing still. It flips (backwards steering) only while the player really reverses, not on a tiny
  // negative speed left by a wall push or a bump.
  let turnScale = clamp(vf / (top * 0.3), -1, 1);
  if (turnScale < 0 && !(gas < 0 && vf < -0.3)) turnScale = 0;
  const heading = wrapDeg(c.heading + steer * s.turning * dt * turnScale);
  h = (heading * Math.PI) / 180;
  fx = Math.sin(h);
  fz = Math.cos(h);
  // grip: the car's velocity moves toward "straight along the nose". At 1 it is there at once (on rails); lower keeps sliding the old way.
  const keep = clamp(s.grip, 0, 1) >= 1 ? 0 : Math.exp(-dt * (0.4 + clamp(s.grip, 0, 1) * 12));
  const oldFx = Math.sin((c.heading * Math.PI) / 180);
  const oldFz = Math.cos((c.heading * Math.PI) / 180);
  const vx = fx * vf * (1 - keep) + (oldFx * vf + sx) * keep;
  const vz = fz * vf * (1 - keep) + (oldFz * vf + sz) * keep;
  const out: CarState = { x: c.x + vx * dt, z: c.z + vz * dt, heading, vx, vz };
  if (!track) return out;
  // soft wall around the road: the car is put back at the wall, loses its outward speed and some more
  const now = nearestOnTrack(track, out.x, out.z, before?.seg);
  const limit = wallDistance(track);
  if (now.dist > limit) {
    const nx = (out.x - now.x) / now.dist;
    const nz = (out.z - now.z) / now.dist;
    out.x = now.x + nx * limit;
    out.z = now.z + nz * limit;
    const vn = out.vx * nx + out.vz * nz;
    if (vn > 0) {
      // the outward speed is lost (with a little bounce) and the car loses up to a third of its speed in a hard hit; sliding along the wall only scrapes
      out.vx -= vn * nx * 1.3;
      out.vz -= vn * nz * 1.3;
      const hit = 1 - 0.35 * clamp(vn / Math.max(0.01, top), 0, 1);
      out.vx *= hit;
      out.vz *= hit;
    }
    out.vx *= 0.99;
    out.vz *= 0.99;
  }
  out.seg = now.seg;
  return out;
}

export default defineNode({
  id: 'drive',
  title: 'Drive',
  category: 'input',
  keepsState: true,
  description:
    'Drives a car on the ground. Wire Steer and Gas from a Controller, wire Motion into your car\'s 3D Object, then press Play on the Game page. The car speeds up, slides in the corners and turns only while it moves.',
  guide: {
    does: 'Gives a 3D Object car handling: it speeds up with Gas, turns with Steer and can drift. It remembers where the car is while the game plays.',
    steps: [
      'Wire a Controller\'s Steer and Gas into this node.',
      'Wire this node\'s Motion into your car\'s 3D Object (its Motion socket).',
      'Open the Game page and press Play. Lower Grip for a drifty car, raise Top speed for a faster one.',
    ],
    seeAlso: ['game-controller', 'object-3d'],
  },
  keywords: ['car', 'drive', 'vehicle', 'racing', 'steer', 'drift', 'game', 'motion', 'arcade', 'kart'],
  inputs: { track: { type: 'track', label: 'Track', hint: 'A Race Track\'s Track. The car slows on the grass off the road, cannot leave a margin around it, and starts on the start line.' } },
  outputs: {
    motion: { type: 'motion', label: 'Motion', hint: 'Where the car is and which way it faces. Wire it into a 3D Object\'s Motion socket.' },
    speed: { type: 'number', label: 'Speed', hint: 'How fast the car goes, in units per second.', visibleIf: (p) => p.advOut === true },
    position: { type: 'vector', label: 'Position', hint: 'Where the car is (x, up, z). Wire it into a Camera\'s Look-at to follow the car.', visibleIf: (p) => p.advOut === true },
    chase: { type: 'number', label: 'Chase angle', hint: 'Wire into a Camera\'s Angle around: the camera stays behind the car as it turns.', visibleIf: (p) => p.advOut === true },
  },
  params: {
    steer: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Steer', hint: 'Left is -1, right is 1. Wire a Controller\'s Steer here.' },
    gas: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Gas', hint: 'Forward is 1, brake or reverse is -1. Wire a Controller\'s Gas here.' },
    topSpeed: { type: 'number', default: 14, min: 0.5, max: 100, softMax: 40, step: 0.1, label: 'Top speed', hint: 'Fastest the car goes, in scene units per second.' },
    acceleration: { type: 'number', default: 10, min: 0.5, max: 100, softMax: 40, step: 0.1, label: 'Acceleration', hint: 'How quickly the car speeds up.' },
    turning: { type: 'number', default: 120, min: 5, max: 360, step: 1, unit: 'deg', label: 'Turning', hint: 'Degrees per second at full steer and good speed.' },
    grip: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Grip', hint: '1 keeps the car on rails. Lower slides and drifts in the corners.' },
    offRoadSlow: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Grass slows', hint: 'With a Track wired: how much driving on the grass slows the car. 0 = not at all, 1 = nearly stops.' },
    stop: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Stop', hint: 'At 1 the car brakes to a halt and ignores Gas and Steer. Wire a Lap Counter\'s Finished here to stop it when the race is over.' },
    stopAfterLaps: { type: 'number', default: 0, min: 0, max: 99, step: 1, integer: true, label: 'Stop after laps', hint: 'With a Track wired: after this many laps the car brakes to a halt. 0 = never. (Older games use this. Better: wire a Lap Counter\'s Finished through a From last frame node into Stop, so the number of laps is set in one place.)' },
    startX: { type: 'number', default: 0, min: -1000, max: 1000, step: 0.1, label: 'Start left-right', group: 'Start' },
    startZ: { type: 'number', default: 0, min: -1000, max: 1000, step: 0.1, label: 'Start forward', group: 'Start', hint: 'Away from the camera is positive.' },
    startHeading: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Start direction', group: 'Start', hint: '0 drives away from the camera. Positive turns right.' },
    braking: { type: 'number', default: 25, min: 0.5, max: 200, step: 0.5, label: 'Braking', group: 'Advanced settings', hint: 'How hard the brake slows the car.' },
    reverseSpeed: { type: 'number', default: 5, min: 0, max: 50, step: 0.1, label: 'Reverse speed', group: 'Advanced settings' },
    height: { type: 'number', default: 0, min: -50, max: 50, step: 0.01, label: 'Height', group: 'Advanced settings', hint: 'Up is positive. 0 puts a default 3D Object on the default floor (which is at -1). For a car scaled to 0.5, use -0.5.' },
    startOnTrack: { type: 'bool', default: true, label: 'Start on line', group: 'Advanced settings', hint: 'With a Track wired and the Start settings left at 0: the car starts on the start line, facing along the road.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced settings', hint: 'Shows Speed, Position and Chase angle on the node.' },
  },
  summary: (p, wired) => {
    const miss = ['steer', 'gas'].filter((k) => !wired?.has(k));
    return miss.length ? `not driven yet: wire ${miss.join(' and ')} from a Controller` : `top speed ${p.topSpeed}, grip ${p.grip}${wired?.has('track') ? ' · stays on the road' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const last = ctx.lastState<CarState>();
    const track = ctx.in.track ?? null;
    let start: CarState = { x: p.startX, z: p.startZ, heading: wrapDeg(p.startHeading), vx: 0, vz: 0 };
    if (track && p.startOnTrack && p.startX === 0 && p.startZ === 0 && p.startHeading === 0) start = { ...startPose(track), heading: wrapDeg(startPose(track).heading), vx: 0, vz: 0, seg: 0 };
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const counting = !!track && p.stopAfterLaps > 0;
    const raceOver = counting && (last?.state.lap?.lapsDone ?? 0) >= p.stopAfterLaps;
    const stepped = last ? stepCar(last.state, raceOver ? { ...p, stop: 1 } : p, dt, track) : start;
    const car: CarState = counting && track ? { ...stepped, lap: stepLaps(last?.state.lap ?? null, track, stepped.x, stepped.z, ctx.time.seconds) } : stepped;
    const pos: [number, number, number] = [car.x, p.height, car.z];
    const motion: MotionValue = { kind: 'motion', pos, rot: [0, car.heading, 0] };
    // the chase angle is wrapped too: the Camera's Angle around only goes -360..360, and -180 and 180 are the same view
    const chase = wrapDeg(-car.heading);
    return { motion, speed: Math.hypot(car.vx, car.vz), position: pos, chase, state: car };
  },
});
