import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadRapier, makeRapierBackend } from './rapier';
import { DEFAULT_BODY, clearRuns, getRun, noInputs, runSignature, type SimRun } from './sim';
import type { WaterSpec } from './buoyancy';
import type { BodySpec, PhysBackend, WorldSpec } from './types';

let backend: PhysBackend;
beforeAll(async () => {
  backend = makeRapierBackend(await loadRapier());
}, 60_000);
afterAll(() => clearRuns());

const water = (o: Partial<WaterSpec> = {}): WaterSpec => ({
  level: -1,
  waves: { height: 0.3, size: 7, choppy: 0.5, windDeg: 20, speed: 1 },
  depth: 4,
  endless: true,
  half: 6,
  center: [0, 0],
  loopFrames: 240,
  startFrame: 0,
  ...o,
});
const world = (o: Partial<WorldSpec> = {}): WorldSpec => ({
  gravity: [0, -9.81, 0],
  floor: true,
  floorHeight: -5,
  floorBounce: 0.3,
  floorFriction: 0.6,
  walls: false,
  damping: 0,
  roomWidth: 8,
  roomDepth: 8,
  timeScale: 1,
  substeps: 2,
  fps: 30,
  water: water(),
  ...o,
});
const body = (o: Partial<BodySpec> = {}): BodySpec => ({ ...DEFAULT_BODY, ...o });
let n = 0;
const run = (bodies: BodySpec[], w: WorldSpec, tag = `w${n++}`): SimRun => getRun(runSignature(bodies, w, tag), bodies, w, backend, 0);

describe('water: buoyancy', () => {
  it('a ball dropped above the water splashes in and floats near the level, not on the floor', async () => {
    const r = run([body({ pos: [0, 3, 0], size: [0.5, 1, 1] })], world());
    await r.ensure(240, () => noInputs(1));
    const ys = [200, 210, 220, 230, 240].map((k) => r.body(k, 0)!.pos[1]);
    for (const y of ys) {
      expect(y).toBeGreaterThan(-1.5);
      expect(y).toBeLessThan(-0.6);
    }
    // it did go under first, and it is wet at the end
    let low = 0;
    for (let k = 0; k <= 240; k++) low = Math.min(low, r.body(k, 0)!.pos[1]);
    expect(low).toBeLessThan(-1.0);
    expect(r.wet(240, 0)).toBeGreaterThan(0.2);
  });

  it('is deterministic: two fresh runs match bit for bit', async () => {
    const bodies = [body({ pos: [0, 3, 0] }), body({ shape: 'box', size: [1, 1, 1], pos: [0.4, 4, 0.2], rot: [20, 10, 30] })];
    const a = run(bodies, world(), 'wd-a');
    await a.ensure(200, () => noInputs(2));
    const b = run(bodies, world(), 'wd-b');
    await b.ensure(200, () => noInputs(2));
    expect(a).not.toBe(b);
    expect(Array.from(a.frames[200])).toEqual(Array.from(b.frames[200]));
  });

  it('a body that sinks goes down far below the level', async () => {
    const r = run([body({ pos: [0, 1, 0], sinks: true })], world());
    await r.ensure(240, () => noInputs(1));
    expect(r.body(240, 0)!.pos[1]).toBeLessThan(-2.5);
  });

  it('the splash starts when the body first touches the surface, with a strength from the speed', async () => {
    const r = run([body({ pos: [0, 4, 0] })], world({ water: water({ waves: { height: 0, size: 7, choppy: 0, windDeg: 0, speed: 0 } }) }));
    await r.ensure(120, () => noInputs(1));
    expect(r.splash(0, 0).t).toBeNull();
    // falls 4.5 - 0.5 radius = 4 above the level: about 0.9 s
    expect(r.splash(10, 0).t).toBeNull();
    const s = r.splash(60, 0);
    expect(s.t).not.toBeNull();
    expect(s.t!).toBeGreaterThan(0.8);
    expect(s.t!).toBeLessThan(1.3);
    expect(s.strength).toBeGreaterThan(0.6);
    expect(Math.abs(s.at[0])).toBeLessThan(0.1);
  });

  it('a body that starts in the water has no splash', async () => {
    const r = run([body({ pos: [0, -1.2, 0] })], world());
    await r.ensure(30, () => noInputs(1));
    expect(r.splash(30, 0).t).toBeNull();
  });

  it('water is part of the run signature, and a different wave is a different run', () => {
    const b = [body()];
    const dry = world({ water: undefined });
    expect(runSignature(b, dry, 'x')).not.toBe(runSignature(b, world(), 'x'));
    expect(runSignature(b, world(), 'x')).not.toBe(runSignature(b, world({ water: water({ level: 0 }) }), 'x'));
    expect(runSignature(b, world(), 'x')).not.toBe(runSignature(b, world({ water: water({ waves: { height: 0.5, size: 7, choppy: 0.5, windDeg: 20, speed: 1 } }) }), 'x'));
  });

  it('outside a finite pool nothing floats', async () => {
    const r = run([body({ pos: [20, 2, 0] })], world({ floorHeight: -3, water: water({ endless: false, half: 4 }) }));
    await r.ensure(180, () => noInputs(1));
    expect(r.body(180, 0)!.pos[1]).toBeLessThan(-2.3);
  });

  it('a body that sinks ends resting near the floor of the water, below the surface; a floater stays at the top', async () => {
    const r = run([body({ pos: [0, 2, 0], sinks: true, size: [0.5, 1, 1] }), body({ pos: [3, 2, 0], size: [0.5, 1, 1] })], world());
    await r.ensure(300, () => noInputs(2));
    const sunk = r.body(300, 0)!.pos[1];
    // floor at -5, a ball of radius 0.5 rests at about -4.5
    expect(sunk).toBeLessThan(-4);
    expect(sunk).toBeGreaterThan(-5);
    expect(r.body(300, 1)!.pos[1]).toBeGreaterThan(-1.5);
    expect(r.splash(300, 0).sinks).toBe(true);
    expect(r.splash(300, 1).sinks).toBeUndefined();
  });
});
