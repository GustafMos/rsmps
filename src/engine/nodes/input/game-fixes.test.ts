import { describe, expect, it } from 'vitest';
import { buildTrack, nearestOnTrack, startPose } from '../../lib/track';
import { combineControls, controlsFromPad } from '../../../io/game-input';
import { stepCar, wrapDeg, type CarState, type DriveSettings } from './drive.node';
import { stepLaps, type LapState } from './lap-counter.node';
import type { TrackValue } from '../../types';

const S: DriveSettings = { steer: 0, gas: 1, topSpeed: 13, acceleration: 11, turning: 120, grip: 0.65, braking: 25, reverseSpeed: 5, offRoadSlow: 0.6 };

function pointAt(t: TrackValue, s: number): [number, number] {
  const f = ((((s % t.length) + t.length) % t.length) / t.length) * t.points.length;
  const i = Math.floor(f);
  const a = t.points[i];
  const b = t.points[(i + 1) % t.points.length];
  const u = f - i;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/** A simple driver: steers toward a point ahead on the centre line. */
function autopilot(c: CarState, t: TrackValue, look = 5): { steer: number; gas: number } {
  const hit = nearestOnTrack(t, c.x, c.z, c.seg);
  const [tx, tz] = pointAt(t, hit.s + look);
  const want = (Math.atan2(tx - c.x, tz - c.z) * 180) / Math.PI;
  const diff = wrapDeg(want - c.heading);
  return { steer: Math.max(-1, Math.min(1, diff / 25)), gas: Math.abs(diff) > 40 ? 0.3 : 0.9 };
}

describe('Drive heading and chase angle', () => {
  it('keeps the chase angle in (-180, 180] and continuous modulo 360 over 3+ full turns', () => {
    let c: CarState = { x: 0, z: 0, heading: 0, vx: 0, vz: 0 };
    let prev = -c.heading;
    let turned = 0;
    let lastRaw = 0;
    for (let i = 0; i < 60 * 40; i++) {
      c = stepCar(c, { ...S, steer: 1, gas: 1 }, 1 / 60);
      const chase = wrapDeg(-c.heading);
      expect(chase).toBeGreaterThan(-180);
      expect(chase).toBeLessThanOrEqual(180);
      const d = wrapDeg(chase - prev);
      expect(Math.abs(d)).toBeLessThan(5); // no jump but the wrap itself
      turned += d;
      prev = chase;
      expect(c.heading).toBeGreaterThan(-180);
      expect(c.heading).toBeLessThanOrEqual(180);
      lastRaw = turned;
    }
    expect(Math.abs(lastRaw)).toBeGreaterThan(360 * 3);
  });
  it('wrapDeg maps into (-180, 180]', () => {
    expect(wrapDeg(180)).toBe(180);
    expect(wrapDeg(-180)).toBe(180);
    expect(wrapDeg(190)).toBe(-170);
    expect(wrapDeg(720 + 30)).toBe(30);
  });
  it('a tiny negative speed does not flip the steering, real reversing does', () => {
    const tiny = stepCar({ x: 0, z: 0, heading: 0, vx: 0, vz: -0.2 }, { ...S, steer: 1, gas: 1 }, 1 / 60);
    expect(tiny.heading).toBeLessThanOrEqual(0.0001);
    expect(tiny.heading).toBeGreaterThanOrEqual(-0.0001);
    const coasting = stepCar({ x: 0, z: 0, heading: 0, vx: 0, vz: -2 }, { ...S, steer: 1, gas: 0 }, 1 / 60);
    expect(coasting.heading).toBe(0);
    const rev = stepCar({ x: 0, z: 0, heading: 0, vx: 0, vz: -3 }, { ...S, steer: 1, gas: -1 }, 1 / 60);
    expect(rev.heading).toBeLessThan(0);
  });
});

describe('Drive stop', () => {
  it('brakes to a halt and ignores gas and steer at stop = 1', () => {
    let c: CarState = { x: 0, z: 0, heading: 0, vx: 0, vz: 10 };
    for (let i = 0; i < 120; i++) c = stepCar(c, { ...S, steer: 1, gas: 1, stop: 1 }, 1 / 60);
    expect(Math.hypot(c.vx, c.vz)).toBeLessThan(0.01);
    expect(c.heading).toBeCloseTo(0, 3);
  });
});

describe('gamepad', () => {
  const pad = (x: number, y: number) => ({ axes: [x, y], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
  it('ignores a drifting stick', () => {
    const c = controlsFromPad(pad(0.12, -0.1));
    expect(c.steer).toBe(0);
    expect(c.gas).toBe(0);
  });
  it('a drifting pad does not override held keys', () => {
    const c = combineControls([{ steer: 1, gas: 1 }, controlsFromPad(pad(-0.14, 0.14))]);
    expect(c.steer).toBe(1);
    expect(c.gas).toBe(1);
  });
});

describe('autopilot reaches finished after 3 laps', () => {
  for (const [shape, seed, size, width] of [['oval', 1, 18, 3.4], ['twisty', 7, 20, 3.8]] as const) {
    for (const fps of [60, 20]) {
      it(`${shape} at ${fps} fps`, () => {
        const track = buildTrack(shape, seed, size, width);
        const sp = startPose(track);
        let c: CarState = { ...sp, vx: 0, vz: 0, seg: 0 };
        let lap: LapState | null = null;
        const seen: number[] = [];
        const dt = 1 / fps;
        for (let f = 0; f < fps * 400; f++) {
          const a = autopilot(c, track);
          c = stepCar(c, { ...S, ...a }, dt, track);
          lap = stepLaps(lap, track, c.x, c.z, f * dt);
          if (seen[seen.length - 1] !== lap.lapsDone) seen.push(lap.lapsDone);
          if (lap.lapsDone >= 3) break;
        }
        expect(seen).toEqual([0, 1, 2, 3]);
      });
    }
  }
});

describe('Drive stops after the laps', () => {
  it('halts the car once it has done the laps', async () => {
    const drive = (await import('./drive.node')).default;
    const track = buildTrack('oval', 1, 18, 3.4);
    const base = { startX: 0, startZ: 0, startHeading: 0, height: 0, startOnTrack: true, stop: 0, stopAfterLaps: 2, ...S };
    let state: { frame: number; state: CarState } | null = null as { frame: number; state: CarState } | null;
    let speed = 99;
    let laps = 0;
    for (let f = 0; f < 60 * 400; f++) {
      const car: CarState | undefined = state?.state;
      const a: { steer: number; gas: number } = car ? autopilot(car, track) : { steer: 0, gas: 1 };
      const out: any = (drive.render as any)({ params: { ...base, ...a }, in: { track }, lastState: () => state, time: { frame: f, fps: 60, seconds: f / 60 } });
      state = { frame: f, state: out.state };
      speed = out.speed;
      laps = out.state.lap.lapsDone;
      if (laps >= 2 && speed < 0.01) break;
    }
    expect(laps).toBe(2);
    expect(speed).toBeLessThan(0.01);
  });
});
