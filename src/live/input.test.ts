/** The visitor of a live page: the fall by itself and its rest, wheel, keys, swipe, tap, hold, and going round. */
import { describe, expect, it } from 'vitest';
import { restingInput } from './host';
import { Visitor, type InputOptions } from './input';

function make(over: Partial<InputOptions> = {}) {
  const on = new Map<string, (e: unknown) => void>();
  const view = { innerWidth: 1000, innerHeight: 800, addEventListener: (t: string, f: (e: unknown) => void) => on.set(t, f), removeEventListener: () => undefined } as unknown as Window;
  const v = new Visitor({ sections: 4, autoFall: 0.1, restAt: 0.5, rest: 0.75, loop: true, still: false, ...over }, view);
  const out = restingInput();
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) v.step(1 / 60, out);
    return out;
  };
  const fire = (type: string, e: Record<string, unknown> = {}) => on.get(type)!({ preventDefault: () => undefined, target: null, button: 0, timeStamp: 0, deltaMode: 0, ...e });
  return { v, out, run, fire };
}

describe('the live visitor', () => {
  it('falls by itself and hangs where the picture is sharp', () => {
    const a = make();
    a.run(4);
    a.v.goTo(1.15);
    a.run(4.1);
    const fast = a.run(1).speed;
    a.v.goTo(1.5);
    a.run(4.1);
    const slow = a.run(0.5).speed;
    expect(fast).toBeGreaterThan(0.07);
    expect(slow).toBeLessThan(0.04);
    expect(a.out.rest).toBeGreaterThan(3);
  });

  it('goes round: after the last section comes the first, and position keeps counting', () => {
    const a = make({ autoFall: 0.5, rest: 0 });
    const end = a.run(20).position;
    expect(end).toBeGreaterThan(8);
    expect(a.out.scroll).toBeCloseTo((end % 4) / 4, 6);
    const b = make({ autoFall: 0.5, rest: 0, loop: false });
    expect(b.run(20).position).toBeCloseTo(3.999, 3);
  });

  it('a wheel notch moves a tenth of a section with a tail', () => {
    const a = make({ autoFall: 0 });
    a.fire('wheel', { deltaY: 100 });
    expect(a.run(3).position).toBeCloseTo(0.094, 2);
  });

  it('keys step from rest point to rest point', () => {
    const a = make({ autoFall: 0 });
    a.fire('keydown', { key: 'ArrowDown' });
    expect(a.run(4).position).toBeCloseTo(1.5, 1);
    a.fire('keydown', { key: 'ArrowUp' });
    expect(a.run(4).position).toBeCloseTo(0.5, 1);
  });

  it('a swipe up falls deeper, a tap goes to the sharp picture, holding pulls under', () => {
    const a = make({ autoFall: 0 });
    a.fire('pointerdown', { clientX: 500, clientY: 700 });
    for (let y = 660; y >= 140; y -= 40) a.fire('pointermove', { clientX: 500, clientY: y });
    a.fire('pointerup', { timeStamp: 200 });
    const swiped = a.run(3).position;
    expect(swiped).toBeGreaterThan(0.5);
    expect(swiped).toBeLessThan(1);
    const b = make({ autoFall: 0 });
    b.fire('pointerdown', { clientX: 500, clientY: 400 });
    b.fire('pointerup', { timeStamp: 100 });
    expect(b.run(3).position).toBeCloseTo(0.5, 1);
    const c = make({ autoFall: 0 });
    c.fire('pointerdown', { clientX: 500, clientY: 400 });
    expect(c.run(3).position).toBeGreaterThan(0.4);
    expect(c.out.press).toBeGreaterThan(0.9);
  });

  it('holds perfectly still for pictures', () => {
    const a = make();
    a.fire('pointermove', { clientX: 900, clientY: 100 });
    a.v.hold(2.22);
    const o = a.run(2);
    expect([o.position, o.pointerX, o.pointerY, o.speed, o.rest]).toEqual([2.22, 0, 0, 0, 0]);
  });

  it('stands while a page is open, saves nothing up and lets go without a jump', () => {
    const a = make();
    a.fire('pointermove', { clientX: 900, clientY: 100 });
    a.run(1);
    a.v.pause(true);
    const at = { ...a.run(0.1) };
    a.fire('wheel', { deltaY: 200 });
    a.fire('keydown', { key: 'ArrowDown' });
    a.fire('keydown', { key: 'End' });
    a.fire('pointerdown', { clientX: 100, clientY: 700 });
    a.fire('pointermove', { clientX: 100, clientY: 100 });
    const o = a.run(5);
    expect([o.position, o.pointerX, o.pointerY, o.speed, o.press]).toEqual([at.position, at.pointerX, at.pointerY, 0, 0]);
    a.v.pause(false);
    const next = a.run(1 / 60);
    expect(next.position - at.position).toBeLessThan(0.005);
    expect(next.pointerX).toBeCloseTo(at.pointerX, 6);
    expect(a.run(2).position).toBeGreaterThan(at.position + 0.05);
  });
});
