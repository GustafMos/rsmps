import { describe, expect, it } from 'vitest';
import { ANIMAL_BONES, ANIMAL_BONE_GROUP, ANIMAL_POINTS, ANIMAL_POINT_COUNT, CROP_FILL, createAnimalSmoother, cropPointToPicture, cropRect, cropToInput, decodeHeatmaps, keepClass } from './animal-pose';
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

describe('animal pose slow note', () => {
  it('the node says plainly that it runs without the graphics card, and warns live', async () => {
    const { ANIMAL_POSE_SLOW_NOTE, setAnimalPoseProvider } = await import('./animal-pose-bridge');
    const { default: def } = await import('../nodes/track/animal-pose.node');
    setAnimalPoseProvider('webgpu');
    expect(def.heavy!.liveWarning!({} as never, { cached: false })).toBeNull();
    setAnimalPoseProvider('wasm');
    expect(def.heavy!.liveWarning!({} as never, { cached: false })).toBe(ANIMAL_POSE_SLOW_NOTE);
    expect(ANIMAL_POSE_SLOW_NOTE).toMatch(/graphics card/);
    setAnimalPoseProvider('');
  });
});
