import { describe, expect, it } from 'vitest';
import { WHEEL_K, clampPuck, colorToPuck, hueDiscStops, movePuck, puckToColor } from './colorWheelMath';

describe('color wheel mapping', () => {
  it('the centre is neutral gray and back', () => {
    expect(puckToColor({ x: 0, y: 0 }, 1)).toEqual([0.5, 0.5, 0.5, 1]);
    expect(colorToPuck([0.5, 0.5, 0.5, 1])).toEqual({ x: 0, y: 0 });
    expect(colorToPuck([0.2, 0.2, 0.2, 1])).toEqual({ x: 0, y: 0 });
  });
  it('round-trips several hues and radii', () => {
    for (let a = 0; a < 360; a += 17) {
      for (const r of [0.1, 0.37, 0.8, 1]) {
        const p = { x: r * Math.cos((a * Math.PI) / 180), y: r * Math.sin((a * Math.PI) / 180) };
        const q = colorToPuck(puckToColor(p));
        expect(q.x).toBeCloseTo(p.x, 6);
        expect(q.y).toBeCloseTo(p.y, 6);
      }
    }
  });
  it('the rim stays inside 0..1 and the tint has no brightness change', () => {
    for (let a = 0; a < 360; a += 3) {
      const c = puckToColor({ x: Math.cos((a * Math.PI) / 180), y: Math.sin((a * Math.PI) / 180) });
      for (let i = 0; i < 3; i++) { expect(c[i]).toBeGreaterThanOrEqual(-1e-9); expect(c[i]).toBeLessThanOrEqual(1 + 1e-9); }
      expect((c[0] + c[1] + c[2]) / 3).toBeCloseTo(0.5, 9);
    }
    expect(WHEEL_K).toBeGreaterThan(0);
  });
  it('is laid out like the vectorscope: red up, blue to the right, green lower left', () => {
    const red = colorToPuck([1, 0, 0, 1]);
    expect(red.y).toBeGreaterThan(0.9); expect(Math.abs(red.x)).toBeLessThan(0.4);
    const blue = colorToPuck([0, 0, 1, 1]);
    expect(blue.x).toBeGreaterThan(0.9);
    const green = colorToPuck([0, 1, 0, 1]);
    expect(green.x).toBeLessThan(0); expect(green.y).toBeLessThan(0);
  });
  it('arbitrary old colors give a puck inside the disc, keeping the direction', () => {
    const p = colorToPuck([1, 0.2, 0, 1]);
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1 + 1e-9);
    expect(p.y).toBeGreaterThan(0);
  });
  it('keeps the alpha', () => { expect(puckToColor({ x: 0.3, y: 0.2 }, 0.4)[3]).toBe(0.4); });
  it('relative movement: down moves the puck down, stays in the disc, Shift is finer', () => {
    const a = movePuck({ x: 0, y: 0 }, 10, 20, 100);
    expect(a.x).toBeCloseTo(0.1); expect(a.y).toBeCloseTo(-0.2);
    expect(movePuck({ x: 0, y: 0 }, 10, 0, 100, true).x).toBeCloseTo(0.02);
    const far = movePuck({ x: 0.9, y: 0 }, 500, 0, 100);
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1);
    expect(clampPuck({ x: 0.3, y: 0.3 })).toEqual({ x: 0.3, y: 0.3 });
  });
  it('makes disc stops', () => { expect(hueDiscStops(6).split('deg,').length).toBeGreaterThan(5); });
});
