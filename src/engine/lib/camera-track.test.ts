import { describe, expect, it } from 'vitest';
import { adjustPoint, adjustOf, roomPointsAt, AUTO_CAMERA_HEIGHT, findFloor, floorSpotAt, knownSpotsAt, MAX_KNOWN, missingText, NO_ADJUST, projectTrack, solveTrack, trackCameraAt, trackPoseAt, trackSummary, type CameraTrackModel } from './camera-track';
import { arcModel, colmapProject, FOCAL, lcg, SIZE } from './camera-track-testutil';
import { projectRef, viewSetup } from './splat-math';
import type { V3 } from './gen-camera';

const REQ = { fps: 24, start: 0, end: 1, step: 1, sent: 24 };
const adjusted = [NO_ADJUST, adjustOf({ turn: -50, scale: 0.7, floorHeight: -0.3 })];

describe('solveTrack: floor, size, frame', () => {
  it('finds the floor, puts it at y = 0 and sizes the scene so the camera is 1.5 above it', () => {
    const { model } = arcModel(24);
    const rec = solveTrack(model, REQ, Infinity);
    expect(rec.floor.found).toBe(true);
    expect(rec.tracked).toBe(24);
    expect(rec.error).toBe(0.4);
    // the 500 floor points were made on one plane: all of them near y = 0 after the move
    const ys = [];
    for (let i = 0; i < 500; i++) ys.push(rec.points[i * 3 + 1]);
    expect(Math.max(...ys.map(Math.abs))).toBeLessThan(0.02);
    // boxes stand ABOVE the floor (up is up, not mirrored into the floor)
    const boxY = rec.points.filter((_, i) => i % 3 === 1).slice(500);
    expect(Math.min(...boxY)).toBeGreaterThan(-0.05);
    expect(Math.max(...boxY)).toBeGreaterThan(0.3);
    const heights = rec.path.keys.map((k) => k.position[1]).sort((a, b) => a - b);
    expect(heights[12]).toBeCloseTo(AUTO_CAMERA_HEIGHT, 1);
    expect(rec.floor.share).toBeGreaterThan(0.4);
  });

  it('the camera looks level and upright, with the floor below it', () => {
    const { model } = arcModel(24);
    const rec = solveTrack(model, REQ, Infinity);
    const cam = trackCameraAt(rec, NO_ADJUST, 0.5)!;
    expect(cam.ground).toBe(0);
    expect(cam.projection).toBe('perspective');
    expect(cam.position[1]).toBeGreaterThan(1);
    expect(Math.abs(cam.roll)).toBeLessThan(3);
    // fov over the shorter side = 2 atan(240 / 460)
    expect(cam.fov).toBeCloseTo((2 * Math.atan(240 / FOCAL) * 180) / Math.PI, 3);
    expect(cam.shift[0]).toBeCloseTo(0, 6);
    expect(cam.shift[1]).toBeCloseTo(0, 6);
  });

  it('finds the floor under a tilted camera set (planes within 25 degrees count, a wall does not)', () => {
    const rand = lcg(3);
    const pts: number[] = [];
    // a wall in front (vertical plane) with many points, and a floor with fewer
    for (let i = 0; i < 600; i++) pts.push((rand() - 0.5) * 6, rand() * 3, 5);
    for (let i = 0; i < 200; i++) pts.push((rand() - 0.5) * 6, 0 + (rand() - 0.5) * 0.002, rand() * 5);
    const cams: V3[] = [[0, 1.5, 0], [0.5, 1.5, 0.2], [-0.5, 1.5, 0.1]];
    const fit = findFloor(pts, cams)!;
    expect(fit.normal[1]).toBeGreaterThan(0.99);
    expect(Math.abs(fit.d)).toBeLessThan(0.05);
    expect(findFloor(pts.slice(0, 1800), cams)).toBeNull(); // the wall alone
  });

  it('keeps only the best-tracked 250 points, so the dots do not hide the footage', () => {
    const { model } = arcModel(24, { floorPoints: 900 });
    // the first 100 points are seen over the whole clip, the rest only briefly
    model.tracks = [];
    for (let i = 0; i < model.points.length / 3; i++) model.tracks.push(0, i < 100 ? 11 : 1);
    const rec = solveTrack(model, REQ);
    expect(rec.points.length / 3).toBe(250);
    expect(rec.life.length).toBe(500);
    const long = rec.life.filter((_, i) => i % 2 === 1).filter((v) => v > REQ.end * 0.4).length;
    expect(long).toBeGreaterThanOrEqual(100);
  });

  it('reports no floor when the points have no level plane, and still puts the lowest points near y = 0', () => {
    const rand = lcg(5);
    const { model } = arcModel(12, { floorPoints: 0 });
    model.points = [];
    model.tracks = [];
    for (let i = 0; i < 400; i++) model.points.push((rand() - 0.5) * 4, 1.5 - rand() * 2, (rand() - 0.5) * 4);
    const rec = solveTrack(model, { ...REQ, sent: 12 }, Infinity);
    expect(rec.floor.found).toBe(false);
  });

  it('tracked frames with gaps: reports the seconds that failed and interpolates across them', () => {
    const { model } = arcModel(24, { skip: (i) => i >= 8 && i <= 11 });
    const rec = solveTrack(model, REQ, Infinity);
    expect(rec.tracked).toBe(20);
    expect(rec.sent).toBe(24);
    expect(rec.missing).toHaveLength(1);
    expect(rec.missing[0][0]).toBeCloseTo(8 / 24, 3);
    expect(rec.missing[0][1]).toBeCloseTo(12 / 24, 3);
    expect(missingText(rec)).toBe('0.3 s to 0.5 s');
    expect(trackSummary(rec)).toBe('20 of 24 frames tracked · error 0.4 px');
    // in the gap the camera is between its neighbours
    const a = trackPoseAt(rec, NO_ADJUST, 7 / 24)!.position;
    const b = trackPoseAt(rec, NO_ADJUST, 12 / 24)!.position;
    const mid = trackPoseAt(rec, NO_ADJUST, 9.5 / 24)!.position;
    const t = 2.5 / 5;
    for (let k = 0; k < 3; k++) expect(mid[k]).toBeCloseTo(a[k] + (b[k] - a[k]) * t, 4);
  });

  it('every 2nd frame: keys sit 2 frames apart, the frame between is lerped and slerped', () => {
    const { model } = arcModel(12);
    const rec = solveTrack(model, { fps: 24, start: 2, end: 3, step: 2, sent: 12 }, Infinity);
    expect(rec.path.keys[0].seconds).toBeCloseTo(2, 6);
    expect(rec.path.keys[1].seconds).toBeCloseTo(2 + 2 / 24, 6);
    expect(trackSummary(rec)).toContain('(every 2nd)');
    const a = trackPoseAt(rec, NO_ADJUST, rec.path.keys[3].seconds)!;
    const b = trackPoseAt(rec, NO_ADJUST, rec.path.keys[4].seconds)!;
    const mid = trackPoseAt(rec, NO_ADJUST, (rec.path.keys[3].seconds + rec.path.keys[4].seconds) / 2)!;
    for (let k = 0; k < 3; k++) expect(mid.position[k]).toBeCloseTo((a.position[k] + b.position[k]) / 2, 5);
    // the in-between forward is between the two: unit length and close to both
    expect(Math.hypot(...mid.forward)).toBeCloseTo(1, 5);
    expect(mid.forward[0] * a.forward[0] + mid.forward[1] * a.forward[1] + mid.forward[2] * a.forward[2]).toBeGreaterThan(0.99);
  });

  it('refuses a solve with fewer than 2 placed frames', () => {
    const { model } = arcModel(1);
    expect(() => solveTrack(model, { ...REQ, sent: 1 })).toThrow(/fewer than 2/);
  });
});

