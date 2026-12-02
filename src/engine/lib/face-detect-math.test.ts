import { describe, expect, it } from 'vitest';
import { boxIou, decodeYunet, facesToDetections, nmsFaces, rgbaToYunetInput, yunetDetections, yunetSize, type YunetOutputs } from './face-detect-math';

/** Empty model outputs for a W x H input. */
function empty(w: number, h: number): YunetOutputs {
  const o: YunetOutputs = { cls: [], obj: [], bbox: [], kps: [] };
  for (const s of [8, 16, 32]) {
    const n = (w / s) * (h / s);
    o.cls.push(new Float32Array(n));
    o.obj.push(new Float32Array(n));
    o.bbox.push(new Float32Array(n * 4));
    o.kps.push(new Float32Array(n * 10));
  }
  return o;
}

/** Put one face into cell (row, col) of stride index `si`. */
function put(o: YunetOutputs, w: number, si: number, row: number, col: number, score: number, b: number[], k: number[]) {
  const s = [8, 16, 32][si];
  const i = row * (w / s) + col;
  (o.cls[si] as Float32Array)[i] = score;
  (o.obj[si] as Float32Array)[i] = score;
  (o.bbox[si] as Float32Array).set(b, i * 4);
  (o.kps[si] as Float32Array).set(k, i * 10);
}

describe('yunetSize', () => {
  it('keeps the aspect and rounds to multiples of 32', () => {
    expect(yunetSize(1920, 1080, 512)).toEqual({ width: 512, height: 288 });
    expect(yunetSize(1080, 1920, 512)).toEqual({ width: 288, height: 512 });
    expect(yunetSize(10, 10, 512)).toEqual({ width: 512, height: 512 });
    expect(yunetSize(4000, 10, 512).height).toBe(32);
  });
});

describe('rgbaToYunetInput', () => {
  it('writes planar BGR, 0..255', () => {
    const rgba = new Uint8ClampedArray([10, 20, 30, 255]);
    const out = rgbaToYunetInput(rgba, 1, 1, 2, 2);
    expect([...out.slice(0, 4)]).toEqual([30, 30, 30, 30]);
    expect([...out.slice(4, 8)]).toEqual([20, 20, 20, 20]);
    expect([...out.slice(8, 12)]).toEqual([10, 10, 10, 10]);
  });
});

describe('decodeYunet', () => {
  it('decodes box and landmarks the way YuNet lays them out', () => {
    const w = 64;
    const h = 64;
    const o = empty(w, h);
    // stride 16, cell row 1, col 2: centre = ((2 + 0.5) * 16, (1 + 0.5) * 16) = (40, 24); size = exp(ln 2) * 16 = 32
    put(o, w, 1, 1, 2, 0.81, [0.5, 0.5, Math.log(2), Math.log(2)], [-0.5, -0.25, 0.5, -0.25, 0, 0, -0.25, 0.5, 0.25, 0.5]);
    const faces = decodeYunet(o, w, h, 0.5);
    expect(faces).toHaveLength(1);
    expect(faces[0].score).toBeCloseTo(0.81, 5);
    faces[0].box.forEach((v, i) => expect(v).toBeCloseTo([24, 8, 56, 40][i], 4));
    // point n = ((col + k) * 16, (row + k') * 16) with col 2, row 1
    const want = [[24, 12], [40, 12], [32, 16], [28, 24], [36, 24]];
    faces[0].points.forEach((p, n) => p.forEach((v, k) => expect(v).toBeCloseTo(want[n][k], 4)));
  });

  it('ignores scores under the threshold and clamps cls / obj to 0..1', () => {
    const w = 32;
    const h = 32;
    const o = empty(w, h);
    put(o, w, 0, 0, 0, 0.3, [0, 0, 0, 0], new Array(10).fill(0));
    (o.cls[0] as Float32Array)[5] = 7; // above 1: counts as 1
    (o.obj[0] as Float32Array)[5] = 0.64;
    const got = decodeYunet(o, w, h, 0.5).map((f) => f.score);
    expect(got).toHaveLength(1);
    expect(got[0]).toBeCloseTo(0.8, 5);
  });
});

describe('nmsFaces', () => {
  const f = (score: number, x: number) => ({ score, box: [x, 0, x + 10, 10] as [number, number, number, number], points: [] });
  it('drops overlapping boxes, keeps the best first, honours max', () => {
    const list = [f(0.6, 1), f(0.9, 0), f(0.7, 50), f(0.5, 100)];
    const kept = nmsFaces(list, 0.3, 10);
    expect(kept.map((k) => k.score)).toEqual([0.9, 0.7, 0.5]);
    expect(nmsFaces(list, 0.3, 2).map((k) => k.score)).toEqual([0.9, 0.7]);
  });
  it('iou basics', () => {
    expect(boxIou([0, 0, 10, 10], [0, 0, 10, 10])).toBeCloseTo(1);
    expect(boxIou([0, 0, 10, 10], [20, 0, 30, 10])).toBe(0);
    expect(boxIou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(1 / 3);
  });
});

describe('detections', () => {
  it('maps to normalised coordinates, clamps and orders left to right', () => {
    const list = facesToDetections(
      [
        { score: 0.9, box: [40, 8, 70, 40], points: [[44, 20]] },
        { score: 0.8, box: [-4, 0, 20, 16], points: [[0, 4]] },
      ],
      64,
      32,
    );
    expect(list[0].box).toEqual([0, 0, 20 / 64, 0.5]);
    expect(list[1].box[2]).toBe(1);
    expect(list[1].points[0]).toEqual([44 / 64, 20 / 32]);
  });
  it('runs the whole chain', () => {
    const w = 64;
    const h = 64;
    const o = empty(w, h);
    put(o, w, 1, 1, 2, 0.9, [0.5, 0.5, Math.log(2), Math.log(2)], new Array(10).fill(0));
    put(o, w, 1, 1, 1, 0.8, [0.5, 0.5, Math.log(2), Math.log(2)], new Array(10).fill(0)); // overlaps the first
    expect(yunetDetections(o, w, h, 0.5, 8)).toHaveLength(1);
  });
});
