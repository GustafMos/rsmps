/** What a live page of rooms remembers: the wave and kick through the glass, figures that pop in and hop. */
import { describe, expect, it } from 'vitest';
import { figureItem, figureKey, stepRooms, type Now, type RoomState } from './live';

const now = (over: Partial<Now>): Now => ({ seconds: 0, through: 0.5, count: 5, speed: 0.04, taps: 0, tapped: -1, picture: 0, open: false, look: 0, figures: [figureKey(1, 0)], ...over });
/** `seconds` of frames from `state`. */
function run(state: RoomState, seconds: number, over: Partial<Now> = {}): RoomState {
  for (let t = 1 / 60; t <= seconds + 1e-9; t += 1 / 60) state = stepRooms(state, now({ ...over, seconds: state.seconds + 1 / 60 }));
  return state;
}

describe('rooms that remember', () => {
  it('going through a screen sends a wave that is gone within a second and kicks the view', () => {
    let s = stepRooms(null, now({}));
    expect(s.rip).toBe(0);
    s = stepRooms(s, now({ seconds: 0.016, through: 1.1 }));
    expect(s.rip).toBeGreaterThan(0.9);
    expect(run(s, 0.05, { through: 1.1 }).fov).toBeGreaterThan(1);
    expect(run(s, 1, { through: 1.1 }).rip).toBeLessThan(0.05);
    // back through, the kick goes the other way; round from the first room to the last as well
    const back = stepRooms(run(s, 2, { through: 1.1 }), now({ seconds: 9, through: 0.9, speed: -1 }));
    expect(back.fovV).toBeLessThan(0);
  });

  it('a figure pops in and hops when it is tapped', () => {
    let s = stepRooms(null, now({}));
    s = run(s, 2);
    expect(s.figs[figureKey(1, 0)].s).toBeCloseTo(1, 2);
    s = run(s, 0.1, { taps: 1, tapped: figureItem(1, 0) });
    expect(s.figs[figureKey(1, 0)].hop).toBeGreaterThan(0.2);
    expect(Math.abs(run(s, 3, { taps: 1 }).figs[figureKey(1, 0)].hop)).toBeLessThan(0.01);
  });

  it('with time standing still nothing is set off', () => {
    const s = stepRooms(stepRooms(null, now({})), now({ through: 1.1, taps: 1, tapped: figureItem(1, 0) }));
    expect([s.rip, s.fovV, s.figs[figureKey(1, 0)].hv]).toEqual([0, 0, 0]);
  });
});
