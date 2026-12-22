import { describe, expect, it } from 'vitest';
import { MAX_TOUCH_POINTS, TOUCH_HEARTBEAT_MS, checkTouch } from '../shared/wall';
import { TouchCollector, normalizeTouch } from './wall-touch';

describe('normalizeTouch', () => {
  it('gives 0..1 of the page and clamps a finger that slid off it', () => {
    const box = { left: 10, top: 20, width: 200, height: 400 };
    expect(normalizeTouch(110, 220, box)).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizeTouch(-50, 900, box)).toEqual({ x: 0, y: 1 });
  });
  it('refuses a page without size or a number that is not finite', () => {
    expect(normalizeTouch(1, 1, { left: 0, top: 0, width: 0, height: 10 })).toBeNull();
    expect(normalizeTouch(NaN, 1, { left: 0, top: 0, width: 10, height: 10 })).toBeNull();
  });
});

describe('TouchCollector', () => {
  it('sends a down at once, with a small stable id, and a lift at once', () => {
    const c = new TouchCollector();
    expect(c.down(77, 0.2, 0.3, 0)).toEqual([{ id: 0, x: 0.2, y: 0.3, down: true }]);
    expect(c.down(91, 0.9, 0.9, 1)).toEqual([{ id: 1, x: 0.9, y: 0.9, down: true }]);
    expect(c.up(77, 2)).toEqual([{ id: 0, x: 0.2, y: 0.3, down: false }]);
    expect(c.down(5, 0.1, 0.1, 3)?.[0].id).toBe(0); // the id is reused
    expect(c.active).toBe(2);
  });
  it('sends moves at most 30 a second and the held one later by tick', () => {
    const c = new TouchCollector();
    c.down(1, 0, 0, 0);
    expect(c.move(1, 0.1, 0.1, 10)).toBeNull(); // 10 ms after the last send: too soon
    expect(c.move(1, 0.2, 0.2, 20)).toBeNull();
    expect(c.tick(25)).toBeNull();
    expect(c.tick(40)).toEqual([{ id: 0, x: 0.2, y: 0.2, down: true }]);
    let sent = 0;
    for (let t = 41; t < 1041; t++) if (c.move(1, (t % 100) / 100, 0.5, t)) sent++;
    expect(sent).toBeLessThanOrEqual(31);
    expect(sent).toBeGreaterThan(20);
  });
  it('a lift is never held back by the rate limit', () => {
    const c = new TouchCollector();
    c.down(1, 0, 0, 0);
    c.move(1, 0.5, 0.5, 1);
    expect(c.up(1, 2)).toEqual([{ id: 0, x: 0.5, y: 0.5, down: false }]);
    expect(c.active).toBe(0);
  });
  it('repeats held fingers when nothing moved for a while, and stays quiet with none down', () => {
    const c = new TouchCollector();
    expect(c.tick(10_000)).toBeNull();
    c.down(1, 0.4, 0.4, 0);
    expect(c.tick(TOUCH_HEARTBEAT_MS - 1)).toBeNull();
    expect(c.tick(TOUCH_HEARTBEAT_MS)).toEqual([{ id: 0, x: 0.4, y: 0.4, down: true }]);
    expect(c.tick(TOUCH_HEARTBEAT_MS + 10)).toBeNull();
  });
  it('takes at most ten fingers and ignores the eleventh', () => {
    const c = new TouchCollector();
    for (let i = 0; i < MAX_TOUCH_POINTS; i++) expect(c.down(100 + i, 0.5, 0.5, i * 40)).not.toBeNull();
    expect(c.down(999, 0.5, 0.5, 1000)).toBeNull();
    expect(c.active).toBe(MAX_TOUCH_POINTS);
  });
  it('releaseAll lifts every finger in one message', () => {
    const c = new TouchCollector();
    c.down(1, 0.1, 0.1, 0);
    c.down(2, 0.2, 0.2, 40);
    const m = c.releaseAll(80)!;
    expect(m.map((p) => p.down)).toEqual([false, false]);
    expect(c.active).toBe(0);
    expect(c.releaseAll(90)).toBeNull();
  });
  it('everything it sends passes the relay validator', () => {
    const c = new TouchCollector();
    const msgs = [c.down(1, 2, -1, 0), c.down(2, 0.3, 0.3, 50), c.move(1, 0.5, 0.5, 100), c.tick(500), c.up(1, 600), c.releaseAll(700)];
    for (const m of msgs) if (m) expect(checkTouch({ p: m })).not.toBeNull();
  });
});
