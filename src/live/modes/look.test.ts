import { describe, expect, it } from 'vitest';
import { lookMode } from './look';
import type { ModeHost, ModePress } from './mode';

function host(pressed: () => ModePress | null = () => null) {
  let picked = -1;
  const opened: number[] = [];
  const h: ModeHost = {
    opts: { sections: 3, autoFall: 0, restAt: 0, rest: 0, loop: true, still: false },
    view: { innerWidth: 1000, innerHeight: 500, performance: { now: () => 0 } } as unknown as Window,
    position: 0,
    jump: () => undefined,
    acted: () => undefined,
    get pressed() {
      return pressed();
    },
    sitting: false,
    things: () => [{ item: 0, x: 100, y: 250 }, { item: 1, x: 500, y: 250 }, { item: 2, x: 900, y: 250 }],
    get picked() {
      return picked;
    },
    select: (i) => {
      picked = i;
    },
    open: (i) => (opened.push(i), true),
  };
  return { h, opened, picked: () => picked };
}

const run = (m: ReturnType<typeof lookMode>, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) m.step(1 / 60);
};

describe('Moves: Look round', () => {
  it('a wheel turns the view and springs back inside its ends, never moving the page', () => {
    const { h } = host();
    const m = lookMode(h);
    for (let i = 0; i < 20; i++) m.wheel!(300, 0, {} as WheelEvent);
    run(m, 0.4);
    expect(m.signals!().lookX).toBeGreaterThan(0.5);
    run(m, 5);
    expect(m.signals!().lookX).toBeCloseTo(0.8, 1);
    expect(h.position).toBe(0);
  });

  it('a drag turns and raises, with a soft end', () => {
    const { h } = host();
    const m = lookMode(h);
    const p: ModePress = { x: 500, y: 100, cx: 500, cy: 100, far: 0, age: 0 };
    m.down!(p);
    Object.assign(p, { cx: 100, cy: 250, far: 430 });
    m.move!(p);
    // pulled left: round to the right; pulled down: up
    expect(m.signals!().lookX).toBeCloseTo((0.4 * 1.3) / 0.55, 5);
    expect(m.signals!().lookY).toBeCloseTo(0.54, 5);
  });

  it('arrow keys pick the next thing that way and Enter opens it', () => {
    const { h, opened, picked } = host();
    const m = lookMode(h);
    m.key!('ArrowRight', true);
    expect(picked()).toBe(1);
    m.key!('ArrowRight', true);
    expect(picked()).toBe(2);
    expect(m.key!('Enter', true)).toBe(true);
    expect(opened).toEqual([2]);
  });
});
