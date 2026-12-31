import { describe, expect, it } from 'vitest';
import { cutCount, gradientOrder, orderCuts, placement, rankStrength, sourcePoint, wantedStrength } from './match-cut';
import { findCircle, findColorBlob } from './match-find';
import { presetLinear } from './util-curve';

type Paint = (x: number, y: number) => [number, number, number];
const picture = (w: number, h: number, fn: Paint): Uint8ClampedArray => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([...fn(x + 0.5, y + 0.5), 255], (y * w + x) * 4);
  return out;
};
const ring = (cx: number, cy: number, r: number, part = 1): Paint => (x, y) => {
  const turn = (Math.atan2(y - cy, x - cx) / (2 * Math.PI) + 1) % 1;
  return Math.abs(Math.hypot(x - cx, y - cy) - r) < 4 && turn <= part ? [240, 240, 240] : [40, 60, 90];
};

describe('findCircle', () => {
  it('finds the place and size of a ring', () => {
    const m = findCircle(picture(320, 180, ring(200, 80, 50)), 320, 180)!;
    expect(m.cx * 320).toBeCloseTo(200, -0.5);
    expect(m.cy * 180).toBeCloseTo(80, -0.5);
    expect(m.size * 180).toBeGreaterThan(84);
    expect(m.size * 180).toBeLessThan(112);
    expect(m.score).toBeGreaterThan(0.85);
  });
  it('finds a filled disc of another colour with the same brightness', () => {
    const m = findCircle(picture(256, 256, (x, y) => (Math.hypot(x - 90, y - 150) < 40 ? [200, 60, 60] : [60, 120, 60])), 256, 256)!;
    expect(m.cx * 256).toBeCloseTo(90, -0.5);
    expect(m.cy * 256).toBeCloseTo(150, -0.5);
    expect(m.size * 256).toBeCloseTo(80, -1);
  });
  it('scores a broken circle below a whole one, and finds none in a plain or square picture', () => {
    const whole = findCircle(picture(256, 256, ring(128, 128, 60)), 256, 256)!;
    const half = findCircle(picture(256, 256, ring(128, 128, 60, 0.6)), 256, 256)!;
    expect(half.score).toBeLessThan(whole.score - 0.2);
    expect(findCircle(picture(128, 128, () => [90, 90, 90]), 128, 128)).toBeNull();
    const square = findCircle(picture(256, 256, (x, y) => (Math.abs(x - 128) < 50 && Math.abs(y - 128) < 50 ? [255, 255, 255] : [0, 0, 0])), 256, 256);
    expect(square?.score ?? 0).toBeLessThan(0.7);
  });
});

describe('findColorBlob', () => {
  const red = [0.9, 0.1, 0.1, 1];
  it('takes the largest patch of the colour', () => {
    const m = findColorBlob(
      picture(200, 100, (x, y) => (Math.hypot(x - 150, y - 40) < 20 || (x < 10 && y < 10) ? [230, 26, 26] : [30, 30, 200])),
      200, 100, red, 0.15,
    )!;
    expect(m.cx * 200).toBeCloseTo(150, 0);
    expect(m.cy * 100).toBeCloseTo(40, 0);
    expect(m.size * 100).toBeCloseTo(40, -0.5);
    expect(m.score).toBeGreaterThan(0.9);
  });
  it('a thin streak or an off colour scores lower; nothing of the colour is null', () => {
    const disc = findColorBlob(picture(100, 100, (x, y) => (Math.hypot(x - 50, y - 50) < 20 ? [230, 26, 26] : [0, 0, 0])), 100, 100, red, 0.15)!;
    const streak = findColorBlob(picture(100, 100, (_x, y) => (Math.abs(y - 50) < 3 ? [230, 26, 26] : [0, 0, 0])), 100, 100, red, 0.15)!;
    const off = findColorBlob(picture(100, 100, (x, y) => (Math.hypot(x - 50, y - 50) < 20 ? [200, 60, 50] : [0, 0, 0])), 100, 100, red, 0.15)!;
    expect(streak.score).toBeLessThan(disc.score);
    expect(off.score).toBeLessThan(disc.score);
    expect(findColorBlob(picture(50, 50, () => [20, 200, 20]), 50, 50, red, 0.15)).toBeNull();
  });
});

