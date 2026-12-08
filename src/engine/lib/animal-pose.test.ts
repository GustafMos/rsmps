import { describe, expect, it } from 'vitest';
import { ANIMAL_BONES, ANIMAL_BONE_GROUP, ANIMAL_POINTS, ANIMAL_POINT_COUNT, CROP_FILL, createAnimalSmoother, cropPointToPicture, cropRect, cropToInput, decodeHeatmaps, followBox, followBoxes, keepClass, mergeFlippedHeatmaps, mirrorInput, type FollowState } from './animal-pose';
import type { AnimalFound } from './animal-pose-bridge';

describe('animal pose math', () => {
  it('has 17 points in the AP-10K order and valid bones', () => {
    expect(ANIMAL_POINT_COUNT).toBe(17);
    expect(ANIMAL_POINTS[0]).toBe('left eye');
    expect(ANIMAL_POINTS[4]).toBe('root of tail');
    expect(ANIMAL_POINTS[16]).toBe('right back paw');
    expect(ANIMAL_BONE_GROUP).toHaveLength(ANIMAL_BONES.length);
    for (const [a, b] of ANIMAL_BONES) {
      expect(a).toBeLessThan(17);
      expect(b).toBeLessThan(17);
    }
  });

  it('crops 1.25x the longer box side, square, centred on the box (like train.py)', () => {
    const c = cropRect([100, 50, 300, 130]); // 200 x 80
    expect(c).toEqual({ cx: 200, cy: 90, side: 250 });
  });

  it('normalises like ImageNet and fills outside the picture with grey', () => {
    // a 4x4 white picture, the crop covers it exactly
    const w = 4;
    const rgba = new Uint8ClampedArray(w * w * 4).fill(255);
    const inp = cropToInput(rgba, w, w, { cx: 2, cy: 2, side: 4 }, 8);
    expect(inp).toHaveLength(3 * 64);
    expect(inp[0]).toBeCloseTo((1 - 0.485) / 0.229, 3);
    expect(inp[64]).toBeCloseTo((1 - 0.456) / 0.224, 3);
    expect(inp[128]).toBeCloseTo((1 - 0.406) / 0.225, 3);
    // a crop far outside: all grey fill
    const out = cropToInput(rgba, w, w, { cx: 100, cy: 100, side: 8 }, 4);
    expect(out[0]).toBeCloseTo((CROP_FILL[0] / 255 - 0.485) / 0.229, 3);
    expect(out[16 * 2]).toBeCloseTo((CROP_FILL[2] / 255 - 0.406) / 0.225, 3);
  });

  it('decodes a synthetic heatmap: argmax, quarter-cell nudge toward the larger neighbour, peak as confidence', () => {
    const H = 56;
    const hm = new Float32Array(17 * H * H);
    const put = (k: number, x: number, y: number, v: number) => (hm[k * H * H + y * H + x] = v);
    put(0, 10, 20, 0.9);
    put(0, 11, 20, 0.6); // right neighbour larger than left (0)
    put(1, 0, 0, 0.5); // border: no nudge
    put(2, 30, 30, 0.8);
    put(2, 30, 29, 0.7); // up neighbour larger
    const { points, conf } = decodeHeatmaps(hm, 17, H, H, 224);
    expect(points[0][0]).toBeCloseTo((10 + 0.5 + 0.25) * 4, 5);
    expect(points[0][1]).toBeCloseTo((20 + 0.5) * 4, 5);
    expect(conf[0]).toBeCloseTo(0.9, 5);
    expect(points[1]).toEqual([2, 2]);
    expect(points[2][0]).toBeCloseTo((30 + 0.5) * 4, 5);
    expect(points[2][1]).toBeCloseTo((30 + 0.5 - 0.25) * 4, 5);
  });

  it('maps crop pixels back to the picture', () => {
    const crop = { cx: 200, cy: 100, side: 100 };
    expect(cropPointToPicture([112, 112], crop, 224, 400, 200)).toEqual([0.5, 0.5]);
    const p = cropPointToPicture([0, 0], crop, 224, 400, 200);
    expect(p[0]).toBeCloseTo(150 / 400, 6);
    expect(p[1]).toBeCloseTo(50 / 200, 6);
  });

  it('keeps animal classes only', () => {
    expect(keepClass('cat', 'all')).toBe(true);
    expect(keepClass('horse', 'all')).toBe(true);
    expect(keepClass('person', 'all')).toBe(false);
    expect(keepClass('chair', 'all')).toBe(false);
    expect(keepClass('dog', 'cat')).toBe(false);
    expect(keepClass('cat', 'cat')).toBe(true);
    expect(keepClass('cat', 'dog')).toBe(false);
    expect(keepClass('bird', 'all')).toBe(false);
  });

  it('smooths per animal and keeps ids stable', () => {
    const mk = (x: number): AnimalFound => ({ label: 'cat', score: 0.9, box: [x, 0.2, x + 0.2, 0.6], points: Array.from({ length: 17 }, () => [x + 0.1, 0.4] as [number, number]), pointScores: Array(17).fill(1) });
    const s = createAnimalSmoother();
    const a = s.apply([mk(0.2)], 0, 0.8);
    const b = s.apply([mk(0.22)], 0.04, 0.8);
    expect(b[0].id).toBe(a[0].id);
    expect(b[0].animal.points[0][0]).toBeLessThan(0.32 - 1e-6); // lags behind the raw 0.32
    expect(b[0].animal.points[0][0]).toBeGreaterThan(0.3);
    expect(s.apply([mk(0.22)], 0.08, 0)[0].animal.points[0][0]).toBeCloseTo(0.32, 6); // 0 = off
  });
});