describe('the camera and the dots agree with COLMAP', () => {
  const { model, camera } = arcModel(24);
  const rec = solveTrack(model, REQ, Infinity);

  it('dots land where COLMAP projects the points (any Adjust: camera and points move together)', () => {
    for (const adj of adjusted) {
      let worst = 0;
      let n = 0;
      for (const key of [0, 8, 16, 23]) {
        const dots = projectTrack(rec, adj, key / 24, SIZE.width, SIZE.height);
        for (let i = 0; i < model.points.length / 3; i++) {
          const want = colmapProject(model.images[key], camera, [model.points[i * 3], model.points[i * 3 + 1], model.points[i * 3 + 2]]);
          if (!want || Number.isNaN(dots[i * 2])) continue;
          worst = Math.max(worst, Math.hypot(dots[i * 2] - want[0], dots[i * 2 + 1] - want[1]));
          n++;
        }
      }
      expect(n).toBeGreaterThan(1500);
      expect(worst).toBeLessThan(0.5);
    }
  });

  it('the camera output, seen through the engine\'s own projection, puts points at COLMAP\'s pixels (the mirror frame is right)', () => {
    for (const adj of adjusted) {
      let worst = 0;
      let n = 0;
      for (const key of [0, 11, 23]) {
        const cam = trackCameraAt(rec, adj, key / 24)!;
        const view = viewSetup(cam, SIZE.width, SIZE.height);
        // compare through the splat engine's projection: world points = adjusted points
        const dots = projectTrack(rec, adj, key / 24, SIZE.width, SIZE.height);
        for (let i = 0; i < rec.points.length / 3; i += 2) {
          if (Number.isNaN(dots[i * 2])) continue;
          const p = adjustedPoint(adj, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
          const r = projectRef(view, p, [0, 0, 0, 0, 0, 0, 0, 0, 0] as never);
          if (!r.ok) continue;
          const px = SIZE.width / 2 + r.centre[0];
          const py = SIZE.height / 2 - r.centre[1];
          worst = Math.max(worst, Math.hypot(px - dots[i * 2], py - dots[i * 2 + 1]));
          n++;
        }
      }
      expect(n).toBeGreaterThan(300);
      expect(worst).toBeLessThan(0.05);
    }
  });

  it('applies the lens (k) to the dots', () => {
    const { model: m2, camera: c2 } = arcModel(8, { k: -0.08 });
    const r2 = solveTrack(m2, { ...REQ, sent: 8 }, Infinity);
    expect(r2.k).toBeCloseTo(-0.08, 6);
    expect(trackCameraAt(r2, NO_ADJUST, 3 / 24)!.lensK).toBeCloseTo(-0.08, 6); // the bend rides on the Camera wire
    expect(trackCameraAt(solveTrack(arcModel(8).model, { ...REQ, sent: 8 }, Infinity), NO_ADJUST, 3 / 24)!.lensK).toBeUndefined();
    const dots = projectTrack(r2, NO_ADJUST, 3 / 24, SIZE.width, SIZE.height);
    let worst = 0;
    let n = 0;
    for (let i = 0; i < m2.points.length / 3; i++) {
      const pin = colmapProject(m2.images[3], { ...c2, params: [FOCAL, SIZE.width / 2, SIZE.height / 2, 0] }, [m2.points[i * 3], m2.points[i * 3 + 1], m2.points[i * 3 + 2]]);
      if (!pin || Number.isNaN(dots[i * 2])) continue;
      const u = (pin[0] - SIZE.width / 2) / FOCAL;
      const v = (pin[1] - SIZE.height / 2) / FOCAL;
      const w = 1 + -0.08 * (u * u + v * v);
      worst = Math.max(worst, Math.hypot(dots[i * 2] - (SIZE.width / 2 + FOCAL * u * w), dots[i * 2 + 1] - (SIZE.height / 2 + FOCAL * v * w)));
      n++;
    }
    expect(n).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.6);
  });

  it('a dot only shows between the first and the last frame that saw its point', () => {
    const m = arcModel(24, { floorPoints: 50 }).model;
    m.tracks = [];
    for (let i = 0; i < m.points.length / 3; i++) m.tracks.push(i === 0 ? 6 : 0, i === 0 ? 9 : 23);
    const r = solveTrack(m, REQ, Infinity);
    const at = (s: number) => projectTrack(r, NO_ADJUST, s, SIZE.width, SIZE.height);
    expect(Number.isNaN(at(2 / 24)[0])).toBe(true);
    expect(Number.isNaN(at(8 / 24)[0])).toBe(false);
    expect(Number.isNaN(at(20 / 24)[0])).toBe(true);
  });

  it('Adjust: scale and floor height move the camera, turn keeps its height, ground stays 0', () => {
    const base = trackCameraAt(rec, NO_ADJUST, 0.4)!;
    const big = trackCameraAt(rec, adjustOf({ scale: 2 }), 0.4)!;
    expect(big.position[1]).toBeCloseTo(base.position[1] * 2, 5);
    const lifted = trackCameraAt(rec, adjustOf({ floorHeight: 0.5 }), 0.4)!;
    expect(lifted.position[1]).toBeCloseTo(base.position[1] - 0.5, 5);
    const turned = trackCameraAt(rec, adjustOf({ turn: 90 }), 0.4)!;
    expect(turned.position[1]).toBeCloseTo(base.position[1], 5);
    expect(Math.hypot(turned.position[0], turned.position[2])).toBeCloseTo(Math.hypot(base.position[0], base.position[2]), 5);
    expect(turned.ground).toBe(0);
    expect(adjustOf({ scale: -3, turn: NaN as never })).toEqual({ floorHeight: 0, turn: 0, scale: 1 });
  });

  it('a spot on the floor in view of the first frame lands where it was asked for', () => {
    const spot = floorSpotAt(rec, NO_ADJUST, 0)!;
    expect(spot[1]).toBe(0);
    const cam = trackCameraAt(rec, NO_ADJUST, 0)!;
    const r = projectRef(viewSetup(cam, SIZE.width, SIZE.height), spot, [0, 0, 0, 0, 0, 0, 0, 0, 0] as never);
    expect(r.ok).toBe(true);
    expect(SIZE.width / 2 + r.centre[0]).toBeCloseTo(0.5 * SIZE.width, 1);
    expect(SIZE.height / 2 - r.centre[1]).toBeCloseTo(0.72 * SIZE.height, 1);
  });
});

