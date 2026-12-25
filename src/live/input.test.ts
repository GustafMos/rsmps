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

  it('Tap opens: a tap on the sharp picture opens it on the click, elsewhere it goes on to the next sharp one', () => {
    const a = make({ autoFall: 0, tapOpens: true });
    let opened = 0;
    a.v.onOpen = () => opened++;
    const tap = () => {
      a.fire('pointerdown', { clientX: 500, clientY: 400, pointerId: 1, pointerType: 'touch' });
      a.fire('pointerup', { clientX: 500, clientY: 400, pointerId: 1, pointerType: 'touch', timeStamp: 80 });
    };
    a.v.goTo(1.6);
    tap();
    expect(opened).toBe(0);
    a.fire('click');
    expect(opened).toBe(1);
    a.v.goTo(1.85);
    tap();
    a.fire('click');
    expect(opened).toBe(1);
    expect(a.run(4).position).toBeCloseTo(2.5, 1);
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

  it('an odd number of sections: a project opens on its own section, not half way to the next', () => {
    const a = make({ autoFall: 0, step: true, restAt: 0.32, sections: 23 });
    a.v.project(3);
    expect(a.run(4).position).toBeCloseTo(3.32, 2);
    a.v.project(null);
    expect(a.run(4).position).toBeCloseTo(3.32, 2);
  });

  it('step by step, closing goes back to the section that was open, wherever it was parked', () => {
    for (const parkAt of [0.8, 0.82, 0.84]) {
      const a = make({ autoFall: 0, step: true, parkAt, restAt: 0.32 });
      a.v.project(2);
      a.run(4);
      a.v.project(null);
      // (position counts on round the loop: -1.68 is the same place as 2.32)
      expect((a.run(4).position + 4) % 4).toBeCloseTo(2.32, 2);
    }
  });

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

const at = (x: number, y: number, ms = 0, more: Record<string, unknown> = {}) => ({ clientX: x, clientY: y, timeStamp: ms, pointerId: 1, ...more });
type Rig = ReturnType<typeof make>;
const press = (a: Rig, x: number, y: number, more = {}) => a.fire('pointerdown', at(x, y, 0, more));
const move = (a: Rig, x: number, y: number, ms = 16, more = {}) => a.fire('pointermove', at(x, y, ms, more));
const lift = (a: Rig, x: number, y: number, ms = 100, more = {}) => a.fire('pointerup', at(x, y, ms, more));
const tapAt = (a: Rig, x: number, y: number) => {
  press(a, x, y);
  lift(a, x, y, 80);
};

/** 17 metres a second is the cruise, so a metre is 1/100 of a section here. */
const drive = (over: Partial<InputOptions> = {}) => make({ moves: 'drive', autoFall: 0.17, sections: 100, ...over });
/** Metres a second, now. */
const speed = (a: Rig) => {
  const from = a.out.position;
  return (a.run(0.5).position - from) / 0.5 / 0.01;
};

describe('drive', () => {
  it('goes by itself: slower until it is touched or nine seconds have passed', () => {
    const a = drive();
    a.run(5);
    expect(speed(a)).toBeCloseTo(11, 0);
    a.run(12);
    expect(speed(a)).toBeCloseTo(17, 0);
  });

  it('a press held in any direction is gas, and it never stops or goes back', () => {
    for (const [dx, dy] of [[0, 0], [0, 300], [0, -300], [-300, 0]]) {
      const a = drive();
      a.run(10);
      press(a, 500, 400);
      move(a, 500 + dx, 400 + dy);
      let last = a.out.position;
      for (let i = 0; i < 40; i++) {
        const now = a.run(0.1).position;
        expect(now).toBeGreaterThan(last);
        last = now;
      }
      expect(a.out.gas).toBe(1);
      expect(speed(a)).toBeGreaterThan(50);
      lift(a, 500 + dx, 400 + dy, 4000);
      expect(a.run(0.1).gas).toBe(0);
    }
  });

  it('a tap on nothing is a boost that runs out, and is counted', () => {
    const a = drive();
    a.run(10);
    tapAt(a, 750, 200);
    a.run(0.3);
    expect(speed(a)).toBeGreaterThan(20);
    expect([a.out.taps, a.out.tapX, a.out.tapY, a.out.tapItem]).toEqual([1, 0.5, 0.5, -1]);
    a.run(5);
    expect(speed(a)).toBeCloseTo(17, 0);
  });

  it('a drag sideways steers: the lane stays on lifting and drifts home slowly', () => {
    const a = drive();
    a.run(1);
    press(a, 500, 400);
    move(a, 600, 400);
    const held = a.run(1).lane;
    expect(held).toBeCloseTo(((100 / 900) * 24) / 11, 3);
    lift(a, 600, 400, 1000);
    expect(a.run(0.1).lane).toBeGreaterThan(held * 0.9);
    expect(a.run(12).lane).toBeLessThan(held * 0.05);
  });

  it('the wheel boosts either way and steers sideways', () => {
    for (const deltaY of [200, -200]) {
      const a = drive();
      a.run(20);
      a.fire('wheel', { deltaY: deltaY * 3, deltaX: 60 });
      expect(a.run(0.02).lane).toBeCloseTo(1 / 11, 2);
      a.run(0.3);
      expect(speed(a)).toBeGreaterThan(19);
    }
  });

  it('Up and W are gas, Down and S brake, Left and Right change lane', () => {
    for (const [up, down, right] of [['ArrowUp', 'ArrowDown', 'ArrowRight'], ['w', 's', 'd']]) {
      const a = drive();
      a.run(10);
      a.fire('keydown', { key: up });
      a.run(4);
      expect(speed(a)).toBeGreaterThan(50);
      a.fire('keyup', { key: up });
      a.fire('keydown', { key: down });
      expect(a.run(3).brake).toBe(1);
      expect(speed(a)).toBeCloseTo(2, 0);
      a.fire('keyup', { key: down });
      a.fire('keydown', { key: right });
      expect(a.run(0.5).lane).toBeCloseTo((0.5 * 11) / 11, 2);
    }
  });

  it('a second finger is not there, tilt is off, and there is no long press menu', () => {
    const a = drive();
    press(a, 500, 400, { pointerType: 'touch' });
    move(a, 600, 400, 16, { pointerType: 'touch' });
    press(a, 100, 100, { pointerType: 'touch', pointerId: 2 });
    move(a, 900, 700, 32, { pointerType: 'touch', pointerId: 2 });
    lift(a, 900, 700, 50, { pointerType: 'touch', pointerId: 2 });
    expect(a.run(0.5).lane).toBeCloseTo(((100 / 900) * 24) / 11, 3);
    expect(a.out.gas).toBe(1);
    a.fire('deviceorientation', { gamma: 0, beta: 80 });
    lift(a, 600, 400, 600, { pointerType: 'touch' });
    a.fire('deviceorientation', { gamma: 30, beta: 80, timeStamp: 16 });
    expect(Math.abs(a.run(1).pointerX)).toBeLessThan(0.01);
    let prevented = false;
    a.fire('contextmenu', { preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
  });

  it('a longer section takes longer', () => {
    const a = drive({ lengths: [{ len: 2, tail: 0 }], sections: 1 });
    a.run(12);
    expect(speed(a)).toBeCloseTo(8.5, 0);
  });

  it('parks on a project, stays there when it closes and drives on', () => {
    const a = drive({ parkAt: 0.25, restAt: 0.5 });
    a.run(1);
    a.v.project(1);
    a.run(4);
    expect(a.out.position).toBeCloseTo(1.25, 3);
    expect(a.out.gas).toBe(0);
    let closes = 0;
    a.v.onClose = () => closes++;
    press(a, 500, 400);
    move(a, 500, 430);
    lift(a, 500, 430, 500);
    a.fire('wheel', { deltaY: 20 });
    expect(closes).toBe(0);
    press(a, 500, 400);
    move(a, 500, 460);
    lift(a, 500, 460, 500);
    a.fire('wheel', { deltaY: 100 });
    expect(closes).toBe(1);
    a.v.project(null);
    expect(a.out.position).toBeCloseTo(1.25, 3);
    a.run(0.1);
    expect(speed(a)).toBeGreaterThan(8);
    expect(speed(a)).toBeLessThan(13);
  });

  it('a page opened over it lets go of the gas', () => {
    const a = drive();
    a.fire('keydown', { key: 'ArrowUp' });
    expect(a.run(1).gas).toBe(1);
    a.v.pause(true);
    expect(a.run(0.1).gas).toBe(0);
  });

  it('nothing moves while no time passes', () => {
    const a = drive();
    const from = a.run(1 / 60).position;
    for (let i = 0; i < 100; i++) a.v.step(0, a.out);
    expect([a.out.position, a.out.clock]).toEqual([from, 1 / 60]);
  });
});

describe('shared by every way of moving', () => {
  const snapping = (over: Partial<InputOptions> = {}) => make({ autoFall: 0, momentum: true, snap: true, restAt: 0, sections: 8, ...over });

  it('counts the speed of a dragged page', () => {
    const a = make({ autoFall: 0, momentum: true });
    press(a, 500, 700);
    for (let i = 1; i <= 20; i++) {
      move(a, 500, 700 - i * 20, i * 16);
      a.run(1 / 60);
    }
    expect(a.out.speed).toBeGreaterThan(1);
  });

  it('goes the short way round to a section after many times round', () => {
    const a = snapping();
    a.v.goTo(17);
    a.v.project(0);
    expect(a.run(4).position).toBeCloseTo(16, 2);
  });

  it('turns by itself after some seconds at rest', () => {
    const a = snapping({ advance: 2 });
    a.fire('keydown', { key: 'ArrowDown' });
    expect(a.run(1.8).position).toBeCloseTo(1, 1);
    expect(a.run(3).position).toBeCloseTo(2, 2);
  });

  it('a coast goes on until the finger has moved', () => {
    const a = make({ autoFall: 0, momentum: true });
    a.fire('wheel', { deltaY: 160 });
    a.run(0.1);
    press(a, 500, 400);
    move(a, 500, 395);
    const from = a.out.position;
    expect(a.run(0.1).position).toBeGreaterThan(from + 0.02);
    move(a, 500, 380);
    const held = a.run(1 / 60).position;
    expect(a.run(1).position).toBeCloseTo(held, 6);
  });

  it('takes its throw numbers, drag span and drag direction', () => {
    const far = (over: Partial<InputOptions>) => {
      const a = snapping(over);
      a.fire('wheel', { deltaY: 100 });
      return a.run(6).position;
    };
    expect(far({ wheelPush: 0.1 })).toBeGreaterThan(far({}));
    expect(far({ wheelPush: 0.1, throwDrag: 8 })).toBeLessThan(far({ wheelPush: 0.1 }));
    const early = (over: Partial<InputOptions>) => {
      const a = snapping(over);
      a.v.project(5);
      a.v.project(null);
      a.v.goTo(0);
      for (let i = 0; i < 6; i++) a.fire('wheel', { deltaY: 160 });
      return a.run(0.2).position;
    };
    expect(early({ throwMost: 2 })).toBeLessThan(early({}));
    const land = (throwStiff: number) => {
      const a = snapping({ throwStiff });
      a.fire('keydown', { key: 'ArrowDown' });
      return a.run(0.2).position;
    };
    expect(land(12)).toBeGreaterThan(land(3));
    const dragged = (over: Partial<InputOptions>, dx: number, dy: number) => {
      const a = snapping(over);
      press(a, 500, 500);
      move(a, 500 - dx, 500 - dy);
      return a.run(1 / 60).position;
    };
    expect(dragged({ dragSpan: 0.5 }, 0, 100)).toBeCloseTo(0.25, 6);
    expect(dragged({ dragAxis: 'up' }, 200, 0)).toBe(0);
    expect(dragged({ dragAxis: 'locked' }, 224, 40)).toBeCloseTo(1, 6);
  });

  const things = (over: Partial<InputOptions> = {}, item = 2) => {
    const a = make({ autoFall: 0, restAt: 0.3, ...over });
    const picked: number[] = [];
    a.v.hit = () => item;
    a.v.onPick = (i) => picked.push(i);
    return { ...a, picked };
  };

  it('a tap on a thing needs no hurry, and says which', () => {
    const a = things();
    press(a, 500, 400);
    lift(a, 500, 400, 2000);
    a.fire('click');
    expect(a.picked).toEqual([2]);
    expect(a.run(0.1).tapItem).toBe(2);
    expect(a.out.taps).toBe(0);
  });

  it('Tap turns to it: a thing of another section is turned to, not opened', () => {
    const a = things({ tapFront: true, step: true });
    tapAt(a, 500, 400);
    a.fire('click');
    expect(a.picked).toEqual([]);
    expect((a.run(2).position + 4) % 4).toBeCloseTo(2.3, 2);
  });

  it('a thing numbered past the sections is not turned to or opened, and the tap counts', () => {
    const a = things({ tapFront: true, step: true }, 1000003);
    tapAt(a, 500, 400);
    a.fire('click');
    expect(a.picked).toEqual([]);
    const out = a.run(2);
    expect(out.position % 1).toBeCloseTo(0.3, 2);
    expect([Math.floor(out.position), out.taps, out.tapItem]).toEqual([0, 1, 1000003]);
  });

  it('a resting finger hovers until it has moved', () => {
    const a = things();
    press(a, 500, 400, { pointerType: 'touch' });
    move(a, 505, 400, 16, { pointerType: 'touch' });
    expect(a.run(0.1).hover).toBe(2);
    move(a, 520, 400, 32, { pointerType: 'touch' });
    expect(a.run(0.1).hover).toBe(-1);
  });

  it('two fingers zoom, move along or do nothing', () => {
    const pinch = (over: Partial<InputOptions>) => {
      const a = make({ autoFall: 0, momentum: true, ...over });
      press(a, 400, 400);
      press(a, 500, 400, { pointerId: 2 });
      move(a, 700, 400, 16, { pointerId: 2 });
      return a.run(2);
    };
    const zoom = pinch({ pinch: 'zoom' });
    expect([zoom.zoom > 0.5, zoom.position]).toEqual([true, 0]);
    const along = pinch({});
    expect([along.zoom, along.position > 0.5]).toEqual([0, true]);
    const off = pinch({ pinch: 'off' });
    expect([off.zoom, off.position]).toEqual([0, 0]);
  });

  it('Ctrl with the wheel and the + and - keys zoom', () => {
    const a = make({ autoFall: 0, pinch: 'zoom' });
    a.fire('keydown', { key: '+' });
    expect(a.run(3).zoom).toBeCloseTo(0.25, 2);
    a.fire('wheel', { deltaY: -20, ctrlKey: true });
    expect(a.run(3).zoom).toBeCloseTo(0.49, 2);
    a.fire('keydown', { key: '-' });
    a.fire('keydown', { key: '-' });
    a.fire('keydown', { key: '-' });
    expect(a.run(3).zoom).toBe(0);
    expect(a.out.position).toBe(0);
  });

  it('a finger looks round: the pointer follows it while it swipes and stays', () => {
    const a = make({ autoFall: 0, momentum: true, lookSwipe: true });
    const t = { pointerType: 'touch' };
    press(a, 500, 600, t);
    move(a, 900, 200, 16, t);
    lift(a, 900, 200, 100, t);
    const o = a.run(5);
    expect(o.pointerX).toBeCloseTo(0.8, 2);
    expect(o.pointerY).toBeCloseTo(0.5, 2);
  });

  it('tilt can be off, and the clock never wraps', () => {
    const a = make({ autoFall: 0, tilt: false });
    a.fire('deviceorientation', { gamma: 0, beta: 80 });
    a.fire('deviceorientation', { gamma: 30, beta: 80, timeStamp: 16 });
    const o = a.run(20);
    expect(o.pointerX).toBe(0);
    expect(o.clock).toBeCloseTo(20, 4);
  });

  it('the hand grabs where a drag does something', () => {
    const a = make();
    const mouse = { pointerType: 'mouse' };
    expect(a.v.cursor()).toBe('');
    move(a, 500, 400, 0, mouse);
    expect(a.v.cursor()).toBe('grab');
    press(a, 500, 400, mouse);
    expect(a.v.cursor()).toBe('grabbing');
    lift(a, 500, 400, 50, mouse);
    const b = make({ step: true, flick: true });
    move(b, 500, 400, 0, mouse);
    expect(b.v.cursor()).toBe('');
    const c = drive();
    move(c, 500, 400, 0, mouse);
    expect(c.v.cursor()).toBe('grab');
  });
});

describe('turn the view, up goes forward and things that answer for themselves', () => {
  const touch = (a: ReturnType<typeof make>, type: string, x: number, y: number, at = 0) => a.fire(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', timeStamp: at });
  const over = { autoFall: 0, momentum: true, headTurn: true, upForward: true } as const;

  it('a drag to the right turns from where the view stands, and a lifted finger lets it come back', () => {
    const a = make(over);
    touch(a, 'pointerdown', 500, 400);
    touch(a, 'pointermove', 700, 400, 100);
    expect(a.run(2).pointerX).toBeCloseTo((-0.2 * 2.4) / 0.9, 2);
    touch(a, 'pointerup', 700, 400, 500);
    expect(a.run(3).pointerX).toBeCloseTo(0, 2);
  });

  it('a mouse keeps the turn it was dragged to', () => {
    const a = make(over);
    const mouse = (type: string, x: number) => a.fire(type, { clientX: x, clientY: 400, pointerId: 1, pointerType: 'mouse' });
    mouse('pointermove', 500);
    mouse('pointerdown', 500);
    mouse('pointermove', 300);
    mouse('pointerup', 300);
    expect(a.run(2).pointerX).toBeCloseTo((0.2 * 1.6) / 0.9, 2);
  });

  it('Up goes on and Down goes back', () => {
    const a = make(over);
    a.fire('keydown', { key: 'ArrowUp' });
    const on = a.run(3).position;
    expect(on).toBeGreaterThan(0.2);
    a.fire('keydown', { key: 'ArrowDown' });
    expect(a.run(3).position).toBeLessThan(on);
  });

  it('a tap on a thing that leads on flies there and stops', () => {
    const a = make(over);
    a.v.hit = () => 2_000_000;
    a.v.act = () => ({ go: 1.04 });
    const from = a.run(0.1).position;
    touch(a, 'pointerdown', 500, 400);
    touch(a, 'pointerup', 500, 400, 80);
    expect(a.run(3).position).toBeCloseTo(from + 1.04, 1);
    expect(a.out.taps).toBe(0);
  });

  it('a tap on a thing that stays counts and does not move the page', () => {
    const a = make(over);
    a.v.hit = () => 1_000_003;
    a.v.act = () => ({ stay: true });
    const from = a.run(0.1).position;
    touch(a, 'pointerdown', 500, 400);
    touch(a, 'pointerup', 500, 400, 80);
    a.run(2);
    expect(a.out.position).toBeCloseTo(from, 6);
    expect([a.out.taps, a.out.tapItem]).toEqual([1, 1_000_003]);
  });
});

describe('two faces: the open project', () => {
  const dragged = (over: Partial<InputOptions>) => {
    const a = make({ autoFall: 0, momentum: true, snap: true, restAt: 0, sections: 8, dragSpan: 0.5, ...over });
    press(a, 500, 500);
    move(a, 500, 400);
    return a.run(1 / 60).position;
  };

  it('Drag measured in Window width goes by the width', () => {
    // 1000 wide, 800 high
    expect(dragged({})).toBeCloseTo(0.25, 6);
    expect(dragged({ dragBy: 'width' })).toBeCloseTo(0.2, 6);
  });

  it('a tap on the picture of the open project is offered to the page', () => {
    const a = make({ autoFall: 0 });
    const offered: number[] = [];
    a.v.hit = () => 1;
    a.v.onPlay = (i) => (offered.push(i), true);
    a.v.project(1);
    a.run(3);
    tapAt(a, 500, 400);
    expect(offered).toEqual([1]);
  });

  it('a page that is no project can name the thing it shows', () => {
    const a = make({ autoFall: 0 });
    a.v.cover(true, 0);
    expect(a.run(3).openItem).toBe(0);
    expect(a.out.open).toBeGreaterThan(0.9);
  });
});

describe('step by step with Sideways counts and Hold to grab', () => {
  // 1000 wide, 800 high
  const at = (over: Partial<InputOptions> = {}) => make({ step: true, sideways: true, restAt: 0.3, autoFall: 0.1, ...over });
  type A = ReturnType<typeof make>;
  const finger = (a: A, type: string, x: number, y: number, t = 0, kind = 'touch') => a.fire(`pointer${type}`, { clientX: x, clientY: y, pointerId: 1, pointerType: kind, timeStamp: t });
  /** A stroke of five moves over `ms`, starting at time `t0`. */
  const stroke = (a: A, from: [number, number], to: [number, number], ms = 200, t0 = 0) => {
    finger(a, 'down', ...from, t0);
    for (let k = 1; k <= 5; k++) finger(a, 'move', from[0] + ((to[0] - from[0]) * k) / 5, from[1] + ((to[1] - from[1]) * k) / 5, t0 + (ms * k) / 5);
    finger(a, 'up', ...to, t0 + ms);
  };

  it('the page follows the finger up and down without a jump, and settles back after a small slow drag', () => {
    const a = at();
    finger(a, 'down', 500, 600);
    finger(a, 'move', 500, 591, 100);
    expect(a.run(1 / 60).position).toBe(0.3);
    finger(a, 'move', 500, 589, 200);
    expect(a.run(1 / 60).position).toBeCloseTo(0.3 + (1 / 800) * 1.25, 6);
    finger(a, 'move', 500, 390, 900);
    expect(a.run(1 / 60).position).toBeCloseTo(0.3 + (200 / 800) * 1.25, 6);
    finger(a, 'up', 500, 390, 2000);
    expect(a.run(1).position).toBeCloseTo(0.3, 6);
    // past half way it goes on
    stroke(a, [500, 700], [500, 300], 2000);
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
  });

  it('a flick goes one section either way, one at most', () => {
    const a = at();
    stroke(a, [500, 500], [500, 420]);
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
    stroke(a, [500, 100], [500, 790]);
    expect(a.run(1).position).toBeCloseTo(0.3, 6);
  });

  it('the settle carries on at the speed of the finger and never passes the section', () => {
    const a = at();
    stroke(a, [500, 700], [500, 300], 100);
    const lifted = a.run(1 / 60).position;
    const next = a.run(1 / 60).position;
    expect(next - lifted).toBeGreaterThan(0.02);
    let most = 0;
    for (let i = 0; i < 60; i++) most = Math.max(most, a.run(1 / 60).position);
    expect(most).toBeLessThanOrEqual(1.3 + 1e-9);
    expect(a.out.position).toBeCloseTo(1.3, 3);
  });

  it('a second swipe while it still settles starts from where the page is and goes one more', () => {
    const a = at();
    stroke(a, [500, 500], [500, 350], 100);
    const mid = a.run(0.1).position;
    expect(mid).toBeLessThan(1.25);
    finger(a, 'down', 500, 500, 1000);
    finger(a, 'move', 500, 488, 1016);
    // 2 px past the slop: no jump back to a rest point
    expect(a.run(1 / 60).position).toBeCloseTo(mid + (2 / 800) * 1.25, 6);
    finger(a, 'move', 500, 400, 1060);
    finger(a, 'up', 500, 400, 1100);
    expect(a.run(1).position).toBeCloseTo(2.3, 6);
  });

  it('a sideways stroke counts, follows the finger in between and settles fast without overshoot', () => {
    const a = at();
    finger(a, 'down', 800, 400);
    finger(a, 'move', 540, 400, 1000);
    expect(a.run(1 / 60).side).toBeCloseTo(0.25, 6);
    finger(a, 'up', 540, 400, 2000);
    expect(a.run(0.6).side).toBe(0);
    stroke(a, [800, 400], [340, 400], 2000);
    let most = 0;
    for (let i = 0; i < 21; i++) most = Math.max(most, a.run(1 / 60).side);
    expect(a.out.side).toBeGreaterThan(0.97);
    expect(most).toBeLessThanOrEqual(1);
    // to the right counts down, below 0, with no end
    stroke(a, [200, 400], [260, 400]);
    a.run(1);
    stroke(a, [200, 400], [260, 400]);
    expect(a.run(1).side).toBe(-1);
    // one at most per stroke
    stroke(a, [990, 400], [0, 400]);
    stroke(a, [990, 400], [0, 400]);
    expect(a.run(1).side).toBe(1);
    expect(a.out.position).toBe(0.3);
  });

  it('the first 10 px decide the way of a stroke and it stays that', () => {
    const a = at();
    finger(a, 'down', 500, 400);
    finger(a, 'move', 488, 405);
    finger(a, 'move', 290, 100);
    const o = a.run(1 / 60);
    expect([o.position, o.side]).toEqual([0.3, 0.2]);
    finger(a, 'up', 290, 100, 2000);
    expect(a.run(1).position).toBe(0.3);
    finger(a, 'down', 500, 400);
    finger(a, 'move', 505, 388);
    finger(a, 'move', 100, 200);
    expect(a.run(1 / 60).position).toBeGreaterThan(0.3);
    expect(a.out.side).toBe(0);
  });

  it('a mouse drag sideways beside the letters counts, and with less motion it jumps', () => {
    const a = at({ still: true });
    finger(a, 'down', 700, 400, 0, 'mouse');
    finger(a, 'move', 600, 400, 50, 'mouse');
    finger(a, 'up', 600, 400, 100, 'mouse');
    expect(a.run(1 / 60).side).toBe(1);
  });

  it('the wheel: clearly sideways counts one with the lock, else the page turns', () => {
    const a = at();
    a.fire('wheel', { deltaX: 100, deltaY: 10, timeStamp: 1000 });
    for (let k = 1; k <= 10; k++) a.fire('wheel', { deltaX: 90 - k * 5, deltaY: 1, timeStamp: 1000 + k * 40 });
    let o = a.run(1);
    expect([o.side, o.position]).toEqual([1, 0.3]);
    a.fire('wheel', { deltaX: -100, deltaY: 0, timeStamp: 3000 });
    expect(a.run(1).side).toBe(0);
    // not clearly sideways: the page, by deltaY
    a.fire('wheel', { deltaX: 110, deltaY: 100, timeStamp: 5000 });
    o = a.run(1);
    expect([o.side, o.position]).toEqual([0, 1.3]);
    a.fire('wheel', { deltaX: 3, deltaY: -100, timeStamp: 7000 });
    expect(a.run(1).position).toBeCloseTo(0.3, 6);
  });

  it('Left and Right count, Up, Down and Space turn the page', () => {
    const a = at();
    a.fire('keydown', { key: 'ArrowRight' });
    a.fire('keydown', { key: 'ArrowRight', repeat: true });
    a.fire('keydown', { key: 'ArrowRight' });
    expect(a.run(1).side).toBe(2);
    a.fire('keydown', { key: 'ArrowLeft' });
    expect(a.run(1).side).toBe(1);
    expect(a.out.position).toBe(0.3);
    a.fire('keydown', { key: 'ArrowDown' });
    a.fire('keydown', { key: ' ' });
    expect(a.run(1).position).toBeCloseTo(2.3, 6);
    a.fire('keydown', { key: 'ArrowUp' });
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
  });

  it('nothing counts while a project is open', () => {
    const a = at();
    a.v.project(1);
    a.run(3);
    stroke(a, [800, 400], [200, 400]);
    a.fire('keydown', { key: 'ArrowRight' });
    a.fire('wheel', { deltaX: 100, deltaY: 0, timeStamp: 9000 });
    expect(a.run(1).side).toBe(0);
  });

  const onThing = (over: Partial<InputOptions> = {}) => {
    const a = at({ holdGrabs: true, ...over });
    a.v.hit = (x) => (x < 600 ? 1_000_003 : -1);
    return a;
  };

  it('a finger that rests on a thing has grabbed it: the page and counter stay, Press stays 1', () => {
    const a = onThing();
    finger(a, 'down', 500, 400);
    a.run(0.2);
    finger(a, 'move', 200, 100, 250);
    const o = a.run(0.5);
    expect([o.position, o.side, o.hover]).toEqual([0.3, 0, 1_000_003]);
    expect(o.press).toBeGreaterThan(0.9);
    expect([o.fingerX, o.fingerY]).toEqual([-0.6, 0.75]);
    finger(a, 'up', 200, 100, 800);
    expect(a.run(1).position).toBe(0.3);
    expect(a.out.taps).toBe(0);
  });

  it('a finger that moves sooner swipes the page or counter and lets the thing go at once', () => {
    const a = onThing();
    finger(a, 'down', 500, 500);
    expect(a.run(0.1).press).toBeGreaterThan(0.5);
    finger(a, 'move', 500, 440, 100);
    expect(a.run(1 / 60).press).toBe(0);
    finger(a, 'up', 500, 440, 130);
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
    stroke(a, [500, 400], [400, 400], 100);
    expect(a.run(1).side).toBe(1);
  });

  it('on a slow page a stroke that moved at once swipes, though the page counted a rest', () => {
    const a = onThing();
    finger(a, 'down', 500, 400);
    a.run(0.4); // the pictures took long; the finger's own clock says 60 ms
    finger(a, 'move', 400, 400, 60);
    finger(a, 'up', 400, 400, 90);
    expect(a.run(1).side).toBe(1);
  });

  it('only a thing that lets itself be held is grabbed: any other moves with the page', () => {
    const drag = (hold: boolean) => {
      const a = onThing();
      a.v.act = () => ({ hold });
      finger(a, 'down', 500, 600, 0, 'mouse');
      finger(a, 'move', 500, 500, 40, 'mouse');
      finger(a, 'up', 500, 500, 80, 'mouse');
      return a.run(1).position;
    };
    expect(drag(true)).toBe(0.3);
    expect(drag(false)).toBeCloseTo(1.3, 6);
  });

  it('a quick tap on a thing is a poke, and the tap counts', () => {
    const a = onThing();
    finger(a, 'down', 500, 400);
    a.run(0.05);
    finger(a, 'up', 500, 400, 60);
    const o = a.run(0.5);
    expect([o.taps, o.tapItem, o.position, o.side]).toEqual([1, 1_000_003, 0.3, 0]);
  });

  it('a mouse grabs a thing at once, and drags the page beside one', () => {
    const a = onThing();
    finger(a, 'move', 500, 400, 0, 'mouse');
    expect(a.v.cursor()).toBe('pointer');
    finger(a, 'down', 500, 400, 0, 'mouse');
    finger(a, 'move', 300, 400, 20, 'mouse');
    expect(a.run(0.1).side).toBe(0);
    expect(a.v.cursor()).toBe('grabbing');
    finger(a, 'up', 300, 400, 40, 'mouse');
    finger(a, 'move', 800, 400, 50, 'mouse');
    expect(a.v.cursor()).toBe('grab');
    stroke(a, [800, 600], [800, 500]);
    expect(a.run(1).position).toBeCloseTo(1.3, 6);
  });

  it('a long press of a finger brings no menu', () => {
    const a = onThing();
    let stopped = 0;
    finger(a, 'down', 500, 400);
    a.fire('contextmenu', { preventDefault: () => stopped++ });
    expect(stopped).toBe(1);
  });

  it('without the settings the page does what it did: sideways turns it and there is no count', () => {
    const a = at({ sideways: false });
    a.v.hit = () => 1_000_003;
    stroke(a, [800, 400], [500, 400]);
    const o = a.run(1.5);
    expect([o.position, o.side]).toEqual([1.3, 0]);
    let stopped = 0;
    finger(a, 'down', 500, 400);
    a.fire('contextmenu', { preventDefault: () => stopped++ });
    a.run(0.3);
    finger(a, 'move', 500, 200, 300);
    expect(a.run(1 / 60).position).toBeGreaterThan(1.3);
    expect(stopped).toBe(0);
  });
});
