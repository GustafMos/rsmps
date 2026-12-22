import { describe, expect, it } from 'vitest';
import { addBlankScreen, turnScreen, withQuad, wallFrame, wallToFrame, type Quad, type WallScreen } from '../engine/lib/wall-layout';
import { TAP_MS, TAP_PULSE_MS, WallTouchState, pageToWall } from './wall-touch';
import { TOUCH_STALE_MS } from '../../crowd-relay/shared/wall';

const ASPECT = 2;
/** a phone-shaped screen standing upright at the left of a 2:1 wall: in wall space 0.1..0.3 x, 0.2..0.8 y (a true 2:3 in metres) */
const phone = (over: Partial<WallScreen> = {}): WallScreen => ({ id: 'a', name: 'Phone', code: 0, w: 300, h: 450, on: true, quad: [[0.05, 0.2], [0.25, 0.2], [0.25, 0.8], [0.05, 0.8]], ...over });
const near = (a: readonly number[] | null, b: readonly number[], d = 6) => {
  expect(a).not.toBeNull();
  a!.forEach((v, i) => expect(v).toBeCloseTo(b[i], d));
};

describe('pageToWall', () => {
  it('puts the corners and the middle of a page on the corners and middle of its place on the wall', () => {
    const s = phone();
    near(pageToWall(s, ASPECT, 0, 0), [0.05, 0.2]);
    near(pageToWall(s, ASPECT, 1, 0), [0.25, 0.2]);
    near(pageToWall(s, ASPECT, 1, 1), [0.25, 0.8]);
    near(pageToWall(s, ASPECT, 0, 1), [0.05, 0.8]);
    near(pageToWall(s, ASPECT, 0.5, 0.5), [0.15, 0.5]);
  });
  it('follows a screen that lies turned a quarter and a tenth of a turn on the table', () => {
    for (const turn of [Math.PI / 2, Math.PI / 5, Math.PI]) {
      const s = turnScreen(phone({ quad: [[0.4, 0.2], [0.6, 0.2], [0.6, 0.8], [0.4, 0.8]] }), turn, ASPECT);
      for (const [px, py, i] of [[0, 0, 0], [1, 0, 1], [1, 1, 2], [0, 1, 3]] as const) near(pageToWall(s, ASPECT, px, py), s.quad[i]);
      const c = s.quad.reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0]);
      near(pageToWall(s, ASPECT, 0.5, 0.5), c, 3); // the middle of a flat quad is its middle (a true rectangle on the table)
    }
  });
  it('follows a screen placed by hand with a skewed quad (seen at an angle)', () => {
    const quad: Quad = [[0.5, 0.2], [0.8, 0.25], [0.78, 0.7], [0.52, 0.75]];
    const s = withQuad(phone(), quad);
    quad.forEach((q, i) => near(pageToWall(s, ASPECT, i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0), q));
  });
  it('drops a finger outside the picture, on a switched-off screen, on one that was not found, or on a screen with no usable place', () => {
    const over = phone({ quad: [[0.8, 0.2], [1.2, 0.2], [1.2, 0.8], [0.8, 0.8]] }); // reaches past the right edge of the wall
    expect(pageToWall(over, ASPECT, 0.2, 0.5)).not.toBeNull();
    expect(pageToWall(over, ASPECT, 0.9, 0.5)).toBeNull();
    expect(pageToWall(phone({ on: false }), ASPECT, 0.5, 0.5)).toBeNull();
    expect(pageToWall(phone({ found: false }), ASPECT, 0.5, 0.5)).toBeNull();
    expect(pageToWall(phone({ quad: [[0.1, 0.1], [0.1, 0.1], [0.1, 0.1], [0.1, 0.1]] }), ASPECT, 0.5, 0.5)).toBeNull();
  });
  it('then the node can take wall space into the picture wired in: Fill cuts, Stretch keeps every edge', () => {
    // a 2:1 wall of 1920 x 960 and a 16:9 picture of 1920 x 1080: Fill shows the middle 960/1080 of the picture's height
    const fill = wallFrame(1920, 960, 1920, 1080, 'fill');
    near(wallToFrame([0.5, 0.5], fill), [0.5, 0.5]);
    near(wallToFrame([0, 0], fill), [0, (1 - 960 / 1080) / 2]);
    near(wallToFrame([1, 1], fill), [1, 1 - (1 - 960 / 1080) / 2]);
    const stretch = wallFrame(1920, 960, 1920, 1080, 'stretch');
    near(wallToFrame([0.25, 0.75], stretch), [0.25, 0.75]);
  });
});