describe('flip test', () => {
  it('mirrors each row of a model input', () => {
    const m = mirrorInput(new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]), 2);
    expect([...m]).toEqual([2, 1, 4, 3, 6, 5, 8, 7]);
  });
  it('swaps left and right channels, mirrors them back and averages with the plain ones', () => {
    const K = 17, H = 2, W = 4;
    const plain = new Float32Array(K * H * W);
    const flipped = new Float32Array(K * H * W);
    // The left eye (0) is at x=1 in the plain crop; in the mirror image it is the RIGHT eye (1) at x = W-1-1 = 2.
    plain[0 * H * W + 1] = 1;
    flipped[1 * H * W + 2] = 1;
    // The nose (2, not part of a pair) is at x=3 in the plain crop and x=0 in the mirror image.
    plain[2 * H * W + 3] = 0.5;
    flipped[2 * H * W + 0] = 0.5;
    const out = mergeFlippedHeatmaps(plain, flipped, K, H, W);
    expect(out[0 * H * W + 1]).toBeCloseTo(1);
    expect(out[0 * H * W + 2]).toBe(0);
    expect(out[1 * H * W + 1]).toBe(0.5 * 0); // right eye got nothing from the plain one and nothing from the mirrored left eye
    expect(out[2 * H * W + 3]).toBeCloseTo(0.5);
    // Disagreeing answers are averaged.
    const b = new Float32Array(K * H * W);
    b[0 * H * W + 1] = 0.5;
    expect(mergeFlippedHeatmaps(plain, b, K, H, W)[0 * H * W + 1]).toBeCloseTo(0.5);
  });
});

describe('following an animal between finder runs', () => {
  const pts = (n: number, score: number) => ({
    points: Array.from({ length: 17 }, (_, i) => [0.2 + (i % 4) * 0.1, 0.3 + Math.floor(i / 4) * 0.1] as [number, number]),
    scores: Array.from({ length: 17 }, (_, i) => (i < n ? score : 0)),
  });
  it('pads the box of the seen points by 15% of its longer side', () => {
    const points: [number, number][] = [[0.2, 0.4], [0.6, 0.4], [0.2, 0.6], [0.6, 0.6], [0.4, 0.5], [0.5, 0.5], [0.9, 0.9]];
    const scores = [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.1]; // the last one is not seen
    const b = followBox(points, scores, 1000, 500)!;
    // x 200..600 (400 px), y 200..300 (100 px): pad 60
    expect(b[0]).toBeCloseTo(140);
    expect(b[1]).toBeCloseTo(140);
    expect(b[2]).toBeCloseTo(660);
    expect(b[3]).toBeCloseTo(360);
  });
  it('gives no box with fewer than 6 seen points or a tiny box', () => {
    const a = pts(5, 0.9);
    expect(followBox(a.points, a.scores, 1000, 1000)).toBeNull();
    const b = pts(17, 0.9);
    expect(followBox(b.points, b.scores, 1000, 1000)).not.toBeNull();
    expect(followBox(b.points, b.scores, 20, 20)).toBeNull();
  });
  it('follows only when allowed: not exact, animals as many as asked, same picture and kind, time moving on, finder run recently', () => {
    const a = pts(17, 0.9);
    const animal: AnimalFound = { label: 'cat', score: 0.9, box: [0, 0, 1, 1], points: a.points, pointScores: a.scores };
    const st: FollowState = { animals: [animal], kind: 'all', width: 100, height: 100, timeMs: 1000, since: 0 };
    const o = { kind: 'all' as const, max: 1 };
    expect(followBoxes(st, o, 100, 100, 1033)).toHaveLength(1);
    expect(followBoxes(st, o, 100, 100, 1000)).toHaveLength(1); // a paused camera shows the same time
    expect(followBoxes(undefined, o, 100, 100, 1033)).toBeNull();
    expect(followBoxes(st, { ...o, exact: true }, 100, 100, 1033)).toBeNull();
    expect(followBoxes(st, { ...o, max: 2 }, 100, 100, 1033)).toBeNull();
    expect(followBoxes(st, { ...o, kind: 'cat' }, 100, 100, 1033)).toBeNull();
    expect(followBoxes(st, o, 120, 100, 1033)).toBeNull();
    expect(followBoxes(st, o, 100, 100, 900)).toBeNull(); // back in time
    expect(followBoxes(st, o, 100, 100, 3000)).toBeNull(); // a jump
    expect(followBoxes({ ...st, since: 6 }, o, 100, 100, 1033)).toHaveLength(1);
    expect(followBoxes({ ...st, since: 7 }, o, 100, 100, 1033)).toBeNull(); // every 8th job runs the finder
    expect(followBoxes({ ...st, animals: [] }, o, 100, 100, 1033)).toBeNull();
    expect(followBoxes({ ...st, animals: [{ ...animal, pointScores: pts(3, 0.9).scores }] }, o, 100, 100, 1033)).toBeNull();
  });
});
