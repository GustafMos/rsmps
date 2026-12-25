import { describe, expect, it } from 'vitest';
import type { ModeHost, ModePress } from './mode';
import { roamMode } from './roam';

function make(tour: number[] = [], still = false) {
  let position = 0;
  let pressed: ModePress | null = null;
  let under = -1;
  const host: ModeHost = {
    opts: { sections: 3, autoFall: 0, restAt: 0, rest: 0, loop: false, still, tour, tourEvery: 2 },
    view: { innerWidth: 1000, innerHeight: 500 } as unknown as Window,
    get position() {
      return position;
    },
    set position(v) {
      position = v;
    },
    jump: (v) => {
      position = v;
    },
    acted: () => undefined,
    get pressed() {
      return pressed;
    },
    sitting: false,
    things: () => [{ item: 0, x: 100, y: 100 }, { item: 2, x: 520, y: 260 }],
    hit: () => under,
  };
  const mode = roamMode(host);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) mode.step(1 / 60);
  };
  const press = (x: number, y: number, touch: boolean, item: number) => {
    under = item;
    pressed = { x, y, cx: x, cy: y, far: 0, age: 0, touch };
    mode.down!(pressed);
    return pressed;
  };
  const tap = (item: number, touch = true) => {
    const p = press(500, 250, touch, item);
    pressed = null;
    return mode.up!(p, true, item);
  };
  const drag = (dx: number, dy: number, touch: boolean, item = -1) => {
    const p = press(500, 250, touch, item);
    Object.assign(p, { cx: p.x + dx, cy: p.y + dy, far: Math.hypot(dx, dy) });
    mode.move!(p);
    return () => {
      pressed = null;
      mode.up!(p, false, -1);
    };
  };
  return { mode, run, tap, drag, at: () => position, point: (item: number) => (under = item) };
}

describe('Roam', () => {
  it('starts with nothing open and shows the list until it is touched', () => {
    const m = make([2, 0]);
    expect(m.at()).toBe(-1);
    m.run(0.6);
    expect(m.at()).toBe(2);
    m.run(2);
    expect(m.at()).toBe(0);
    m.tap(-1);
    expect(m.at()).toBe(-1);
    m.run(5);
    expect(m.at()).toBe(-1);
    const still = make([2], true);
    still.run(2);
    expect(still.at()).toBe(-1);
  });

  it('opens on a tap, answers a second tap with the project, and shuts beside', () => {
    const m = make();
    expect(m.tap(1)).toBeUndefined();
    expect(m.at()).toBe(1);
    m.run(0.5);
    expect(m.tap(1)).toBe(1);
    m.tap(-1);
    expect(m.at()).toBe(-1);
  });

  it('shows a knot: its things open their project, anything else leaves', () => {
    const m = make();
    m.tap(4);
    expect(m.at()).toBe(4);
    expect(m.tap(2)).toBe(2);
    m.tap(-1);
    expect(m.at()).toBe(-1);
  });

  it('pans with a finger and then opens what came to the middle; a mouse turns the view; a thing is pulled', () => {
    const m = make();
    const up = m.drag(80, 0, true);
    expect(m.mode.signals!().panX).toBeGreaterThan(0.1);
    up();
    m.run(1.5);
    expect(m.at()).toBe(2);
    const mouse = make();
    mouse.drag(100, 0, false)();
    expect(mouse.mode.signals!().lookX).toBeGreaterThan(0.3);
    expect(mouse.mode.signals!().panX).toBe(0);
    const pull = make();
    pull.drag(50, 50, false, 1);
    expect(pull.mode.signals!()).toMatchObject({ grab: 1, lookX: 0 });
  });

  it('opens under a resting mouse, moves over after a moment, shuts on leaving', () => {
    const m = make();
    m.point(0);
    m.mode.hover!(1, 1);
    expect(m.at()).toBe(0);
    m.point(1);
    m.mode.hover!(2, 2);
    expect(m.at()).toBe(0);
    m.run(0.2);
    expect(m.at()).toBe(1);
    m.point(-1);
    m.mode.hover!(3, 3);
    m.run(0.3);
    expect(m.at()).toBe(-1);
  });

  it('the wheel zooms and shuts, two fingers only zoom; arrows go through, Escape shuts', () => {
    const m = make();
    m.tap(1);
    m.mode.pinch!(1.5);
    expect(m.at()).toBe(1);
    m.mode.wheel!(0, -200, {} as WheelEvent);
    expect(m.at()).toBe(-1);
    m.run(1);
    expect(m.mode.signals!().zoom).toBeGreaterThan(0.5);
    m.mode.key!('ArrowRight', true);
    expect(m.at()).toBe(2);
    m.mode.key!('ArrowRight', true);
    expect(m.at()).toBe(0);
    m.mode.key!('Escape', true);
    expect(m.at()).toBe(-1);
  });
});
