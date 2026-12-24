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

describe('step by step', () => {
  const at = (over: Partial<InputOptions> = {}) => make({ step: true, restAt: 0.3, autoFall: 0.1, ...over });
  const swipe = (a: ReturnType<typeof make>, from: [number, number], to: [number, number], ms = 200) => {
    a.fire('pointerdown', { clientX: from[0], clientY: from[1] });
    for (let k = 1; k <= 5; k++) a.fire('pointermove', { clientX: from[0] + ((to[0] - from[0]) * k) / 5, clientY: from[1] + ((to[1] - from[1]) * k) / 5 });
    a.fire('pointerup', { timeStamp: ms });
  };

  it('starts at the rest point and does not move by itself', () => {
    expect(at().run(20).position).toBe(0.3);
  });

  it('one wheel notch goes one section and is there within a second; the rest of the flick is ignored', () => {
    const a = at();
    a.fire('wheel', { deltaY: 100, timeStamp: 1000 });
    for (let k = 1; k <= 30; k++) a.fire('wheel', { deltaY: 100 - k * 3, timeStamp: 1000 + k * 40 });
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
    a.fire('wheel', { deltaY: -100, timeStamp: 4000 });
    expect(a.run(1).position).toBeCloseTo(0.3, 6);
    a.fire('wheel', { deltaX: 100, deltaY: 2, timeStamp: 5000 });
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
  });

  it('a swipe either way goes exactly one section, a tap none', () => {
    for (const [from, to, want] of [[[800, 400], [500, 400], 1.3], [[500, 700], [500, 100], 1.3], [[200, 400], [900, 400], -0.7], [[500, 300], [500, 360], -0.7], [[500, 400], [500, 400], 0.3]] as const) {
      const a = at();
      swipe(a, [...from], [...to]);
      expect(a.run(1.5).position, `${from} ${to}`).toBeCloseTo(want, 6);
    }
  });

  it('a slow drag follows the finger and lets go to the nearest', () => {
    const a = at();
    a.fire('pointerdown', { clientX: 500, clientY: 600 });
    a.fire('pointermove', { clientX: 500, clientY: 400 });
    expect(a.run(0.1).position).toBeCloseTo(0.3 + (200 / 800) * 1.25, 6);
    a.fire('pointerup', { timeStamp: 2000 });
    expect(a.run(1.5).position).toBeCloseTo(0.3, 6);
    swipe(a, [500, 700], [500, 250], 2000);
    expect(a.run(1.5).position).toBeCloseTo(1.3, 6);
  });

  it('keys and buttons step, also while gliding; a held key does not pile up; ends stop without Loop', () => {
    const a = at({ loop: false });
    a.fire('keydown', { key: 'ArrowLeft' });
    expect(a.run(1).position).toBeCloseTo(0.3, 6);
    a.fire('keydown', { key: 'ArrowRight' });
    a.run(0.2);
    a.fire('keydown', { key: 'ArrowRight', repeat: true });
    a.v.turn(1);
    expect(a.run(1).position).toBeCloseTo(2.3, 6);
    a.fire('keydown', { key: 'End' });
    a.v.turn(1);
    expect(a.run(1).position).toBeCloseTo(3.3, 6);
    const b = at();
    b.fire('keydown', { key: 'End' });
    expect(b.run(1).position).toBeCloseTo(-0.7, 6);
  });

  it('a page opened mid step finishes it behind the page', () => {
    const a = at();
    a.v.turn(1);
    a.run(0.3);
    a.v.pause(true);
    a.v.turn(1);
    a.fire('wheel', { deltaY: 100, timeStamp: 9000 });
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
    a.v.pause(false);
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
  });
});

describe('a project beside the picture', () => {
  it('opens with a spring, moves to its section the short way and holds there', () => {
    const a = make({ sections: 8, autoFall: 0.1, restAt: 0.3 });
    a.run(1);
    a.v.project(6);
    const early = a.run(0.1);
    expect(early.open).toBeGreaterThan(0.05);
    expect(early.open).toBeLessThan(0.6);
    const out = a.run(4);
    expect(out.open).toBeCloseTo(1, 2);
    expect(out.openItem).toBe(6);
    // section 6 from section 0 is two back, not six on
    expect(out.position).toBeCloseTo(-2 + 0.3, 2);
    // wheel, keys and swipes do not move it; the pointer still tilts
    a.fire('wheel', { deltaY: 200 });
    a.fire('keydown', { key: 'ArrowDown' });
    a.fire('pointermove', { clientX: 900, clientY: 100 });
    expect(a.run(2).position).toBeCloseTo(-1.7, 2);
    expect(a.out.pointerX).toBeGreaterThan(0.5);
    a.v.project(null);
    a.run(3);
    expect(a.out.open).toBe(0);
    expect(a.out.openItem).toBe(6);
    expect(a.out.position).toBeGreaterThan(-1.7);
  });

  it('shows its pictures in turn, and keeps a chosen one for a while', () => {
    const a = make();
    a.v.project(0);
    expect(a.run(1).picture).toBe(0);
    expect(a.run(0.2).picture).toBe(1);
    expect(a.run(0.75).picture).toBe(2);
    a.v.picture(7);
    expect(a.run(3.1).picture).toBe(7);
    expect(a.run(0.2).picture).toBe(8);
    a.v.project(1);
    expect(a.run(0.1).picture).toBe(0);
  });

  it('snaps with less motion', () => {
    const a = make({ still: true, restAt: 0.3 });
    a.v.project(2);
    const out = a.run(1 / 60);
    expect([out.open, out.position]).toEqual([1, -2 + 0.3]);
  });
});

