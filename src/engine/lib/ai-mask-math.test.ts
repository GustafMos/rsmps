import { describe, expect, it } from 'vitest';
import {
  buildPrompts,
  countText,
  distanceInside,
  isGone,
  logitsToMask,
  maskStats,
  parsePoints,
  pickBest,
  pickInsidePoints,
  planTracking,
  preprocessSam,
  samResize,
  toModelPoints,
  toRanges,
  workSize,
} from './ai-mask-math';

const disc = (w: number, h: number, cx: number, cy: number, r: number) => {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) m[y * w + x] = 255;
  return m;
};

describe('points', () => {
  it('cleans the param: clamps, drops junk, keeps frame, defaults to keep', () => {
    const p = parsePoints([{ x: 1.4, y: -1, keep: false, frame: 12.7 }, { x: 0.5, y: 0.5 }, { x: 'a', y: 1 }, null, { x: NaN, y: 0 }]);
    expect(p).toEqual([{ x: 1, y: 0, keep: false, frame: 12 }, { x: 0.5, y: 0.5, keep: true }]);
    expect(parsePoints('nope')).toEqual([]);
    expect(parsePoints({ points: [{ x: 0.1, y: 0.2, keep: true }] })).toHaveLength(1);
  });
  it('says it in words', () => {
    expect(countText(parsePoints([{ x: 0, y: 0, keep: true }, { x: 0, y: 0, keep: true }, { x: 0, y: 0, keep: false }]))).toBe('2 keep, 1 remove');
  });
});

describe('model layout', () => {
  it('scales the long side to 1024 and keeps the aspect', () => {
    expect(samResize(1920, 1080)).toEqual({ w: 1024, h: 576 });
    expect(samResize(500, 1000)).toEqual({ w: 512, h: 1024 });
    expect(workSize(1024, 576, 512)).toEqual({ w: 512, h: 288 });
    expect(workSize(100, 50, 512)).toEqual({ w: 100, h: 50 });
  });

  it('preprocesses: planar, normalised, padded with 0 at right and bottom', () => {
    const w = 4;
    const h = 2;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set([255, 0, 128, 255], i * 4);
    const size = 8;
    const out = preprocessSam(rgba, w, h, 8, 4, size);
    const plane = size * size;
    expect(out.length).toBe(3 * plane);
    expect(out[0]).toBeCloseTo((1 - 0.485) / 0.229, 5); // R at (0,0)
    expect(out[plane]).toBeCloseTo((0 - 0.456) / 0.224, 5); // G
    expect(out[2 * plane + 3 * size + 7]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 4); // B at the last picture pixel
    expect(out[4 * size]).toBe(0); // row 4 is padding
    expect(out[0 * plane + 0 * size + 7 + 0]).not.toBe(0);
    expect(out[plane * 2 + 7 * size + 7]).toBe(0);
  });

  it('turns taps into model points in the scaled picture and labels', () => {
    const { coords, labels } = toModelPoints([{ x: 0.5, y: 0.25, keep: true }, { x: 1, y: 1, keep: false }], 1024, 576);
    expect(Array.from(coords)).toEqual([512, 144, 1024, 576]);
    expect(labels).toEqual([1, 0]);
  });

  it('picks the best candidate', () => {
    expect(pickBest([0.2, 0.9, 0.5])).toBe(1);
    expect(pickBest([0.5, 0.5, 0.5])).toBe(0);
    expect(pickBest([0.1, 0.2, 0.99], 2)).toBe(1);
  });

  it('crops the logits to the picture and enlarges them', () => {
    // 256 grid, a 1024 x 512 picture covers 256 x 128 of it. Left half positive, the padding (rows >= 128) strongly positive too: it must not leak in.
    const logits = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) logits[y * 256 + x] = y >= 128 ? 20 : 128 - x;
    const m = logitsToMask(logits, 1024, 512, 256, 128);
    expect(m[64 * 256 + 5]).toBe(255);
    expect(m[64 * 256 + 250]).toBe(0);
    expect(m[127 * 256 + 250]).toBe(0); // the last row still reads the picture, not the padding
    // edge is soft over a few pixels, not a hard step
    const row = Array.from(m.subarray(64 * 256, 65 * 256));
    expect(row.some((v) => v > 0 && v < 255)).toBe(true);
  });
});

