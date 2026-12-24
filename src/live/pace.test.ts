/** The live page's size: a slow machine gets to a smooth picture fast, and the floor is left only when it has to be. */
import { describe, expect, it } from 'vitest';
import { Pace } from './pace';

/** Run a machine whose picture takes `full` ms at full size for `seconds`. */
function run(full: number, seconds: number, floor = 0.45, bottom = 0.25): Pace {
  const pace = new Pace();
  for (let t = 0; t < seconds * 1000; ) {
    const ms = Math.max(16, full * pace.scale * pace.scale);
    t += ms;
    pace.sample(ms, floor, bottom);
  }
  return pace;
}

describe('Pace', () => {
  it('leaves a fast machine at full size', () => {
    expect(run(16, 20).scale).toBe(1);
  });

  it('brings a slow one to the floor within about two seconds', () => {
    expect(run(400, 2.2).scale).toBeLessThanOrEqual(0.45);
  });

  it('stops where the picture is smooth, above the floor', () => {
    const s = run(70, 20).scale;
    expect(s).toBeGreaterThan(0.45);
    expect(70 * s * s).toBeLessThanOrEqual(42);
  });

  it('goes under the floor only while still too slow there', () => {
    expect(run(150, 20).scale).toBeGreaterThanOrEqual(0.45);
    const s = run(900, 20).scale;
    expect(s).toBeLessThan(0.45);
    expect(s).toBeGreaterThanOrEqual(0.25);
  });
});