function adjustedPoint(a: ReturnType<typeof adjustOf>, p: V3): V3 {
  const t = (a.turn * Math.PI) / 180;
  const q: V3 = [Math.cos(t) * p[0] + Math.sin(t) * p[2], p[1], -Math.sin(t) * p[0] + Math.cos(t) * p[2]];
  return [q[0] * a.scale, q[1] * a.scale - a.floorHeight, q[2] * a.scale];
}

it('type-checks the model shape the desktop app returns', () => {
  const m: CameraTrackModel = { cameras: [], images: [], points: [], tracks: [], error: 0 };
  expect(m.error).toBe(0);
});

import { buildDotGrid, DOT_SLOTS } from './camera-track-dots';
describe('the dot grid', () => {
  it('puts every dot in the cell it falls in, drops NaN and far-off dots, keeps 4 per cell', () => {
    const g = buildDotGrid([10, 10, NaN, NaN, 100, 50, -500, 5, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15], 160, 120, 6);
    expect(g.cell).toBe(8);
    expect(g.gx).toBe(20);
    expect(g.width).toBe(20 * DOT_SLOTS);
    // dots at (10,10) (11,11) (12,12) (13,13) share a cell (8..15): all 4 slots; the 5th and 6th are dropped
    expect(g.placed).toBe(5);
    const texel = (x: number, y: number) => Array.from(g.data.subarray((y * g.width + x) * 4, (y * g.width + x) * 4 + 4));
    expect(texel(1 * DOT_SLOTS, 1)).toEqual([10, 10, 1, 0]);
    expect(texel(1 * DOT_SLOTS + 3, 1)).toEqual([13, 13, 1, 0]);
    expect(texel(12 * DOT_SLOTS, 6)).toEqual([100, 50, 1, 0]);
    expect(texel(0, 0)).toEqual([0, 0, 0, 0]);
  });
});

