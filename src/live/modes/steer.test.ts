import { describe, expect, it } from 'vitest';
import type { ModeHost, ModePress } from './mode';
import { steerMode } from './steer';

function setup(autoFall = 0) {
  let s = 3;
  let clock = 0;
  let pressed: ModePress | null = null;
  const host: ModeHost = {
    opts: { sections: 5, autoFall, restAt: 0, rest: 0, loop: true, still: false },
    view: { innerWidth: 360, innerHeight: 780, performance: { now: () => clock } } as unknown as Window,
    get position() {
      return s;
    },
    set position(v: number) {
      s = v;
    },
    jump: (v) => {
      s = v;
    },
    acted: () => {},
    get pressed() {
      return pressed;
    },
    sitting: false,
  };
  const mode = steerMode(host);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      clock += 1000 / 60;
      mode.step(1 / 60);
    }
  };
  const stroke = (dx: number, dy: number, hold = 0) => {
    const p: ModePress = { x: 180, y: 500, cx: 180, cy: 500, far: 0, age: 0, touch: true };
    pressed = p;
    mode.down!(p);
    for (let i = 1; i <= 6; i++) {
      p.cx = 180 + (dx * i) / 6;
      p.cy = 500 + (dy * i) / 6;
      p.far = Math.hypot(p.cx - 180, p.cy - 500);
      mode.move!(p);
      run(1 / 60);
    }
    run(hold);
    pressed = null;
    mode.up!(p, false);
  };
  return { mode, run, stroke, at: () => s };
}

describe('Fall and steer', () => {
  it('starts at the top, scrolls one screen for 13 metres and flings on', () => {
    const { run, stroke, at } = setup();
    expect(at()).toBe(0);
    stroke(0, -390, 0.5);
    run(2);
    expect(at()).toBeCloseTo(6.5 / 17, 2);
    stroke(0, -390);
    run(3);
    expect(at()).toBeGreaterThan(20 / 17);
  });

  it('keeps the lane a sideways drag left, and does not scroll with it', () => {
    const { mode, run, stroke, at } = setup();
    stroke(90, 10);
    run(3);
    expect(mode.signals!().lane).toBeCloseTo(0.65, 2);
    expect(at()).toBeCloseTo(0, 3);
    stroke(-90, 0);
    expect(mode.signals!().lane).toBeCloseTo(0, 2);
    mode.key!('ArrowLeft', true);
    expect(mode.signals!().lane).toBeCloseTo(-0.35, 2);
  });

  it('falls on while a finger is down', () => {
    const { stroke, at } = setup(0.035);
    stroke(1, 0, 2);
    expect(at()).toBeGreaterThan(0.02);
  });
});
