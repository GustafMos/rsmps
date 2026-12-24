import { expect, it } from 'vitest';
import { LANE_HOME, stepDrive, stepPicture, stepPull, type DriveState, type Ground, type Hands } from './drive';
import { parseEvents, unknownWords } from './events';
import { ROAD_LOOKS } from './looks';
import { parseLengths, roadScene, roadSpots, type RoadInput } from './scene';

const hands: Hands = { lane: 0, steer: 0, gas: 0, brake: 0, taps: 0 };
const ground: Ground = { s: 0, length: 2000, speed: 17, park: 0, parkX: 6, curveX: 0, low: false, fly: false, toys: [], ramps: [] };

/** Drive for `seconds` at 60 a second, the road going by at `speed` m/s. */
function run(state: DriveState | null, seconds: number, h: Partial<Hands> = {}, g: Partial<Ground> = {}, speed = 17): { state: DriveState; all: DriveState[] } {
  const all: DriveState[] = [];
  let t = state?.seconds ?? 0;
  let s = state?.s ?? 0;
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    s = (s + speed / 60) % ground.length;
    state = stepDrive(state, { ...hands, ...h }, { ...ground, ...g, s }, t);
    all.push(state);
  }
  return { state: state!, all };
}

it('changes lane on a spring, leaning and yawing, and comes back', () => {
  const start = run(null, 1).state;
  expect(Math.abs(start.x - LANE_HOME)).toBeLessThan(0.6);
  const { state, all } = run(start, 2, { lane: -1 });
  expect(state.x).toBeCloseTo(-8.6, 1);
  expect(Math.max(...all.map((a) => a.yaw))).toBeGreaterThan(0.1);
  expect(state.marks.length).toBeGreaterThan(0);
  // far left is reachable, and no lane goes past the edge
  expect(run(state, 2, { lane: -1, steer: -1 }).state.x).toBeCloseTo(-8.6, 1);
});

it('is a new object each frame and the same step twice gives the same', () => {
  const a = run(null, 1).state;
  const copy = structuredClone(a);
  const one = stepDrive(a, { ...hands, taps: 1 }, { ...ground, s: a.s + 0.3 }, a.seconds + 1 / 60);
  const two = stepDrive(a, { ...hands, taps: 1 }, { ...ground, s: a.s + 0.3 }, a.seconds + 1 / 60);
  expect(a).toEqual(copy);
  expect(one).toEqual(two);
  expect(one.pv).toBeGreaterThan(a.pv + 1);
});

it('measures speed from the road, tips when it speeds up, and a far jump is no speed', () => {
  const slow = run(null, 1).state;
  expect(slow.v).toBeCloseTo(17, 1);
  const fast = run(slow, 0.3, {}, {}, 54);
  expect(Math.max(...fast.all.map((a) => a.pitch))).toBeGreaterThan(0.01);
  const jumped = stepDrive(slow, hands, { ...ground, s: slow.s + 700 }, slow.seconds + 1 / 60);
  expect(jumped.v).toBeCloseTo(slow.v, 0);
});

it('knocks cones flying once, jumps off a ramp, slower down on the moon, floats above the clouds', () => {
  const start = run(null, 0.5).state;
  const toys = [{ key: 4, s: start.s + 5, x: LANE_HOME, kind: 'cone' }];
  const hit = run(start, 0.5, {}, { toys });
  expect(hit.state.gone.map((g) => g.key)).toEqual([4]);
  expect(hit.state.flyers).toHaveLength(1);
  expect(hit.state.flyers[0].y).toBeGreaterThan(1);
  const ramp = { ramps: [{ s: start.s + 5, x: LANE_HOME }] };
  const air = (g: Partial<Ground>) => run(start, 3, {}, { ...ramp, ...g }).all.filter((a) => a.y > 0).length;
  expect(air({})).toBeGreaterThan(20);
  expect(air({ low: true })).toBeGreaterThan(air({}) * 1.4);
  expect(run(start, 5, {}, { fly: true }).state.y).toBeGreaterThan(4);
});

it('pulls over to the billboard, overshooting with the camera, and drives on from there', () => {
  let state = run(null, 0.5).state;
  for (let i = 1; i <= 60; i++) state = stepDrive(state, hands, { ...ground, s: state.s, park: i / 60 }, state.seconds + 1 / 60);
  expect(state.x).toBeCloseTo(6);
  expect(state.lamp).toBeGreaterThan(0.9);
  const after = stepDrive(state, hands, { ...ground, s: state.s, park: 0.9 }, state.seconds + 1 / 60);
  expect(Math.abs(after.x - 6)).toBeLessThan(0.2);
  let pull = { k: 0, kv: 0 };
  let most = 0;
  for (let i = 0; i < 180; i++) {
    pull = stepPull({ ...pull, eye: [0, 0, 0], look: [0, 0, 0], fov: 56, roll: 0 }, 1, 1 / 60);
    most = Math.max(most, pull.k);
  }
  expect(most).toBeGreaterThan(1.004);
  expect(pull.k).toBeCloseTo(1, 2);
});