describe('hints for the next frame', () => {
  it('measures a mask and knows when it is gone', () => {
    const m = disc(40, 30, 20, 15, 8);
    const s = maskStats(m, 40, 30);
    expect(s.minX).toBeLessThanOrEqual(12);
    expect(s.maxX).toBeGreaterThanOrEqual(27);
    expect(isGone(s.area, 40, 30)).toBe(false);
    expect(isGone(3, 400, 300)).toBe(true);
  });

  it('distance is deepest in the middle and zero outside', () => {
    const m = disc(41, 41, 20.5, 20.5, 15);
    const d = distanceInside(m, 41, 41);
    expect(d[0]).toBe(0);
    expect(d[20 * 41 + 20]).toBeGreaterThan(13);
    expect(d[20 * 41 + 20]).toBeGreaterThan(d[20 * 41 + 8]);
  });

  it('picks well-inside, spread out points', () => {
    const m = disc(100, 100, 50, 50, 40);
    const pts = pickInsidePoints(m, 100, 100, 4);
    expect(pts.length).toBeGreaterThanOrEqual(2);
    expect(pts.length).toBeLessThanOrEqual(4);
    expect(Math.hypot(pts[0].x - 0.5, pts[0].y - 0.5)).toBeLessThan(0.05);
    for (const p of pts) expect(m[Math.floor(p.y * 100) * 100 + Math.floor(p.x * 100)]).toBe(255);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThan(0.15);
    expect(pickInsidePoints(new Uint8Array(100), 10, 10)).toEqual([]);
    expect(pickInsidePoints(m, 100, 100, 4)).toEqual(pts); // deterministic
  });

  it('builds prompts: inside points, user keeps near the subject, user removes outside it; null when gone', () => {
    const m = disc(100, 100, 30, 50, 20);
    const user = [
      { x: 0.3, y: 0.5, keep: true }, // inside the grown box: kept
      { x: 0.95, y: 0.95, keep: true }, // far from the subject now: dropped
      { x: 0.8, y: 0.5, keep: false }, // outside the cutout: kept
      { x: 0.3, y: 0.52, keep: false }, // inside the cutout: dropped
    ];
    const p = buildPrompts(m, 100, 100, user)!;
    expect(p.filter((q) => q.keep).length).toBeGreaterThanOrEqual(2);
    expect(p).toContainEqual({ x: 0.3, y: 0.5, keep: true });
    expect(p).not.toContainEqual({ x: 0.95, y: 0.95, keep: true });
    expect(p).toContainEqual({ x: 0.8, y: 0.5, keep: false });
    expect(p).not.toContainEqual({ x: 0.3, y: 0.52, keep: false });
    expect(buildPrompts(new Uint8Array(100 * 100), 100, 100, user)).toBeNull();
  });
});

describe('tracking plan', () => {
  it('walks both ways from one seed', () => {
    const { seeds, legs } = planTracking([3], 8);
    expect(seeds).toEqual([3]);
    expect(legs).toEqual([{ seed: 3, dir: 1, frames: [4, 5, 6, 7] }, { seed: 3, dir: -1, frames: [2, 1, 0] }]);
  });
  it('shares the frames between seeds at the middle, each frame once', () => {
    const { seeds, legs } = planTracking([2, 8, 2, 99], 12);
    expect(seeds).toEqual([2, 8, 11]);
    const all = [...seeds, ...legs.flatMap((l) => l.frames)].sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(legs.find((l) => l.seed === 2 && l.dir === 1)!.frames).toEqual([3, 4, 5]);
    expect(legs.find((l) => l.seed === 8 && l.dir === -1)!.frames).toEqual([7, 6]);
    expect(legs.find((l) => l.seed === 11 && l.dir === -1)!.frames).toEqual([10]);
  });
  it('a seed at the end only walks back', () => {
    expect(planTracking([5], 6).legs).toEqual([{ seed: 5, dir: -1, frames: [4, 3, 2, 1, 0] }]);
  });
  it('writes ranges', () => {
    expect(toRanges([9, 3, 4, 5])).toEqual([[3, 5], [9, 9]]);
  });
});
