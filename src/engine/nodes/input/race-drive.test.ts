import { describe, expect, it } from 'vitest';
import { buildTrack, nearestOnTrack, startPose, wallDistance } from '../../lib/track';
import { stepCar, type CarState, type DriveSettings } from './drive.node';
import { stepLaps, type LapState } from './lap-counter.node';

const S: DriveSettings = { steer: 0, gas: 1, topSpeed: 12, acceleration: 10, turning: 120, grip: 0.8, braking: 25, reverseSpeed: 5, offRoadSlow: 0.6 };
const track = buildTrack('oval', 1, 15, 3.4);

function drive(c: CarState, s: DriveSettings, seconds: number, tr: typeof track | null): CarState {
  for (let i = 0; i < seconds * 60; i++) c = stepCar(c, s, 1 / 60, tr);
  return c;
}

describe('Drive on a track', () => {
  it('is slower on the grass than on the road, going the same way', () => {
    const sp = startPose(track);
    // road: along the road
    const onRoad = drive({ ...sp, vx: 0, vz: 0 }, S, 1.2, track);
    // grass: just beyond the road edge, same heading, going straight on (wall is further out)
    const off = { x: sp.x, z: sp.z - (track.width / 2 + 0.8), heading: sp.heading, vx: 0, vz: 0 };
    const onGrass = drive(off, { ...S, topSpeed: 12 }, 1.2, track);
    expect(Math.hypot(onGrass.vx, onGrass.vz)).toBeLessThan(Math.hypot(onRoad.vx, onRoad.vz) * 0.8);
  });
  it('does not slow down with offRoadSlow 0', () => {
    const sp = startPose(track);
    const off = { x: sp.x, z: sp.z - (track.width / 2 + 0.8), heading: sp.heading, vx: 0, vz: 0 };
    const a = drive(off, { ...S, offRoadSlow: 0 }, 1, track);
    const b = drive(off, { ...S, offRoadSlow: 0 }, 1, null);
    expect(Math.hypot(a.vx, a.vz)).toBeCloseTo(Math.hypot(b.vx, b.vz), 0);
  });
  it('cannot drive out through the wall, and loses speed hitting it', () => {
    const sp = startPose(track);
    // aim straight out of the road, to the outside (-z at the start)
    let c: CarState = { x: sp.x, z: sp.z, heading: 180, vx: 0, vz: 0 };
    let maxDist = 0;
    for (let i = 0; i < 600; i++) {
      c = stepCar(c, { ...S, offRoadSlow: 0 }, 1 / 60, track);
      maxDist = Math.max(maxDist, nearestOnTrack(track, c.x, c.z).dist);
    }
    expect(maxDist).toBeLessThanOrEqual(wallDistance(track) + 0.01);
    expect(Math.hypot(c.vx, c.vz)).toBeLessThan(12 * 0.9);
  });
  it('without a track it behaves as before', () => {
    const c = drive({ x: 0, z: 0, heading: 0, vx: 0, vz: 0 }, S, 2, null);
    expect(c.z).toBeGreaterThan(10);
    expect(c.seg).toBeUndefined();
  });
});

/** Drive the lap counter along the centre line: `at` is the road distance from the start line. */
function at(s: number) {
  const L = track.length;
  const f = (((s % L) + L) % L) / L * track.points.length;
  const i = Math.floor(f);
  const a = track.points[i];
  const b = track.points[(i + 1) % track.points.length];
  const u = f - i;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] as const;
}
function run(distances: number[]): LapState {
  let st: LapState | null = null;
  distances.forEach((d, k) => {
    const [x, z] = at(d);
    st = stepLaps(st, track, x, z, k * 0.5);
  });
  return st!;
}
const ramp = (from: number, to: number, step = 0.8): number[] => {
  const out: number[] = [];
  const dir = Math.sign(to - from);
  for (let d = from; dir > 0 ? d <= to : d >= to; d += dir * step) out.push(d);
  return out;
};

describe('Lap counter', () => {
  const L = track.length;
  it('counts forward laps', () => {
    expect(run(ramp(0, L * 1.05)).lapsDone).toBe(1);
    expect(run(ramp(0, L * 2.05)).lapsDone).toBe(2);
    expect(run(ramp(0, L * 3.05)).lapsDone).toBe(3);
    expect(run(ramp(0, L * 0.9)).lapsDone).toBe(0);
  });
  it('records lap time and best lap', () => {
    const st = run(ramp(0, L * 2.05));
    expect(st.bestLap).toBeGreaterThan(0);
  });
  it('reversing over the line does not count, nor does going back and forth over it', () => {
    // start just behind the line, go back, forth across the line a few times
    const wiggle = [...ramp(-3, 3), ...ramp(3, -3), ...ramp(-3, 3), ...ramp(3, -3), ...ramp(-3, 3)];
    expect(run(wiggle).lapsDone).toBe(0);
    // drive a whole lap backwards: no lap
    expect(run(ramp(0, -L * 1.2)).lapsDone).toBe(0);
    // half a lap forward, then reverse over the line the wrong way, then forward again
    const cheat = [...ramp(0, L * 0.6), ...ramp(L * 0.6, -2), ...ramp(-2, 3)];
    expect(run(cheat).lapsDone).toBe(0);
  });
  it('a start a little behind the line is not a lap by itself', () => {
    expect(run(ramp(L - 3, L + 3)).lapsDone).toBe(0);
  });
});