describe('order by the match curve', () => {
  const scores = [0.2, 0.9, 0.5, 0.7];
  const order = (preset: 'strong-weak' | 'weak-strong' | 'peak' | 'zigzag', cuts = 4) => orderCuts(scores, cuts, (x) => wantedStrength(preset, x, 2, presetLinear()));
  it('ranks by strength', () => expect(rankStrength(scores)).toEqual([0, 1, 1 / 3, 2 / 3]));
  it('runs strong to weak and weak to strong', () => {
    expect(order('strong-weak')).toEqual([1, 3, 2, 0]);
    expect(order('weak-strong')).toEqual([0, 2, 3, 1]);
  });
  it('peaks in the middle', () => {
    const o = orderCuts([0, 1, 2, 3, 4, 5, 6], 7, (x) => wantedStrength('peak', x, 1, presetLinear()));
    expect(o.indexOf(6)).toBeGreaterThanOrEqual(2);
    expect(o.indexOf(6)).toBeLessThanOrEqual(4);
  });
  it('uses every one before reusing, never twice running, and is the same every time', () => {
    const o = order('zigzag', 12);
    for (let i = 0; i < 12; i += 4) expect(new Set(o.slice(i, i + 4)).size).toBe(4);
    for (let i = 1; i < 12; i++) expect(o[i]).not.toBe(o[i - 1]);
    expect(order('zigzag', 12)).toEqual(o);
  });
  it('with more cuts than pictures every round follows the curve', () => {
    expect(order('strong-weak', 8)).toEqual([1, 3, 2, 0, 1, 3, 2, 0]);
    expect(order('weak-strong', 10).slice(0, 8)).toEqual([0, 2, 3, 1, 0, 2, 3, 1]);
  });
  it('a custom curve is read as drawn', () => expect(wantedStrength('custom', 0.25, 1, presetLinear())).toBeCloseTo(0.25, 2));
  it('counts cuts', () => {
    expect(cutCount(10, 0.25)).toBe(40);
    expect(cutCount(1, 0.3)).toBe(4);
  });
});

describe('placement', () => {
  const m = { cx: 0.25, cy: 0.5, size: 0.2, angle: Math.PI / 6, score: 1 };
  const at = placement(m, 1000, 500, 800, 400, { x: 0.5, y: 0.25, size: 0.5, level: true, spin: 0 });
  it('puts the pattern centre at Position at the asked size', () => {
    expect(sourcePoint(at, 400, 100)).toEqual([250, 250]);
    expect(at.scale).toBeCloseTo((0.5 * 400) / (0.2 * 500), 9);
  });
  it('levels a tilted pattern: along the frame is along the tilt in the source', () => {
    const [x, y] = sourcePoint(at, 410, 100);
    expect(Math.atan2(y - 250, x - 250)).toBeCloseTo(m.angle, 9);
  });
});

describe('first and target pictures', () => {
  const shot = (v: number) => ({ look: [v, v, v], size: 0.4, angle: 0 });
  const shots = [shot(0.5), shot(1), shot(0), shot(0.75), shot(0.25)];

  it('walks from the first to the target', () => {
    expect(gradientOrder(shots, 2, 1, 5)).toEqual([2, 4, 0, 3, 1]);
    expect(gradientOrder(shots, 1, 2, 5)).toEqual([1, 3, 0, 4, 2]);
  });

  it('keeps both ends when there are more pictures than cuts, and holds them when fewer', () => {
    expect(gradientOrder(shots, 2, 1, 3)).toEqual([2, 0, 1]);
    expect(gradientOrder(shots.slice(1, 3), 1, 0, 4)).toEqual([1, 1, 0, 0]);
  });

  it('works with one end only', () => {
    expect(gradientOrder(shots, 2, -1, 5)).toEqual([2, 4, 0, 3, 1]);
    expect(gradientOrder(shots, -1, 1, 5)).toEqual([2, 4, 0, 3, 1]);
  });
});