describe('Tap goes there', () => {
  it('a tap on another section goes there, a tap on the current one opens it', () => {
    const a = make({ autoFall: 0, step: true, visit: true });
    let picked = -1;
    a.v.hit = () => 2;
    a.v.onPick = (i) => (picked = i);
    const tap = () => {
      a.fire('pointerdown', { clientX: 500, clientY: 500 });
      a.fire('pointerup', { clientX: 500, clientY: 500, timeStamp: 80 });
      a.fire('click');
    };
    tap();
    expect(picked).toBe(-1);
    expect((a.run(2).position + 8) % 4).toBeCloseTo(2.5, 2);
    tap();
    expect(picked).toBe(2);
  });
});

describe('falling with momentum', () => {
  it('Hold to go on: a held hand drives, a stroke up or down does not, and it coasts on release', () => {
    const a = make({ autoFall: 0, momentum: true, hold: 0.2 });
    a.fire('pointerdown', { clientX: 500, clientY: 500 });
    const held = a.run(2).position;
    expect(held).toBeGreaterThan(0.2);
    a.fire('pointerup', { clientX: 500, clientY: 500, timeStamp: 2000 });
    expect(a.run(1).position).toBeGreaterThan(held);
    const b = make({ autoFall: 0, momentum: true, hold: 0.2 });
    b.fire('pointerdown', { clientX: 500, clientY: 500 });
    b.fire('pointermove', { clientX: 500, clientY: 560 });
    const at = b.out.position;
    b.run(0.05);
    expect(b.run(2).position).toBeCloseTo(b.out.position, 6);
    expect(b.out.position).toBeLessThan(at + 0.01);
  });

  it('creeps evenly with no rest', () => {
    const a = make({ autoFall: 0.036, rest: 0 });
    a.run(20);
    const from = a.out.position;
    for (let i = 0; i < 5; i++) expect(a.run(5).speed).toBeCloseTo(0.036, 3);
    expect(a.out.position - from).toBeCloseTo(0.9, 1);
  });

  it('a wheel notch, a key and a tap throw you on and it coasts back to the creep', () => {
    const go = (type: string, e: Record<string, unknown>) => {
      const a = make({ autoFall: 0, momentum: true });
      a.fire(type, e);
      return a.run(5).position;
    };
    expect(go('wheel', { deltaY: 100 })).toBeCloseTo(0.34 / 2.1, 1);
    expect(go('keydown', { key: 'ArrowDown' })).toBeCloseTo(0.85 / 2.1, 1);
    expect(go('keydown', { key: 'ArrowUp' })).toBeCloseTo(-0.85 / 2.1, 1);
    const a = make({ autoFall: 0, momentum: true });
    a.fire('pointerdown', { clientX: 500, clientY: 400, pointerId: 1 });
    a.fire('pointerup', { pointerId: 1, timeStamp: 100 });
    expect(a.run(5).position).toBeCloseTo(0.55 / 2.1, 1);
  });

  it('follows a swipe, keeps its speed, and pinches', () => {
    const a = make({ autoFall: 0, momentum: true });
    a.fire('pointerdown', { clientX: 500, clientY: 600, pointerId: 1 });
    for (let i = 1; i <= 6; i++) a.fire('pointermove', { clientX: 500, clientY: 600 - i * 40, pointerId: 1, timeStamp: i * 16 });
    expect(a.run(1 / 60).position).toBeCloseTo(240 / (800 * 0.62), 2);
    a.fire('pointerup', { pointerId: 1, timeStamp: 100 });
    expect(a.run(3).position).toBeGreaterThan(1);
    const b = make({ autoFall: 0, momentum: true });
    b.fire('pointerdown', { clientX: 400, clientY: 400, pointerId: 1 });
    b.fire('pointerdown', { clientX: 500, clientY: 400, pointerId: 2 });
    b.fire('pointermove', { clientX: 600, clientY: 400, pointerId: 2 });
    expect(b.run(1 / 60).position).toBeGreaterThan(0.5);
  });
});

