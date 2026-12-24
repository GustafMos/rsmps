import { describe, expect, it } from 'vitest';
import { BalloonSim, type Home, type Step } from './balloon-sim';
import { TILE_RES, type Field } from './inflate';

/** A round blob as a letter. */
function disc(): Field {
  const sdf = new Float32Array(TILE_RES * TILE_RES);
  for (let y = 0; y < TILE_RES; y++) for (let x = 0; x < TILE_RES; x++) sdf[y * TILE_RES + x] = Math.hypot((x + 0.5) / TILE_RES - 0.5, (y + 0.5) / TILE_RES - 0.5) - 0.2;
  return { sdf, r: 0.1, box: [0.2, 0.2] };
}
const homes = (): Home[] => [-0.7, 0.7].map((x) => ({ x, y: 0, size: 2, rz: 0, R: 0.2, half: [0.45, 0.45, 0.3], field: disc() }));
const of = () => ({ homes: homes(), floor: -1 });
const step = (more: Partial<Step> = {}): Step => ({ dt: 1 / 30, index: 0, count: 2, finger: { x: 0, y: 3, down: false }, tiltX: 0, tiltY: 0, halfW: 1.4, portrait: true, floor: -1, greet: false, ...more });
const run = (sim: BalloonSim, seconds: number, more: Partial<Step> = {}) => {
  for (let t = 0; t < seconds; t += 1 / 30) sim.step(step(more), of);
};

describe('balloon hands', () => {
  it('a change of words melts, shows the next word after half a second and settles', () => {
    const sim = new BalloonSim(0, homes(), -1);
    sim.step(step({ index: 0.1 }), of);
    run(sim, 0.3, { index: 1 });
    expect(sim.shown).toBe(0);
    expect(sim.melt).toBeGreaterThan(0.6);
    run(sim, 3, { index: 1 });
    expect(sim.shown).toBe(1);
    expect(Math.abs(sim.melt)).toBeLessThan(0.01);
    expect(sim.poses()[0].x).toBeCloseTo(-0.7, 1);
  });

  it('a held balloon follows the finger and is dented, and springs back when let go', () => {
    const sim = new BalloonSim(0, homes(), -1);
    sim.step(step({ finger: { x: -0.7, y: 0, down: true } }), of);
    for (let k = 1; k <= 20; k++) sim.step(step({ finger: { x: -0.7, y: k * 0.03, down: true } }), of);
    expect(sim.poses()[0].y).toBeGreaterThan(0.25);
    expect(sim.pushed().length).toBeGreaterThan(0);
    run(sim, 3, { finger: { x: -0.7, y: 0.6, down: false } });
    expect(Math.abs(sim.poses()[0].y)).toBeLessThan(0.1);
    expect(sim.pushed()).toEqual([]);
  });

  it('a tap throws drops off, and they come home', () => {
    const sim = new BalloonSim(0, homes(), -1);
    const little = sim.balls(true).length;
    sim.step(step({ finger: { x: 0.7, y: 0, down: true } }), of);
    sim.step(step({ finger: { x: 0.7, y: 0, down: false } }), of);
    expect(sim.balls(true).length).toBe(little + 3);
    expect(sim.wob).toBeGreaterThan(0.02);
    run(sim, 5);
    expect(sim.balls(true).length).toBe(little);
  });
});
