/** Moves "Turn pages": the book opens by itself, keys, taps, drags and flicks turn one page, the wheel holds it. */
import { describe, expect, it } from 'vitest';
import { onQuad } from '../card-player';
import { restingInput } from '../host';
import { Visitor, type InputOptions } from '../input';

function make(over: Partial<InputOptions> = {}) {
  const on = new Map<string, (e: unknown) => void>();
  let clock = 0;
  const view = { innerWidth: 400, innerHeight: 800, performance: { now: () => clock }, addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f), removeEventListener: () => undefined } as unknown as Window;
  const v = new Visitor({ sections: 3, autoFall: 0, restAt: 0.5, rest: 0, loop: false, still: false, moves: 'leaf', ...over }, view);
  const out = restingInput();
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      clock += 1000 / 60;
      v.step(1 / 60, out);
    }
    return out;
  };
  const fire = (type: string, e: Record<string, unknown> = {}) => on.get(type)!({ preventDefault: () => undefined, target: null, button: 0, timeStamp: clock, deltaMode: 0, pointerId: 1, pointerType: 'touch', ...e });
  const drag = (x0: number, x1: number, seconds: number) => {
    fire('pointerdown', { clientX: x0, clientY: 400 });
    const steps = Math.max(2, Math.round(seconds * 60));
    for (let n = 1; n <= steps; n++) {
      run(1 / 60);
      fire('pointermove', { clientX: x0 + ((x1 - x0) * n) / steps, clientY: 400 });
    }
  };
  const lift = (x: number) => fire('pointerup', { clientX: x, clientY: 400 });
  return { out, run, fire, drag, lift };
}

/** A book that has opened. */
const open = () => {
  const a = make();
  a.run(4);
  return a;
};

describe('turning pages', () => {
  it('starts shut and opens by itself; without motion it starts open', () => {
    const a = make();
    expect(a.run(0.1).position).toBeCloseTo(-1, 2);
    expect(a.run(4).position).toBeCloseTo(0, 2);
    expect(make({ still: true }).run(0.1).position).toBeCloseTo(0, 6);
  });

  it('keys turn one page and stop at the shut covers', () => {
    const a = open();
    const key = (k: string) => {
      a.fire('keydown', { key: k });
      a.fire('keyup', { key: k });
    };
    key('ArrowRight');
    expect(a.run(3).position).toBeCloseTo(1, 2);
    for (let n = 0; n < 5; n++) {
      key('ArrowRight');
      a.run(3);
    }
    expect(a.out.position).toBeCloseTo(3, 2);
    for (let n = 0; n < 8; n++) {
      key('ArrowLeft');
      a.run(3);
    }
    expect(a.out.position).toBeCloseTo(-1, 2);
  });

  it('a slow drag takes the page along; short of the mark it falls back, past it it turns', () => {
    const a = open();
    a.drag(300, 270, 1);
    expect(a.out.position).toBeGreaterThan(0.05);
    a.run(0.2);
    a.lift(270);
    expect(a.run(3).position).toBeCloseTo(0, 2);
    a.drag(300, 180, 1);
    a.run(0.2);
    a.lift(180);
    expect(a.run(3).position).toBeCloseTo(1, 2);
  });

  it('a flick turns one page however short; a hard long drag too', () => {
    const a = open();
    a.drag(300, 250, 0.05);
    a.lift(250);
    expect(a.run(3).position).toBeCloseTo(1, 2);
    a.drag(390, 0, 0.3);
    a.lift(0);
    expect(a.run(3).position).toBeCloseTo(2, 2);
  });

  it('a tap at the edges turns, in the middle it does not', () => {
    const a = open();
    const tap = (x: number) => {
      a.fire('pointerdown', { clientX: x, clientY: 400 });
      a.run(0.05);
      a.lift(x);
    };
    tap(200);
    expect(a.run(3).position).toBeCloseTo(0, 2);
    tap(380);
    expect(a.run(3).position).toBeCloseTo(1, 2);
    tap(20);
    expect(a.run(3).position).toBeCloseTo(0, 2);
  });

  it('the wheel holds the page in the air and lets it fall the way it was going', () => {
    const a = open();
    a.fire('wheel', { deltaY: 100, deltaX: 0 });
    a.run(0.1);
    expect(a.out.position).toBeGreaterThan(0.1);
    expect(a.out.position).toBeLessThan(0.6);
    expect(a.run(3).position).toBeCloseTo(1, 2);
  });

  it('arrow down pulls the tab', () => {
    const a = open();
    a.fire('keydown', { key: 'ArrowDown' });
    expect(a.run(0.05).brake).toBe(1);
    a.fire('keyup', { key: 'ArrowDown' });
    expect(a.run(0.5).brake).toBe(0);
    expect(a.out.position).toBeCloseTo(0, 2);
  });
});

describe('a video on its card', () => {
  it('the card window is mapped onto its four corners', () => {
    const m = onQuad(100, 50, [10, 20, 110, 20, 110, 70, 10, 70]);
    expect(m).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,10,20,0,1)');
  });
});
