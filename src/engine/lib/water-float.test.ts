import { describe, expect, it } from 'vitest';
import type { WaterValue } from '../types';
import { floatMatrix, hullOf } from './water-float';

/** make_scene's sea for waves of 0.35 (m): height 0.35, biggest wave 8.75 long. */
const sea = (phase: number): WaterValue => ({ kind: 'water', level: 0, waves: { height: 0.35, size: 8.75, choppy: 0.55, windDeg: 20, speed: 1 }, phase, depth: 2, endless: true, half: 6, center: [0, 0], deep: [0, 0, 0], shallow: [0, 0, 0], clarity: 0.5, foam: 0, foamColor: [1, 1, 1] });

/** The largest tip in degrees over a loop, at a few places and headings, of a hull `length` x `width`. */
function maxTilt(length: number, width: number): number {
  let worst = 0;
  for (const [x, z] of [[0, 0], [13, 4], [-7, 21]]) {
    for (const turn of [0, 30, 90, 140]) {
      const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
      const hull = hullOf({ min: [-width / 2, 0, -length / 2], max: [width / 2, 1, length / 2] }, [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, 0, z, 1]);
      for (let i = 0; i < 48; i++) {
        const m = floatMatrix(sea(i / 48), hull, 1);
        worst = Math.max(worst, (Math.acos(Math.min(1, m[5])) * 180) / Math.PI);
      }
    }
  }
  return worst;
}

describe('floating', () => {
  it('a hull the size of the waves tips a little, a buoy with them, a ship hardly at all', () => {
    const buoy = maxTilt(0.2 * 8.75, 0.2 * 8.75);
    const boat = maxTilt(9, 3.4);
    const same = maxTilt(8.75, 8.75 / 3);
    const ship = maxTilt(5 * 8.75, 5 * 2.5);
    process.stdout.write(`max tilt (deg): buoy ${buoy.toFixed(2)} boat ${boat.toFixed(2)} hull1x ${same.toFixed(2)} ship5x ${ship.toFixed(2)}\n`);
    expect(boat).toBeGreaterThan(1);
    expect(boat).toBeLessThan(5);
    expect(same).toBeLessThan(5);
    expect(buoy).toBeGreaterThan(boat * 1.8);
    expect(ship).toBeLessThan(0.5);
  });
});