it('wipes to the next picture only near, and to the one asked for', () => {
  let p = stepPicture(undefined, 3, null, true, 0, 0);
  for (let i = 0; i < 140; i++) p = stepPicture(p, 3, null, true, 0, 1 / 60);
  expect(p.fade).toBeGreaterThan(0);
  for (let i = 0; i < 30; i++) p = stepPicture(p, 3, null, true, 0, 1 / 60);
  expect([p.cur, p.next]).toEqual([1, 1]);
  p = stepPicture(p, 3, 0, false, 0, 1 / 60);
  expect(p.next).toBe(0);
});

it('reads events a project a line', () => {
  const e = parseEvents('cones, Tunnel rings 3\n\nfly,wobble', 4);
  expect(e).toEqual([[{ word: 'cones', args: [] }, { word: 'tunnel', args: ['rings', '3'] }], [], [{ word: 'fly', args: [] }, { word: 'wobble', args: [] }], []]);
  expect(unknownWords(e)).toEqual(['wobble']);
});

const input = (more: Partial<RoadInput> = {}): RoadInput => ({ width: 390, height: 844, count: 3, looks: ROAD_LOOKS, aspects: [1.6, 1.6, 1.6], stretch: 240, position: 0, speed: 0, steer: 0, drive: false, open: 0, openItem: 0, openAt: [0.5, 0.24], openSize: [0.93, 0.36], camera: 1, bend: 1, amount: 1, phase: 0, loopSeconds: 8, ...more });

it('makes stretches of different length, the longer one leading in before its first sign', () => {
  const even = roadScene(input());
  const long = roadScene(input({ lengths: parseLengths('1.5 1 1') }));
  expect([even.length, long.length]).toEqual([720, 840]);
  expect(long.signs.at(-1)!.d - even.signs.at(-1)!.d).toBeCloseTo(120);
  // half way through project 2 is half way along its stretch
  expect(roadScene(input({ lengths: parseLengths('1.5 1 1'), position: 1.5 })).s).toBeCloseTo(480);
});

it('lays cones, balloons and ramps where the events ask, and keeps far billboards easy to tap', () => {
  const events = parseEvents('cones, balloons, ramps', 3);
  expect(roadScene(input()).props.cone).toBeUndefined();
  const props = roadScene(input({ events, stretch: 800 })).props;
  expect((props.cone ?? props.balloonA ?? props.balloonB).length).toBeGreaterThan(0);
  expect(props.ramp.length).toBeGreaterThan(0);
  for (const s of roadSpots(roadScene(input()), String)) expect((s.quad[2] - s.quad[0]) * 390).toBeGreaterThan(43);
});

it('stays in the air from one flying stretch to the next, and lands before the last one ends', () => {
  const height = (position: number) => {
    let last: DriveState | null = null;
    for (let i = 1; i <= 240; i++) {
      last = roadScene({
        width: 390, height: 844, count: 3, looks: ROAD_LOOKS, aspects: [], stretch: 344, position, speed: 0, steer: 0, drive: false,
        open: 0, openItem: 0, openAt: [0.5, 0.5], openSize: [0.5, 0.5], camera: 1, bend: 1, amount: 1, phase: 0, loopSeconds: 24,
        events: parseEvents('fly\nfly\n', 3), live: { last, seconds: i / 60 },
      }).state!;
    }
    return last!.y;
  };
  expect(height(1)).toBeGreaterThan(4);
  expect(height(1.9)).toBeLessThan(0.5);
});

it('with Signs wait, keeps the overhead signs away until a little after the first drive', () => {
  let state: DriveState | null = null;
  let t = 0;
  const at = (position: number, gas = 0) => {
    const road = roadScene(input({ signsWait: true, gas, position, live: { last: state, seconds: (t += 1 / 60) } }));
    state = road.state ?? null;
    return road.signs.length;
  };
  expect(at(0)).toBe(0);
  expect(at(0.001, 1)).toBe(0);
  for (let p = 0.002; p < 0.1; p += 0.004) at(p);
  expect(at(0.1)).toBeGreaterThan(0);
  expect(roadScene(input({ signsWait: true })).signs.length).toBeGreaterThan(0);
});
