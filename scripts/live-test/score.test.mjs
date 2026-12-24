import { describe, expect, it } from 'vitest';
import { STREAM_QUALITIES } from '../../src/ui/store/stream';
import { analyseArrived, bestAlignment, bitrateStats, decodeCells, isFlat, matchShots, percentile, planeDifference, QUALITIES, requireMatches, sizeShares, STRIP, stampBits, summarise } from './score.mjs';

const cells = (id) => stampBits(id).map((b) => (b ? 235 : 20));
const draws = (sources) => new Map(sources.map((source, i) => [i + 1, { source }]));
const times = (n) => Array.from({ length: n }, (_, i) => i / 10);

describe('stamp', () => {
  it('goes round for every frame number', () => {
    for (let id = 0; id <= 0xffff; id++) expect(decodeCells(cells(id))).toBe(id);
  });
  it('refuses a black, white, unclear or damaged strip', () => {
    expect(decodeCells(new Array(24).fill(16))).toBeNull();
    expect(decodeCells(new Array(24).fill(235))).toBeNull();
    const c = cells(1234);
    expect(decodeCells(c.map((v, i) => (i === 3 ? 128 : v)))).toBeNull();
    expect(decodeCells(c.map((v, i) => (i === 3 ? 255 - v : v)))).toBeNull();
  });
  it('still works when the source is injected into a page', () => {
    const injected = new Function(`return (${stampBits.toString()})`)();
    expect(injected(4321)).toEqual(stampBits(4321));
  });
});

describe('matching', () => {
  it('counts repeated, lost and unreadable pictures and the longest freeze', () => {
    // drawn 1..6; 3 never arrives, 2 arrives twice, one picture is unreadable; draws 4 and 5 showed the same app picture
    const r = analyseArrived({ ids: [1, 2, 2, null, 4, 5, 6], times: times(7), draws: draws(['a', 'b', 'c', 'd', 'd', 'e']), startId: 1, endId: 6, fps: 10 });
    expect(r).toMatchObject({ sent: 6, arrived: 5, repeated: 1, lost: 1, unreadable: 1 });
    expect(r.longestFreezeSeconds).toBeCloseTo(0.3); // picture b, held until d appeared
    expect(r.newPicturesPerSecond).toBeCloseTo(4 / 0.7);
  });
  it('ignores pictures outside the measured time and says when new pictures cannot be counted', () => {
    const r = analyseArrived({ ids: [1, 2, 3, 4], times: times(4), draws: draws([null, null, null, null]), startId: 2, endId: 3, fps: 10 });
    expect(r).toMatchObject({ sent: 2, arrived: 2, lost: 0, firstIndex: 1, lastIndex: 2, newPicturesPerSecond: null });
    expect(() => analyseArrived({ ids: [null], times: [0], draws: new Map(), startId: 1, endId: 2, fps: 10 })).toThrow(/No frame number/);
  });
  it('matches burst pictures to their first copy and fails below half', () => {
    const matched = matchShots([{ id: 2 }, { id: 3 }, { id: 4 }], [1, 2, 2, 4]);
    expect(matched.map((m) => m.index)).toEqual([1, -1, 3]);
    expect(requireMatches(matched, 'video')).toBe(2);
    expect(() => requireMatches(matchShots([{ id: 7 }, { id: 8 }, { id: 2 }], [2]), 'video')).toThrow(/Only 1 of 3/);
    expect(() => requireMatches([], 'video')).toThrow(/No clean pictures/);
  });
  it('accepts an alignment only when it is clearly the best', () => {
    expect(bestAlignment([{ frame: 1, error: 40 }, { frame: 2, error: 0 }, { frame: 3, error: 35 }])).toMatchObject({ clear: true, best: { frame: 2 } });
    expect(bestAlignment([{ frame: 1, error: 10 }, { frame: 2, error: 11 }]).clear).toBe(false);
    expect(bestAlignment([{ frame: 1, error: 0 }, { frame: 2, error: 0 }]).clear).toBe(false);
  });
});

describe('summary', () => {
  it('leaves out the first picture of each burst', () => {
    const s = summarise([{ vmaf: [10, 90, 92], ssim: [0.1, 0.9, 0.9] }, { vmaf: [20, 94], ssim: [0.2, 0.9] }]);
    expect(s.frames).toBe(3);
    expect(s.vmaf).toBeCloseTo(92);
    expect(s.vmafLow).toBeCloseTo(90.2);
    expect(percentile([], 5)).toBeNull();
  });
  it('gives bitrate per second, size shares, colour difference and flatness', () => {
    const packets = [{ pts: 0, size: 1000 }, { pts: 0.5, size: 1000 }, { pts: 1, size: 500 }, { pts: 5, size: 9999 }];
    expect(bitrateStats(packets, 0, 2)).toEqual({ average: 10, lowest: 4, highest: 16 });
    expect(sizeShares([{ size: 'a' }, { size: 'a' }, { size: 'b' }, { size: 'a' }])).toEqual({ a: 0.75, b: 0.25 });
    const [w, h] = [4, STRIP + 4];
    const picture = (y, u, v) => Uint8Array.from([...new Array(16).fill(y), ...new Array(4).fill(u), ...new Array(4).fill(v)]);
    expect(planeDifference([[picture(12, 100, 130), picture(10, 103, 130)]], w, h)).toEqual({ y: 2, u: -3, v: 0 });
    expect(isFlat(picture(80, 1, 2), w, h)).toBe(true);
    expect(isFlat(picture(80, 1, 2).map((v, i) => (i < 8 ? 200 : v)), w, h)).toBe(false);
  });
  it('uses the stream sizes of the app', () => {
    expect(QUALITIES).toEqual(Object.fromEntries(STREAM_QUALITIES.map((q) => [q.id, { width: q.width, height: q.height, fps: q.fps, kbps: q.kbps }])));
  });
});