describe('things in the picture', () => {
  const things = () => {
    const a = make({ autoFall: 0 });
    const picked: number[] = [];
    a.v.hit = (x) => (x < 500 ? 2 : -1);
    a.v.onPick = (i) => picked.push(i);
    return { ...a, picked };
  };

  it('a tap on one opens it and does not move the page', () => {
    const a = things();
    a.fire('pointerdown', { clientX: 100, clientY: 100 });
    a.fire('pointerup', { clientX: 100, clientY: 100, timeStamp: 100 });
    a.fire('click');
    expect(a.picked).toEqual([2]);
    expect(a.run(2).position).toBeCloseTo(0, 3);
  });

  it('a drag over one opens nothing', () => {
    const a = things();
    a.fire('pointerdown', { clientX: 100, clientY: 700 });
    a.fire('pointermove', { clientX: 100, clientY: 300 });
    a.fire('pointerup', { clientX: 100, clientY: 300, timeStamp: 100 });
    a.fire('click');
    expect(a.picked).toEqual([]);
  });

  it('a mouse hovers it, a finger does not', () => {
    const a = things();
    expect(a.run(0.1).hover).toBe(-1);
    a.fire('pointermove', { clientX: 100, clientY: 100, pointerType: 'mouse' });
    expect(a.run(0.1).hover).toBe(2);
    a.fire('pointermove', { clientX: 900, clientY: 100, pointerType: 'mouse' });
    expect(a.run(0.1).hover).toBe(-1);
    a.fire('pointermove', { clientX: 100, clientY: 100, pointerType: 'touch' });
    expect(a.run(0.1).hover).toBe(-1);
  });
});

describe('snap to section', () => {
  const snapping = () => make({ autoFall: 0, momentum: true, snap: true, restAt: 0 });

  it('a few wheel notches carry over several sections and come to rest on a whole one', () => {
    const a = snapping();
    for (let i = 0; i < 6; i++) a.fire('wheel', { deltaY: 100 });
    const end = a.run(4);
    expect(end.position).toBeGreaterThanOrEqual(3);
    expect(end.position).toBeCloseTo(Math.round(end.position), 6);
    expect(end.speed).toBe(0);
  });

  it('a key goes one on, a small drag falls back', () => {
    const a = snapping();
    a.fire('keydown', { key: 'ArrowDown' });
    expect(a.run(3).position).toBeCloseTo(1, 4);
    a.fire('pointerdown', { clientX: 500, clientY: 400 });
    a.fire('pointermove', { clientX: 500, clientY: 370 });
    a.fire('pointerup', { clientX: 500, clientY: 370, timeStamp: 600 });
    expect(a.run(3).position).toBeCloseTo(1, 4);
  });
});

it('a page that stays put does not move when a project opens', () => {
  const a = make({ autoFall: 0, stay: true });
  a.v.project(2);
  const out = a.run(2);
  expect(out.position).toBeCloseTo(0, 3);
  expect(out.open).toBeGreaterThan(0.9);
  expect(out.openItem).toBe(2);
});

describe('a phone', () => {
  const finger = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: 'touch', pointerId: 1 });

  it('stays centred while a thumb scrolls at either edge, and after it lifts', () => {
    for (const x of [900, 180]) {
      const a = make({ autoFall: 0, momentum: true });
      a.fire('pointerdown', finger(x, 600));
      let tilt = 0;
      for (let i = 1; i <= 8; i++) {
        a.fire('pointermove', finger(x + i, 600 - i * 50));
        tilt = Math.max(tilt, Math.abs(a.run(1 / 60).pointerX), Math.abs(a.out.pointerY));
      }
      a.fire('pointerup', { ...finger(x, 200), timeStamp: 150 });
      expect(tilt).toBe(0);
      a.run(3);
      expect(a.out.position).toBeGreaterThan(0.3);
      expect([a.out.pointerX, a.out.pointerY]).toEqual([0, 0]);
      // the trail stays where the finger was
      expect(a.out.fingerX).toBeCloseTo(((x + 8) / 1000) * 2 - 1, 1);
    }
  });

  it('a finger that rests or strokes sideways points, and lets go back to the middle', () => {
    const a = make({ autoFall: 0 });
    a.fire('pointerdown', finger(900, 400));
    expect(a.run(1).pointerX).toBeGreaterThan(0.5);
    a.fire('pointerup', { ...finger(900, 400), timeStamp: 1000 });
    expect(Math.abs(a.run(5).pointerX)).toBeLessThan(0.01);
  });

  it('tilting looks around, and however the phone is held it settles in the middle', () => {
    const a = make({ autoFall: 0 });
    const tilt = (gamma: number, beta: number, at: number) => a.fire('deviceorientation', { gamma, beta, timeStamp: at });
    tilt(0, 80, 0);
    expect(a.run(2).pointerY).toBe(0);
    tilt(15, 80, 16);
    expect(a.run(1).pointerX).toBeGreaterThan(0.3);
    for (let t = 1; t < 600; t++) {
      tilt(15, 80, 16 + t * 16);
      a.run(1 / 60);
    }
    expect(Math.abs(a.out.pointerX)).toBeLessThan(0.02);
  });
});