describe('WallTouchState', () => {
  const state = () => {
    const t = new WallTouchState();
    const b = addBlankScreen([], ASPECT)[0];
    const screens = [phone(), { ...b, id: 'b', w: 300, h: 450, found: true, quad: [[0.55, 0.2], [0.75, 0.2], [0.75, 0.8], [0.55, 0.8]] as Quad }];
    t.setLayout({ screens, aspect: ASPECT, pw: 1920, ph: 960, fit: 'fill' });
    return t;
  };
  it('tracks a finger from down to up with a stable id, the screen number and its place on the wall', () => {
    const t = state();
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    let f = t.list(1000);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ screen: 1 });
    near([f[0].x, f[0].y], [0.15, 0.5]);
    const id = f[0].id;
    t.apply('a', [{ id: 0, x: 1, y: 1, down: true }], 1100);
    f = t.list(1100);
    expect(f[0].id).toBe(id);
    near([f[0].x, f[0].y], [0.25, 0.8]);
    t.apply('a', [{ id: 0, x: 1, y: 1, down: false }], 1200);
    expect(t.list(1200)).toHaveLength(0);
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1300);
    expect(t.list(1300)[0].id).toBeGreaterThan(id); // a new touch is a new finger
  });
  it('keeps fingers of two screens apart, oldest first, and answers per finger', () => {
    const t = state();
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: true }, { id: 1, x: 0, y: 0, down: true }], 1500);
    expect(t.list(2000).map((f) => f.screen)).toEqual([1, 2, 2]);
    expect(t.signal('count', 2000)).toBe(3);
    expect(t.signal('touching', 2000)).toBe(1);
    near([t.signal('x.0', 2000), t.signal('y.0', 2000)], [0.15, 0.5]);
    near([t.signal('x', 2000), t.signal('y', 2000)], [t.signal('x.2', 2000), t.signal('y.2', 2000)]);
    near([t.signal('x.1', 2000), t.signal('y.1', 2000)], [0.65, 0.5]);
    expect(t.signal('screen.1', 2000)).toBe(2);
    expect(t.signal('age.0', 2000)).toBeCloseTo(1, 6);
    expect(t.signal('id.2', 2000)).toBeGreaterThan(t.signal('id.1', 2000));
    expect(t.signal('x.7', 2000)).toBe(0);
    expect(t.signal('nonsense', 2000)).toBe(0);
    expect(t.signal('x.123', 2000)).toBe(0);
  });
  it('x / y follow the newest finger; when it lifts the newest still down takes over; with none down they stay', () => {
    const t = state();
    const xy = (now: number) => [t.signal('x', now), t.signal('y', now)];
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    near(xy(1000), [0.15, 0.5]);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1100);
    near(xy(1100), [0.65, 0.5]);
    t.apply('b', [{ id: 1, x: 0, y: 0, down: true }], 1200);
    near(xy(1200), [0.55, 0.2]);
    t.apply('a', [{ id: 0, x: 1, y: 1, down: true }], 1300); // an older finger moving does not take the lead
    near(xy(1300), [0.55, 0.2]);
    t.apply('b', [{ id: 1, x: 0, y: 0, down: false }], 2000);
    near(xy(2000), [0.65, 0.5]);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: false }], 2100);
    near(xy(2100), [0.25, 0.8]);
    t.apply('a', [{ id: 0, x: 1, y: 1, down: false }], 2200);
    expect(t.signal('count', 2200)).toBe(0);
    near(xy(2200), [0.25, 0.8]);
  });
  it('holds the last place of the finger when none touches', () => {
    const t = state();
    expect(t.signal('touching', 0)).toBe(0);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: true }], 100);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: false }], 3000);
    expect(t.signal('touching', 3000)).toBe(0);
    near([t.signal('x', 3000), t.signal('y', 3000)], [0.65, 0.5]);
  });
  it('a quick, still touch is a tap for one short pulse; a long or a dragged one is not', () => {
    const t = state();
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: false }], 1000 + TAP_MS - 50);
    expect(t.signal('tap', 1000 + TAP_MS - 50)).toBe(1);
    expect(t.signal('tap', 1000 + TAP_MS - 50 + TAP_PULSE_MS + 1)).toBe(0);
    const u = state();
    u.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    u.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: false }], 1000 + TAP_MS + 100);
    expect(u.signal('tap', 1000 + TAP_MS + 100)).toBe(0);
    const v = state();
    v.apply('a', [{ id: 0, x: 0.1, y: 0.5, down: true }], 1000);
    v.apply('a', [{ id: 0, x: 0.9, y: 0.5, down: true }], 1100);
    v.apply('a', [{ id: 0, x: 0.9, y: 0.5, down: false }], 1150);
    expect(v.signal('tap', 1150)).toBe(0);
  });
  it('forgets a finger nobody has heard of, and fingers of a screen that left', () => {
    const t = state();
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    t.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    expect(t.list(TOUCH_STALE_MS - 1)).toHaveLength(2);
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], TOUCH_STALE_MS); // a heartbeat keeps it
    expect(t.list(TOUCH_STALE_MS + 1).map((f) => f.screen)).toEqual([1]);
    t.release('a', TOUCH_STALE_MS + 2);
    expect(t.list(TOUCH_STALE_MS + 2)).toHaveLength(0);
  });
  it('drops a finger that slides off the picture, and fingers of an unknown screen', () => {
    const t = new WallTouchState();
    t.setLayout({ screens: [phone({ quad: [[0.8, 0.2], [1.2, 0.2], [1.2, 0.8], [0.8, 0.8]] })], aspect: ASPECT, pw: 1920, ph: 960, fit: 'stretch' });
    t.apply('a', [{ id: 0, x: 0.1, y: 0.5, down: true }], 0);
    expect(t.list(0)).toHaveLength(1);
    t.apply('a', [{ id: 0, x: 0.9, y: 0.5, down: true }], 10);
    expect(t.list(10)).toHaveLength(0);
    t.apply('nobody', [{ id: 0, x: 0.1, y: 0.5, down: true }], 20);
    expect(t.list(20)).toHaveLength(0);
    expect(t.signal('fit', 20)).toBe(1);
    expect(t.signal('pw', 20)).toBe(1920);
  });
  it('before any layout nothing is tracked', () => {
    const t = new WallTouchState();
    t.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    expect(t.signal('count', 0)).toBe(0);
  });
  it('never tracks more than a bounded number of fingers', () => {
    const t = state();
    for (let i = 0; i < 10; i++) t.apply('a', [{ id: i, x: 0.5, y: 0.5, down: true }], i);
    for (let i = 0; i < 10; i++) t.apply('b', [{ id: i, x: 0.5, y: 0.5, down: true }], 20 + i);
    expect(t.list(30).length).toBeLessThanOrEqual(40);
  });
});