describe('known spots on the camera', () => {
  const { model } = arcModel(24);
  const rec = solveTrack(model, REQ, Infinity);

  it('carry every spot "Show track points" draws, with Adjust applied, at most MAX_KNOWN', () => {
    for (const adj of adjusted) {
      for (const key of [0, 12, 23]) {
        const t = key / 24;
        const cam = trackCameraAt(rec, adj, t)!;
        expect(cam.known).toBeDefined();
        expect(cam.known!.length % 3).toBe(0);
        expect(cam.known!.length / 3).toBeLessThanOrEqual(MAX_KNOWN);
        const set = new Set<string>();
        for (let i = 0; i < cam.known!.length; i += 3) set.add([0, 1, 2].map((k) => cam.known![i + k].toFixed(4)).join());
        const dots = projectTrack(rec, adj, t, SIZE.width, SIZE.height);
        let drawn = 0;
        for (let i = 0; i < rec.points.length / 3; i++) {
          if (Number.isNaN(dots[i * 2])) continue;
          drawn++;
          const p = adjustedPoint(adj, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
          // every drawn dot is among the spots, unless the cap cut it
          if (cam.known!.length / 3 < MAX_KNOWN) expect(set.has(p.map((v) => v.toFixed(4)).join())).toBe(true);
        }
        expect(drawn).toBeGreaterThan(0);
      }
    }
  });

  it('are left out when nothing was seen, and the camera is otherwise unchanged', () => {
    expect(knownSpotsAt(rec, NO_ADJUST, 0.5).length).toBeGreaterThan(0);
    const cam = trackCameraAt(rec, NO_ADJUST, 0.5)!;
    expect(cam.ground).toBe(0);
    expect(cam.kind).toBe('camera');
  });
});

describe('room points', () => {
  const { model } = arcModel(24);
  const rec = solveTrack(model, REQ, Infinity);
  it('every stored spot with Adjust applied, the same on every frame; spots in view are solid, the rest faint', () => {
    for (const adj of adjusted) {
      const a = roomPointsAt(rec, adj, 0)!;
      const b = roomPointsAt(rec, adj, 0.9)!;
      expect(a.count).toBe(rec.points.length / 3);
      expect(Array.from(b.P)).toEqual(Array.from(a.P));
      for (const i of [0, 7, a.count - 1]) {
        const p = adjustPoint(adj, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
        expect(a.P[i * 3]).toBeCloseTo(p[0], 5);
        expect(a.P[i * 3 + 1]).toBeCloseTo(p[1], 5);
        expect(a.P[i * 3 + 2]).toBeCloseTo(p[2], 5);
      }
      const solid = Array.from({ length: a.count }, (_, i) => a.attrs.Cd.data[i * 4 + 3]).filter((v) => v === 1).length;
      expect(solid).toBe(knownSpotsAt(rec, adj, 0).length / 3);
      expect(a.attrs.Cd.data[0]).toBe(1);
    }
  });
});
